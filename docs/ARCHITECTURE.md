# GoVia — System Architecture

This document explains how GoVia is put together, why the boundaries are where they are,
and which mechanisms make the critical paths correct under concurrency.

---

## 1. Architectural style: modular monolith

GoVia is deliberately a **modular monolith** rather than microservices.

| Reason | Consequence |
| --- | --- |
| One academic team, one deployment | A single Node process and one PostgreSQL database are enough |
| Cross-cutting correctness (ride + offer + payment) | Transactions stay local and cheap |
| Clear module ownership | Each feature folder owns routes → controller → service → repository |
| Honest scaling story | Module boundaries and Redis-backed ephemeral state make later extraction possible |

```
backend/src/
├── config/        env, pool, transactions, Redis, migrations
├── middleware/    request ids, JWT auth, RBAC, rate limits, errors
├── modules/
│   ├── auth/      registration, login, current user
│   ├── users/     profile read/update
│   ├── drivers/   availability, location, earnings, offers
│   ├── fares/     quote calculation + cached fare config
│   ├── rides/     booking, state machine, history, cancellation
│   ├── matching/  driver ranking, timed offers, accept/reject
│   ├── payments/  simulated provider, webhook verification
│   ├── locations/ anonymous nearby-driver feed
│   ├── admin/     dashboard, tables, monitoring
│   ├── lab/       examinable system-design demonstrations
│   └── monitoring/health, readiness, detailed metrics
├── sockets/       authenticated Socket.IO gateway
└── utils/         cache, geo, metrics, pagination, validation, errors
```

Each module follows the same direction of dependency:

```
route → controller (HTTP) → service (business rules/transactions) → repository (SQL)
```

Controllers never contain SQL. Repositories never contain HTTP concerns. Services raise
domain errors (`conflict`, `forbidden`, `notFound`, `badRequest`) that the central error
middleware converts to a stable JSON envelope.

---

## 2. Runtime topology

```
Browser (React SPA)
  │  Axios JSON  ───────────────►  Express REST API
  │  Socket.IO WebSocket  ──────►  Socket.IO gateway
  │
Express API
  ├── PostgreSQL pool (max 10 connections, BEGIN/COMMIT helper)
  ├── Redis client (reconnect strategy, degraded-mode fallbacks)
  └── matching worker (1-second interval, in-process)
```

Ports in local development:

| Service | Port |
| --- | --- |
| Frontend (Vite) | 5174 |
| Backend API | 8000 |
| PostgreSQL | 5432 |
| Redis | 6379 |
| Docker front door (Nginx) | 8080 |

---

## 3. Request lifecycle

1. **Nginx / Vite** serves the SPA. React Router guards routes by role.
2. **Axios interceptor** attaches `Authorization: Bearer <JWT>` from `sessionStorage`.
3. **Express middleware order**:
   `helmet` → CORS → JSON body limit → request-id/timing logger → global rate limit →
   route-specific rate limit → JWT authentication → RBAC → controller.
4. **Authentication** verifies the JWT, then **reloads the user from PostgreSQL** on every
   request. A deleted account or changed role cannot keep using an old token.
5. **Validation** uses the shared `Validator`; failures return `400 INVALID_REQUEST` with
   per-field details.
6. **Business logic** runs in a service. Multi-row invariants run inside `withTransaction`.
7. **Response envelope** is always:

```json
{ "success": true, "data": { }, "message": "..." }
```

```json
{
  "success": false,
  "error": {
    "code": "INVALID_TRANSITION",
    "message": "Cannot change ride from ASSIGNED to COMPLETED",
    "details": []
  }
}
```

8. **Errors** are produced by one handler. Unknown routes return `404 NOT_FOUND`; malformed
   JSON returns `400 INVALID_JSON`; unexpected exceptions return `500 INTERNAL_ERROR`
   without leaking stack traces.

---

## 4. Authentication and authorization

- Passwords: **bcrypt** with a configurable cost (`BCRYPT_ROUNDS`, default 10).
- Tokens: **JWT HS256**, issuer `govia`, default expiry 8 hours, subject = user id.
- Public registration accepts **only `RIDER` and `DRIVER`**. The validator rejects
  `ADMIN`, so privilege escalation through the registration form is impossible.
- Admin accounts exist only through the seed script.
- RBAC middleware:
  - `requireRole('RIDER')` — booking, quotes, cancellation, payment initiation.
  - `requireDriver` — availability, location, offers, status transitions.
  - `requireAdmin` — dashboard, tables, monitoring, lab.
- Resource-level checks supplement role checks:
  - A rider can read only their own rides.
  - A driver can read only rides assigned to them.
  - An offer can be accepted only by the driver it was addressed to.
  - A payment webhook is validated by HMAC, not by a user session.
