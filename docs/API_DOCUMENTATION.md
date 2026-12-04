# GoVia — API Documentation

Base URL (local): `http://localhost:8000/api/v1`  
Health endpoints live at the root: `http://localhost:8000/health`  
Authentication: `Authorization: Bearer <JWT>` unless marked **public**.

A ready-to-run Postman collection is in [`postman/`](../postman).

---

## 1. Conventions

### Response envelope

Success:

```json
{ "success": true, "data": { }, "message": "Human-readable summary" }
```

Failure:

```json
{
  "success": false,
  "error": {
    "code": "MACHINE_READABLE_CODE",
    "message": "What went wrong",
    "details": [{ "field": "password", "message": "..." }]
  }
}
```

### Status codes

| Code | Meaning |
| --- | --- |
| `200` | Success (including idempotent replay) |
| `201` | Resource created |
| `400` | Validation error, malformed JSON, bad id |
| `401` | Missing/invalid/expired token, bad credentials |
| `403` | Authenticated but not allowed |
| `404` | Resource not found or hidden from this actor |
| `409` | State conflict, duplicate email, invalid transition, idempotency reuse |
| `429` | Rate limit exceeded |
| `500` | Unexpected server error |
| `503` | Dependency unavailable (database/Redis) |

### Error codes seen in practice

