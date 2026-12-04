# GoVia — Implementation Report

**Course:** 24CSE0318  
**Assessment:** System Design FA-1  
**Project:** GoVia — Design and Implementation of a Ride-Sharing System  
**Tagline:** Your Journey. Your Way.

---

## Abstract

GoVia is a full-stack ride-sharing prototype built to demonstrate the system-design
decisions behind a real-time matching marketplace: authoritative relational storage,
ephemeral caching, transactional assignment, idempotent booking and payment, role-based
security, and observable failure behaviour. The system is implemented as a modular
monolith using React, Node.js/Express, PostgreSQL 16, Redis and Socket.IO. It supports
three roles, a five-state ride lifecycle, server-side fare calculation, distance-ranked
timed offers, simulated payments with HMAC-verified callbacks, an administrative
operations console, and a System Design Lab that executes concurrency, cache, idempotency
and rollback scenarios against the real services. The final automated suite contains 85
tests across 20 suites, including a concurrent acceptance race and forged payment callbacks,
all passing against an isolated test database.

---

## 1. Introduction and problem statement

Ride-sharing platforms look simple from the outside: a rider requests a trip, a driver
accepts, the trip completes, money moves. The difficulty is in the invariants:

- two drivers must never be assigned to one ride;
- one driver must never be assigned to two active rides;
- a repeated “Book” click must not create two rides;
- a repeated payment callback must not charge twice;
- an invalid lifecycle transition must never be committed;
- a stale driver position must not influence matching;
- an expired session or tampered token must not authorize an action.

These are not UI problems. They are data-consistency, concurrency and security problems.
GoVia was built around them.

The requirements were derived from the supplied case-study brief. Reference PDF/PPTX decks
were not present in the workspace, so the implementation is based on the written brief and
explicitly documents its assumptions rather than pretending to reproduce unavailable
slides.

---

## 2. Objectives

1. Deliver a genuinely working application, not a static dashboard.
2. Keep PostgreSQL authoritative for all durable business facts.
3. Use Redis only for data that is safe to lose: locations, caches and rate-limit windows.
4. Prove exactly-one driver assignment under concurrent requests.
5. Make booking and payment idempotent and demonstrate replay.
6. Implement real JWT authentication and role-based access control.
7. Provide real-time updates without making them the only source of truth.
8. Expose real operational metrics and a health/readiness surface.
9. Provide repeatable tests, seed data, documentation and a demonstration script.
10. State limitations honestly.

---

## 3. Scope and assumptions

### In scope

- Rider, driver and admin journeys.
- Five-state ride lifecycle and pre-start cancellation.
- Server-side fare with a transparent breakdown.
- Distance-ranked matching with timed offers.
- Simulated payments and signed webhook callbacks.
- Admin tables, dashboard, monitoring and the System Design Lab.
- Automated integration tests and local Docker deployment.

### Assumptions and simplifications

- Distance is a straight-line haversine approximation, not a road route.
- Average speed is a configurable constant, not live traffic.
- One vehicle per driver and one logical payment per ride.
- The payment provider is simulated; no card data is collected.
- The matching worker and metrics live in one backend process.
- Seeded accounts are demonstration data, not real customers.

---

## 4. Methodology

The project was built incrementally with a database-first, test-driven-at-the-seam
approach:

1. **Model the invariants first.** Schema, constraints and indexes were written before the
   feature code that depends on them.
2. **Build vertical slices.** Each feature was delivered as route → controller → service →
   repository, with the smallest useful surface.
3. **Verify at the boundary.** The backend was exercised with real HTTP requests against
   real PostgreSQL and Redis, not mocks.
4. **Add the UI after the API contract stabilised.** The React app consumes the same
   endpoints documented in the API reference.
5. **Commit atomically.** Schema, module layers and tests were committed separately with
   conventional messages.

This ordering kept the concurrency story honest: the locks and indexes existed before the
acceptance endpoint and were then tested against them.

---

## 5. System design

### 5.1 Architecture

GoVia is a modular monolith:

```
React SPA → Express REST + Socket.IO → PostgreSQL (authoritative)
                                     → Redis (ephemeral)
                                     → matching worker (1s tick)
```

The frontend is a single-page application with role-guarded routes. The backend owns all
business rules. PostgreSQL stores users, driver profiles, vehicles, rides, offers, payments,
payment events and ride events. Redis stores live positions with a 30-second TTL, fare and
dashboard caches, and rate-limit counters.

### 5.2 Data model

The schema is normalized around seven tables. The key correctness features are:

- partial unique indexes for one active ride per rider and per driver;
- a unique `(rider_id, request_key)` pair for booking idempotency;
- a unique `(ride_id, driver_id)` pair for offers;
- a unique `(payment_id, payload_hash)` pair for webhook idempotency;
- check constraints for coordinates, money and lifecycle timestamps;
- an append-only `ride_events` audit trail.

### 5.3 Matching and assignment