- Login is rate-limited per IP + email (10 attempts / 5 minutes). Other sensitive routes
  use Redis fixed windows (booking 10/min/user, location 60/min, quote 30/min).

---

## 5. Fare calculation

All money is computed on the server from validated coordinates:

```
distanceKm      = haversine(pickup, destination)
durationMinutes = max(1, round(distanceKm / averageSpeedKmh × 60))
total           = round(base + distanceKm × perKm + durationMinutes × perMinute)
```

Defaults: base ₹40, ₹12/km, ₹2/min, average speed 24 km/h. The response includes the
breakdown and the formula so the UI never invents a number. `NUMERIC` columns prevent
floating-point drift in PostgreSQL. The client cannot submit a fare.

The fare configuration is served through **cache-aside** with a 300-second Redis TTL.
The quote response reports whether the configuration came from cache.

---

## 6. Matching and the exactly-one-assignment guarantee

### 6.1 Eligibility

A driver is eligible for a ride when all of the following hold:

1. `driver_profiles.is_online = TRUE`.
2. Redis has `driver:location:<id>` and its timestamp is within
   `LOCATION_FRESHNESS_SECONDS` (default 15s).
3. The driver has no ride in `ASSIGNED`, `ARRIVED` or `IN_PROGRESS`.
4. The driver has not already received an offer for this ride.

Eligible drivers are sorted by straight-line distance to the pickup.

### 6.2 Offer creation

Every second the worker:

1. Expires pending offers whose `expires_at` has passed and emits `offer_expired`.
2. Selects `REQUESTED` rides inside the 60-second matching window.
3. Skips rides that already have a live pending offer.
4. Cancels rides whose matching deadline has passed (`NO_DRIVER_AVAILABLE`).
5. Otherwise, inside a transaction:
   - takes `pg_try_advisory_xact_lock(7, ride_id)` so two worker instances cannot offer
     the same ride simultaneously;
   - re-checks that the ride is still `REQUESTED`;
   - re-checks that no live `PENDING` offer exists;
   - inserts an offer with `expires_at = now() + 15s`;
   - commits, then emits `ride_offer` to the driver.

Offers are timed, not queued forever. A rejected or expired offer lets the next tick
consider the next candidate.

### 6.3 Acceptance critical section

`acceptOffer` uses this lock order everywhere:

```
ride → driver_profiles → users (rider) → ride_offers
```

Inside one transaction it:

1. Locks the ride row (`SELECT … FOR UPDATE`).
2. Locks the driver profile and verifies the driver is still online.
3. Locks the offer and verifies `PENDING`, unexpired, and addressed to this driver.
4. Verifies the ride is still `REQUESTED` with no driver.
5. Verifies the driver has no other active ride and the rider has no other active ride.
6. Updates the ride to `ASSIGNED`, marks the offer `ACCEPTED`, closes competing offers,
   and appends a `ride_events` row.
7. Commits, then emits `ride_update` to rider, driver and ride room.

### 6.4 Why two concurrent accepts cannot both win

- The driver-profile row lock serialises the two transactions. The second one waits, then
  observes an active ride and fails with `409 DRIVER_UNAVAILABLE`.
- Even if application logic were bypassed, PostgreSQL partial unique indexes reject two
  active rides for the same driver or rider (`23505`), which the service maps to a domain
  conflict.
- The integration test `concurrency.test.js` runs two accepts with `Promise.all` and asserts
  exactly one `200` and one `409`, plus exactly one active assignment in the database.

This is **defence in depth**: application locks for good error messages, database
constraints for correctness.

---

## 7. Ride state machine

The authoritative transition table lives in `src/config/constants.js`:

| From | Allowed to |
| --- | --- |
| `REQUESTED` | `ASSIGNED`, `CANCELLED` |
| `ASSIGNED` | `ARRIVED`, `CANCELLED` |
| `ARRIVED` | `IN_PROGRESS`, `CANCELLED` |
| `IN_PROGRESS` | `COMPLETED` |
| `COMPLETED` | — |
| `CANCELLED` | — |

Every driver transition runs inside a transaction that locks the ride and checks that the
driver is the assigned driver. Every committed transition writes an append-only
`ride_events` row, which powers the UI timeline and the audit story.

Database checks reinforce the state machine:

- `COMPLETED` requires `completed_at`.
- `CANCELLED` requires `cancelled_at`.
- One active ride per rider and per driver via partial unique indexes.

---

## 8. Booking idempotency

A booking requires an `Idempotency-Key` header (8–100 characters). The server stores:

- `request_key` — the client key, unique per rider;
- `request_fingerprint` — SHA-256 of the canonicalized pickup/destination payload.

Behaviour:

| Situation | Result |
| --- | --- |
| First request | `201`, ride created |
| Same key + same payload | `200`, `replayed: true`, same ride |
| Same key + different payload | `409 IDEMPOTENCY_KEY_REUSED` |
| Concurrent duplicate | Unique index resolves the race; winner is returned |
| Second active ride with a new key | `409 ACTIVE_RIDE_EXISTS` |

Idempotency lives in PostgreSQL, so it survives restarts and works across processes.

---

## 9. Payments

The system simulates a provider without collecting card data.

```
Rider → POST /rides/:id/payment
      → backend creates/updates PENDING payment row
      → backend returns:
          payment
          simulatedProvider.callback = { eventId, paymentId, rideId,
                                         providerRef, amount, outcome }
          simulatedProvider.signature = HMAC-SHA256(secret, canonical string)
Browser → POST /payments/webhook (public)
        → backend recomputes HMAC, checks provider ref + amount
        → records event in payment_events (unique payment_id + payload_hash)
        → updates payment once, emits payment_update
```

- The signature covers `eventId|paymentId|providerRef|amount|outcome`.
- A duplicate callback returns `duplicate: true` and changes nothing.
- A forged signature returns `403`.
- A validly signed callback with an altered amount returns `400`.
- Payment can start only when the ride is `COMPLETED`.
- A failed attempt can be retried; `attempt_count` increments on the same logical payment.

The browser only relays the backend-signed callback. It cannot invent a successful payment
because it does not know `PAYMENT_WEBHOOK_SECRET`.

---

## 10. Real-time design

Socket.IO is authenticated during the handshake with the same JWT. The server reloads the
user and joins a personal room `user:<id>`.

| Event | Direction | Purpose |
| --- | --- | --- |
| `connection_ready` | server → client | Confirms identity and role |
| `ride_offer` | server → driver | New timed offer |
| `offer_expired` | server → driver | Offer timed out |
| `ride_update` | server → participants | Status transitioned |
| `driver_location` | server → ride participants | Simulated GPS update |
| `payment_update` | server → participants | Webhook outcome |

Clients subscribe to a ride room with `ride:subscribe`. The server checks that the caller is
the rider, the assigned driver, or an admin before joining. Unauthorized subscriptions are
rejected.

The frontend also polls as a fallback: driver offers every few seconds, active ride every
few seconds, and the admin monitoring page every 10 seconds. Real-time is an optimisation,
not the only source of truth.

---

## 11. Redis usage

| Key | TTL | Purpose | If Redis is down |
| --- | --- | --- | --- |
| `driver:location:<id>` | 30s | Latest simulated position | Matching pauses; nearby feed reports unavailable |
| `cache:fare-config` | 300s | Fare configuration | Recompute from env |
| `cache:admin:dashboard` | 20s | Dashboard aggregate | Recompute from PostgreSQL |
| `cache:driver-vehicle:<id>` | 120s | Vehicle profile | Recompute from PostgreSQL |
| `rate:<scope>:<actor>:<bucket>` | window | Fixed-window counters | In-memory fallback counter |

Redis is never the only copy of durable business data. Deleting Redis loses live positions
and cache warmth, not rides, offers or payments.

---

## 12. Failure handling and degraded modes

- **PostgreSQL down** → `/health` returns `503`; API calls fail with a clean `500`/`503`.
- **Redis down** → auth, rides and history continue; matching pauses rather than guessing
  positions; cache-aside recomputes; rate limiting falls back to process memory.
- **Duplicate callback / duplicate booking** → idempotent success paths.
- **Malformed JSON** → `400 INVALID_JSON` instead of a crash.
- **Worker exception** → logged, tick released, next tick continues.
- **Graceful shutdown** → stop worker, close HTTP server, Redis and pool on `SIGINT`/`SIGTERM`.

---

## 13. Security summary

- Helmet, explicit CORS allow-list, 100 kB JSON limit.
- Parameterized SQL everywhere; no string interpolation of user input.
- bcrypt password hashes; generic login failure messages; timing-equalized unknown users.
- JWT verified with issuer and expiry; user reloaded per request.
- Role checks plus resource-ownership checks.
- Admin registration impossible from the public API.
- Payment callbacks require HMAC and amount/provider checks.
- Rate limits on login, booking, quotes, locations, payments and the public webhook.
- No secrets committed; `.env` is ignored and `.env.example` contains placeholders only.

---

## 14. Scaling path

If GoVia had to grow beyond the assessment:

1. Move the matching worker to a dedicated process or queue; keep the advisory lock until
   then.
2. Replace straight-line estimates with a routing service and cache route results.
3. Add a read replica for admin reporting and history.
4. Export metrics to Prometheus and visualize in Grafana.
5. Introduce refresh tokens / short-lived access tokens and device sessions.
6. Partition `rides` and `ride_events` by time once history grows.