`INVALID_REQUEST`, `INVALID_JSON`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`,
`EMAIL_TAKEN`, `INVALID_TRANSITION`, `ACTIVE_RIDE_EXISTS`, `IDEMPOTENCY_KEY_REUSED`,
`DRIVER_OFFLINE`, `DRIVER_UNAVAILABLE`, `RIDER_BUSY`, `OFFER_NOT_PENDING`,
`OFFER_EXPIRED`, `RIDE_ALREADY_ASSIGNED`, `RIDE_NOT_COMPLETED`,
`PAYMENT_ALREADY_SUCCESS`, `RATE_LIMITED`, `INTERNAL_ERROR`.

### Idempotency

`POST /rides` requires an `Idempotency-Key` header: 8–100 characters from
`A–Z a–z 0–9 : - _`. The same key and payload returns `200` with `replayed: true`.
The same key with different coordinates returns `409 IDEMPOTENCY_KEY_REUSED`.

Payment callbacks are idempotent through `payment_events`; duplicate callbacks return
`duplicate: true`.

### Rate limits (defaults)

| Scope | Limit |
| --- | --- |
| Global `/api/v1` per IP | 300 / minute |
| Login per IP + email | 10 / 5 minutes |
| Booking per rider | 10 / minute |
| Quote per rider | 30 / minute |
| Driver location | 60 / minute |
| Payment initiation | 20 / minute |
| Public payment webhook per IP | 60 / minute |

Responses include `X-RateLimit-Limit` and `X-RateLimit-Remaining`; `429` includes
`Retry-After`.

---

## 2. Health and monitoring

### `GET /health` — public

```json
{
  "success": true,
  "data": { "status": "ok", "service": "govia-backend", "timestamp": "2026-12-04T08:44:39.721Z" },
  "message": "Service available"
}
```

Returns `503` when PostgreSQL is unavailable. Public output intentionally omits details.

### `GET /health/live` — public

Process liveness only.

### `GET /health/ready` — public

Readiness with database and Redis check results.

### `GET /meta` — public

Non-sensitive build metadata for smoke tests and deployment checks. It never exposes
secrets such as `JWT_SECRET` or `DATABASE_URL`.

```json
{
  "success": true,
  "data": {
    "name": "govia-backend",
    "version": "1.0.0",
    "apiVersion": "v1",
    "environment": "development",
    "demoMode": true,
    "uptimeSeconds": 128,
    "timestamp": "2026-12-04T10:07:40.228Z"
  },
  "message": "GoVia API metadata"
}
```

All `/api/v1` responses send `Cache-Control: no-store`, `Pragma: no-cache` and
`Expires: 0`, because they can contain account, ride and payment data.

---

## 3. Authentication

### `POST /auth/register` — public

```json
{
  "name": "Aarav Mehta",
  "email": "aarav@example.com",
  "password": "Secret123",
  "confirmPassword": "Secret123",
  "role": "RIDER"
}
```

- `role` accepts only `RIDER` or `DRIVER`. `ADMIN` → `400`.
- Password: minimum 8 characters, at least one letter and one number.
- Drivers may include `vehicleModel` and `vehicleRegistration`; otherwise a default test
  vehicle is created.

`201`:

```json
{
  "success": true,
  "data": {
    "user": { "user_id": 21, "name": "Aarav Mehta", "email": "aarav@example.com", "role": "RIDER" },
    "token": "eyJhbGciOi..."
  },
  "message": "Account created successfully"
}
```

`409 EMAIL_TAKEN` for an existing email.

### `POST /auth/login` — public (rate-limited)

```json
{ "email": "rider1@govia.demo", "password": "Govia@123" }
```

`200` with `{ user, token }`. Bad credentials and unknown accounts return the same generic
`401` message.

### `GET /auth/me`

Returns the current user. Reloaded from PostgreSQL, so deleted accounts fail with `401`.

---

## 4. Users

### `GET /users/me`

Returns the authenticated user (snake_case fields, includes driver `vehicle` and
`is_online` when applicable).

### `PATCH /users/me`

```json
{ "name": "New Display Name" }
```

Updates the display name only.

---

## 5. Fares

### `POST /quotes` — RIDER

```json
{
  "pickupName": "Chitkara University",
  "pickupLat": 30.5157,
  "pickupLng": 76.6592,
  "destinationName": "Elante Mall",
  "destinationLat": 30.7054,
  "destinationLng": 76.8010
}
```

`200`:

```json
{
  "success": true,
  "data": {
    "pickup": { "name": "Chitkara University", "latitude": 30.5157, "longitude": 76.6592 },
    "destination": { "name": "Elante Mall", "latitude": 30.7054, "longitude": 76.8010 },
    "distanceKm": 17.21,
    "durationMinutes": 43,
    "fare": {
      "baseFare": 40,
      "distanceCharge": 206.52,
      "timeCharge": 86,
      "total": 332.52,
      "currency": "INR"
    },
    "routeType": "STRAIGHT_LINE_APPROXIMATION",
    "config": { "perKm": 12, "perMinute": 2, "averageSpeedKmh": 24, "formula": "..." },
    "fareConfigCache": { "hit": false, "durationMs": 1 }
  },
  "message": "Fare estimated"
}
```

The client never sends the fare. Pickup and destination must differ; coordinates are
range-checked.

---

## 6. Rides

### `POST /rides` — RIDER

Headers: `Idempotency-Key: <8–100 chars>`

Body: same pickup/destination fields as the quote.

`201` (or `200` on replay):

```json
{
  "success": true,
  "data": {
    "ride": {
      "rideId": 12,
      "riderId": 20,
      "driverId": null,
      "status": "REQUESTED",
      "pickup": { "name": "Chitkara University", "latitude": 30.5157, "longitude": 76.6592 },
      "destination": { "name": "Elante Mall", "latitude": 30.7054, "longitude": 76.8010 },
      "distanceKm": 17.21,
      "durationMinutes": 43,
      "estimatedFare": 332.52,
      "cancellation": null,
      "payment": null,
      "timestamps": { "createdAt": "...", "updatedAt": "...", "startedAt": null,
                      "completedAt": null, "cancelledAt": null }
    },
    "replayed": false
  },
  "message": "Ride requested"
}
```

Conflicts:

| Situation | Code |
| --- | --- |
| Existing active ride | `409 ACTIVE_RIDE_EXISTS` |
| Key reused with different payload | `409 IDEMPOTENCY_KEY_REUSED` |
| Missing/invalid key | `400 INVALID_REQUEST` |

### `GET /rides?page=1&limit=10&status=COMPLETED` — RIDER or DRIVER

Paginated history scoped to the caller.

```json
{
  "success": true,
  "data": {
    "rides": [],
    "pagination": { "page": 1, "limit": 10, "total": 0, "totalPages": 0 }
  },
  "message": "Ride history"
}
```

### `GET /rides/active` — RIDER or DRIVER

Returns `{ ride: <ride> | null }` for the caller's active ride.

### `GET /rides/:id` — participant or ADMIN

Returns `{ ride, events }`. Unrelated users receive `404` to avoid leaking existence.

### `GET /rides/:id/events` — participant or ADMIN

Same authorization; returns the audit timeline.

### `GET /rides/:id/driver-location` — RIDER, DRIVER or ADMIN

Returns the driver's latest Redis location:

```json
{
  "success": true,
  "data": {
    "location": {
      "latitude": 30.7206,
      "longitude": 76.7029,
      "timestamp": "2026-12-04T08:50:00.000Z",
      "source": "SIMULATED"
    }
  },
  "message": "Driver location"
}
```

`null` if no assignment or the 30-second location key has expired.

### `POST /rides/:id/cancel` — RIDER (owner)

```json
{ "reason": "Changed my mind" }
```

Allowed in `REQUESTED`, `ASSIGNED`, `ARRIVED`. `409 INVALID_TRANSITION` otherwise.

### `PATCH /rides/:id/status` — assigned DRIVER

```json
{ "status": "ARRIVED" }
```

Targets allowed: `ARRIVED`, `IN_PROGRESS`, `COMPLETED`. Any other target or out-of-order
transition → `409 INVALID_TRANSITION`. A non-assigned driver → `403`.

---

## 7. Drivers

All routes require a `DRIVER` token.

### `GET /drivers/me`

```json
{
  "success": true,
  "data": {
    "driverId": 22,
    "name": "Rohan Verma",
    "email": "driver1@govia.demo",
    "isOnline": true,
    "memberSince": "...",
    "vehicle": { "vehicleId": 1, "registrationNo": "CH01AB1234", "model": "Maruti Suzuki Dzire" },
    "stats": { "completedRides": 4, "cancelledRides": 0, "totalRides": 4,
               "totalEarnings": 457.1, "todayEarnings": 167.4 },
    "activeRide": null
  },
  "message": "Driver profile"
}
```

### `PATCH /drivers/me/availability`

```json
{ "isOnline": true }
```

Going offline while assigned/in-progress → `409 DRIVER_HAS_ACTIVE_RIDE`. Going offline also
expires the driver's pending offers.

### `POST /drivers/me/location`

```json
{ "latitude": 30.7206, "longitude": 76.7029 }
```

Stores the position in Redis with `EX = LOCATION_TTL_SECONDS` (30s) and emits
`driver_location` to the active ride. Response includes `ttlSeconds` and `activeRideId`.

### `GET /drivers/me/offers`

Returns live pending offers with ride summary and `secondsRemaining`.

### `GET /drivers/me/earnings`

Returns total/today earnings, completed/cancelled counts and recent completed rides.

---

## 8. Offers

### `POST /offers/:id/accept` — DRIVER (addressee only)

Transactional: ride → driver profile → rider → offer locks. Returns the assigned ride.

Errors:

| Situation | Code |
| --- | --- |
| Not the addressed driver | `403 FORBIDDEN` |
| Already accepted/rejected/expired | `409 OFFER_NOT_PENDING` |
| Past `expires_at` | `409 OFFER_EXPIRED` |
| Ride already assigned/closed | `409 RIDE_ALREADY_ASSIGNED` |
| Driver already on an active ride | `409 DRIVER_UNAVAILABLE` |
| Rider already on another active ride | `409 RIDER_BUSY` |
| Driver went offline | `409 DRIVER_OFFLINE` |

### `POST /offers/:id/reject` — DRIVER (addressee only)

Marks the offer `REJECTED` and wakes the matching worker for the next candidate.

---

## 9. Payments

### `POST /rides/:id/payment` — RIDER (owner)

```json
{ "method": "UPI" }
```

Optional demo flag: `{ "method": "CARD", "simulateFailure": true }`.

Requires `ride.status === 'COMPLETED'`. Methods: `UPI`, `CARD`, `CASH`.

`201`:

```json
{
  "success": true,
  "data": {
    "payment": {
      "paymentId": 9,
      "rideId": 12,
      "amount": 332.52,
      "status": "PENDING",
      "method": "UPI",
      "providerRef": "SIM-0d9c...",
      "attemptCount": 1
    },
    "simulatedProvider": {
      "label": "GoVia simulated payment provider",
      "method": "UPI",
      "outcome": "SUCCESS",
      "callback": {
        "url": "/api/v1/payments/webhook",
        "method": "POST",
        "header": "x-govia-signature",
        "body": {
          "eventId": "uuid",
          "paymentId": 9,
          "rideId": 12,
          "providerRef": "SIM-0d9c...",
          "amount": 332.52,
          "outcome": "SUCCESS"
        },
        "signature": "hmac-sha256-hex"
      },
      "note": "No real money moves. This callback is generated by the backend and verified with an HMAC signature."
    }
  },
  "message": "Simulated payment initiated. Relay the signed callback to the webhook to confirm it."
}
```

Already successful → `409 PAYMENT_ALREADY_SUCCESS`.

### `POST /payments/webhook` — public, HMAC required

Header: `x-govia-signature: <hex>`  
Body: the exact `simulatedProvider.callback.body` object.

Canonical string signed:

```
eventId|paymentId|providerRef|amount|outcome
```

`amount` is formatted to two decimals. The server:

1. Recomputes the HMAC and compares in constant time.
2. Checks the payment exists, `provider_ref` matches and amount matches.
3. Records `(payment_id, payload_hash)` in `payment_events`.
4. Applies the outcome once and emits `payment_update`.

Responses:

| Scenario | Status | Body highlights |
| --- | --- | --- |
| Applied | `200` | `payment.status`, `applied: true`, `duplicate: false` |
| Replay | `200` | same payment, `duplicate: true`, `applied: false` |
| Bad signature | `403` | `FORBIDDEN` |
| Amount/reference mismatch | `400` | descriptive message |
| Unknown payment | `404` | `NOT_FOUND` |

### `GET /rides/:id/payment` — rider, assigned driver or ADMIN

Returns the full payment row or `null`.

---

## 10. Nearby drivers

### `GET /nearby-drivers?lat=30.5157&lng=76.6592&radiusKm=8` — RIDER

Anonymous positions of online, free drivers with a fresh Redis location.

```json
{
  "success": true,
  "data": {
    "drivers": [
      { "marker": "driver-22", "latitude": 30.7206, "longitude": 76.7029, "distanceKm": 7.9 }
    ],
    "redisAvailable": true
  },
  "message": "Nearby online drivers (approximate live positions)"
}
```

No driver identity is exposed. Stale locations (older than `LOCATION_FRESHNESS_SECONDS`)
are excluded. Radius: 1–25 km.

---

## 11. Admin

All routes require an `ADMIN` token.

### `GET /admin/dashboard`

Counts, rides by status, revenue for the last 7 days, and cache metadata.

```json
{
  "success": true,
  "data": {
    "counts": {
      "totalRiders": 2, "totalDrivers": 3, "onlineDrivers": 1,
      "activeRides": 1, "completedRides": 7, "cancelledRides": 2,
      "totalRides": 10, "successfulPayments": 5, "totalRevenue": 2314.55
    },
    "ridesByStatus": [{ "status": "COMPLETED", "count": 7 }],
    "revenueByDay": [{ "day": "2026-12-01", "revenue": 623.82 }],
    "generatedAt": "...",
    "cache": { "hit": true, "durationMs": 1, "ttlSeconds": 20 }
  },
  "message": "Admin dashboard"
}
```

### `GET /admin/users?page=1&limit=10&search=&role=`

Paginated users. `search` matches name/email; `role` filters.

### `GET /admin/drivers?page=1&limit=10&search=`

Drivers with availability, vehicle, active ride status and completed-ride count.

### `GET /admin/rides?page=1&limit=10&search=&status=`

All rides with rider/driver names and full lifecycle fields.

### `GET /admin/payments?page=1&limit=10&search=&status=`

Payments joined to rider and driver, with method, amount, status and timestamps.

### `GET /admin/rides/export.csv?search=&status=`

Streams the same filtered ride set as a CSV attachment (up to 5,000 rows). The response
sets `Content-Disposition: attachment; filename="govia-rides-YYYY-MM-DD.csv"` and
`X-Export-Rows` with the row count. Values are escaped, so commas and quotes inside a
pickup name cannot break the column layout.

### `GET /admin/payments/export.csv?search=&status=`

The payment equivalent of the ride export, with `govia-payments-YYYY-MM-DD.csv`.

Both export routes reject an unknown `status` with `400` and are protected by
`authenticate, requireAdmin`.

### `GET /admin/monitoring`

Real process metrics: request counts and status distribution, latency percentiles, cache
hit rate, booking conflicts, matching attempts/assignments, socket connections/events,
rate-limit rejections, memory, uptime, configuration values and dependency health.

---

## 12. System Design Lab

All routes require `ADMIN`. Mutating demos are disabled unless `DEMO_MODE=true` and
`NODE_ENV !== 'production'`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/admin/lab/status` | Demo mode, TTLs, timeouts, DB info |
| `GET` | `/admin/lab/cache?refresh=true` | Real cache-aside miss → hit on a database aggregate |
| `POST` | `/admin/lab/cache/invalidate` | Delete the lab cache key |
| `POST` | `/admin/lab/race` | Two concurrent accepts for one driver; returns both outcomes |
| `POST` | `/admin/lab/idempotency` | Same booking key submitted twice; returns same ride |
| `POST` | `/admin/lab/rollback` | Forces an error mid-transaction and proves no rows remain |