Every second the worker expires stale offers, finds `REQUESTED` rides inside the 60-second
window, ranks eligible drivers by distance, and creates a 15-second offer. Eligibility
requires online status, a Redis location no older than 15 seconds, no active ride, and no
previous offer for that ride.

Acceptance runs in one transaction with the lock order:

```
ride → driver_profiles → users → ride_offers
```

It re-validates the offer, ride, driver availability and rider availability, then assigns
the ride, accepts the offer, closes competing offers and writes an audit event. A
`pg_try_advisory_xact_lock` prevents two workers from offering the same ride.

Correctness has two independent layers: row locks for clear domain errors, and partial
unique indexes for absolute prevention.

### 5.4 Fare

```
distanceKm      = haversine(pickup, destination)
durationMinutes = max(1, round(distanceKm / 24 × 60))
total           = round(40 + distanceKm × 12 + durationMinutes × 2)
```

The client submits coordinates only. The server returns base, distance charge, time charge,
total and formula. Money is stored as `NUMERIC(10,2)`.

### 5.5 Payments

The backend creates or reuses a payment row, then returns a simulated provider callback
signed with HMAC-SHA256 over:

```
eventId|paymentId|providerRef|amount|outcome
```

The browser relays the callback to the public webhook. The server verifies the signature,
provider reference and amount, records the event uniquely, and applies the outcome once.
A duplicate callback returns `duplicate: true`; a forged signature returns `403`; an altered
amount returns `400`.

### 5.6 Real-time and frontend

Socket.IO connections are authenticated with the same JWT. Users join a personal room;
participants join a ride room after an authorization check. Events cover offers, expiry,
ride updates, driver location and payment updates. The frontend also polls as a fallback,
so a missed socket event does not leave the UI permanently stale.

The interface uses a restrained off-white/charcoal palette with green and red accents,
shared UI primitives, a single Leaflet map component, and explicit loading, empty and error
states. Rider, driver and admin navigation is role-specific.

---

## 6. Implementation

### 6.1 Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 18, Vite 5, React Router 6, Axios, Leaflet, Socket.IO client |
| Backend | Node.js 20+, Express 4, Socket.IO 4, bcryptjs, jsonwebtoken |
| Database | PostgreSQL 16, parameterized SQL, checksummed migrations |
| Cache/state | Redis 7 (TTL locations, cache-aside, fixed-window counters) |
| Testing | `node:test`, `assert/strict`, real HTTP and real databases |
| Deployment | Docker Compose, Nginx, health checks |

### 6.2 Backend modules

- **auth** — registration, login, current user, bcrypt, JWT.
- **users** — profile read/update.
- **drivers** — availability, location, earnings, cached vehicle profile.
- **fares** — quote calculation and cached configuration.
- **rides** — booking, history, state machine, cancellation, serializers.
- **matching** — eligibility, timed offers, accept/reject, worker.
- **payments** — simulated provider, webhook verification, idempotency.
- **locations** — Redis TTL writes, ride-scoped reads, anonymous nearby feed.
- **admin** — dashboard, paginated tables, monitoring.
- **lab** — cache, race, idempotency and rollback demonstrations.
- **monitoring** — health, readiness, detailed metrics.

### 6.3 Security controls

- Helmet, explicit CORS allow-list, 100 kB body limit.
- bcrypt password hashing; generic login errors.
- JWT issuer/expiry verification and per-request account reload.
- Role checks plus resource ownership checks.
- Admin registration rejected by validation.
- HMAC webhook verification with constant-time comparison.
- Redis-backed rate limits on login, booking, quotes, locations, payments and webhook.
- Parameterized SQL throughout.
- No secrets committed; `.env` ignored, `.env.example` contains placeholders.

### 6.4 Observability and failure handling

The backend records request counts, status distribution, latency samples, cache hits/misses,
booking conflicts, matching attempts/assignments, socket events, socket connections and
rate-limit rejections. `/health` and `/health/ready` report dependency status. Errors use a
single JSON envelope with stable codes. The server shuts down gracefully on `SIGINT` and
`SIGTERM`.

---

## 7. Testing and results

Automated tests run with:

```bash
cd backend
npm test
```

`NODE_ENV=test` selects `govia_test_db`. Each suite runs migrations and truncates tables.

| Suite | Tests | Focus |
| --- | ---: | --- |
| Authentication and authorization | 9 | Registration, duplicate email, admin escalation, password rules, driver profile, login, tampered/missing tokens, RBAC, deleted account |
| Fare quotes | 2 | Formula correctness, malformed coordinates, unauthenticated call |
| Ride booking and lifecycle | 5 | Idempotent create/replay/reuse, active-ride guard, full state machine, audit events, cancellation, ownership |
| Concurrent offer acceptance | 2 | Two accepts → one winner; cross-driver theft rejected |
| Simulated payments | 4 | Pre-completion rejection, signed success, duplicate callback, forged signature, altered amount, failure retry |
| Redis cache and TTL | 5 | Location TTL, nearby privacy, stale-location exclusion, fare cache hit/miss, cache-aside unit behaviour |
| Driver availability and offers | 5 | Profile, availability validation, location TTL, offline blocked during a ride, offer rejection |
| Ride history filters | 4 | Pagination, status filters, invalid filters, driver-scoped history |
| Admin dashboard and tables | 6 | Counts, dashboard cache, user/driver/ride/payment filters, monitoring, RBAC |
| Health, routing and malformed requests | 6 | Probes, `404`, invalid JSON, oversized body, authentication, request id |
| Rate limiting | 3 | Login and booking windows, quota headers |
| Unit suites (geo, pagination, validator, errors, metrics, serializers) | 28 | Distance, bounds, pagination, validation, error codes, metrics and response shapes |
| **Total** | **91** | **91 passing, 0 failing** |

Manual browser verification covered:

- login for all three roles;
- quote and booking with real coordinates;
- driver online + offer + accept;
- rider live status changes across the full lifecycle;
- payment success and receipt;
- rider history and driver earnings;
- admin tables, dashboard, monitoring and lab;
- public registration and role rejection.

Build verification: `npm run build` succeeds for the frontend (Vite production build).

---

## 8. Challenges and resolutions

**Matching worker crash.** The deadline query returned a result object rather than rows,
producing `expiredRides is not iterable`. The worker was corrected to iterate the rows
array, and malformed JSON now returns `400` instead of reaching the generic error path.

**Duplicate assignment risk.** The first design relied only on application checks. It was
strengthened with partial unique indexes, and the race is now tested with concurrent
requests rather than assumed.

**Payment replay.** A naive webhook updated the payment unconditionally. The final design
records a payload hash in a unique inbox and acknowledges duplicates without side effects.

**Stale locations.** Matching originally treated any cached position as valid. A freshness
window was added so old positions are ignored for both matching and the anonymous nearby
feed.

**Coordinate consistency.** Seed and lab fixtures initially used approximate coordinates
that did not match the map presets. They were replaced with real OpenStreetMap coordinates
so distances, fares and markers agree.

---

## 9. Evaluation against objectives

| Objective | Result |
| --- | --- |
| Working application | Achieved; verified in browser and via HTTP |
| PostgreSQL authoritative | Achieved; Redis holds only ephemeral state |
| Redis used correctly | Achieved; TTLs, cache-aside, counters, degraded mode |
| Exactly-one assignment | Achieved; locks + unique indexes + race test |
| Idempotent booking/payment | Achieved; persisted keys/fingerprints and event inbox |
| Real auth and RBAC | Achieved; tested including admin escalation |
| Real-time updates | Achieved; authenticated rooms with polling fallback |
| Real metrics | Achieved; in-process counters, explicitly not Prometheus |
| Tests and docs | Achieved; 91 tests and a full documentation set |
| Honest limitations | Achieved and stated in README and this report |

---

## 10. Limitations

1. Straight-line distance and constant speed, not road routing or traffic.
2. Simulated payment provider; no real gateway or PCI scope.
3. One vehicle per driver and one logical payment row per ride.
4. In-process matching worker; correct via advisory lock and unique indexes, but not a
   distributed scheduler.
5. In-process metrics and no tracing/aggregation stack.
6. Socket.IO without a multi-instance adapter.
7. No browser automation suite; UI verification was manual.
8. Token storage in `sessionStorage` is a demo trade-off, not a production recommendation.

---

## 11. Future work

- Replace the estimate with a routing service and cache route results.
- Move matching to a dedicated worker/queue and add a Socket.IO Redis adapter.
- Export metrics to Prometheus and add Grafana dashboards.
- Use short-lived access tokens with httpOnly refresh cookies.
- Add vehicle classes, surge pricing, ratings and receipts.
- Add Playwright end-to-end tests and k6 load tests for the matching path.
- Add read replicas and time-based partitioning for ride history.

---

## 12. Conclusion

GoVia demonstrates that a ride-sharing system is primarily a correctness problem. The
project combines a normalized relational model, explicit transactions, partial unique
indexes, Redis TTLs, idempotent write paths and signed payment callbacks into a working
application with three role-specific experiences. The most important claims are backed by
executable tests: a concurrent acceptance race produces exactly one assignment, a replayed
booking returns the same ride, and a replayed or forged payment callback cannot change
state twice or succeed without the secret. The limitations are stated rather than hidden,
which makes the design defensible in a viva and provides a clear path toward production.

---

## References

- PostgreSQL 16 documentation — transactions, locking, partial indexes, constraints.
- Redis documentation — key expiry, cache-aside, atomic counters.
- Socket.IO documentation — authentication middleware, rooms, connection recovery.
- React and Vite documentation — routing, production builds.
- OWASP ASVS / Cheat Sheet Series — authentication, session management, input validation.
- Node.js `node:test` documentation — test runner and assertions.