Lab fixtures use isolated `lab-*@govia.demo` accounts and are removed after each run.

---

## 13. Socket.IO

Connection:

```js
io('http://localhost:8000', { auth: { token } });
```

The handshake validates the JWT and reloads the user. On success the client joins
`user:<id>` and receives `connection_ready`.

Ride room subscription:

```js
socket.emit('ride:subscribe', { rideId: 12 }, (ack) => console.log(ack));
socket.emit('ride:unsubscribe', { rideId: 12 });
```

The server allows the rider, the assigned driver, or an admin. Others receive
`{ ok: false, error: 'Not authorized for this ride' }`.

### Events

| Event | Payload |
| --- | --- |
| `connection_ready` | `{ userId, role, name }` |
| `ride_offer` | Offer object with ride summary and `secondsRemaining` |
| `offer_expired` | `{ offerId, rideId, reason: 'OFFER_TIMEOUT' }` |
| `ride_update` | `{ rideId, status, ride }` |
| `driver_location` | `{ rideId, driverId, latitude, longitude, timestamp, source }` |
| `payment_update` | `{ payment }` |
| `availability_changed` | `{ isOnline }` |

Clients also poll as a fallback; real-time delivery is not the only source of truth.

---

## 14. curl walkthrough

```bash
API=http://localhost:8000/api/v1

RIDER_TOKEN=$(curl -s -X POST $API/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"rider1@govia.demo","password":"Govia@123"}' | jq -r .data.token)

curl -s -X POST $API/quotes \
  -H "Authorization: Bearer $RIDER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"pickupName":"Chitkara University","pickupLat":30.5157,"pickupLng":76.6592,"destinationName":"Elante Mall","destinationLat":30.7054,"destinationLng":76.8010}' | jq

curl -s -X POST $API/rides \
  -H "Authorization: Bearer $RIDER_TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: demo-booking-001' \
  -d '{"pickupName":"Chitkara University","pickupLat":30.5157,"pickupLng":76.6592,"destinationName":"Elante Mall","destinationLat":30.7054,"destinationLng":76.8010}' | jq
```
