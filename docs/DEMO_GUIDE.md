# GoVia — Live Demonstration Guide

A ten-minute script for showing the working system. It assumes the local stack is already
running and the database has been seeded.

---

## 1. Before the examiner arrives

```bash
# Terminal 1 — infrastructure
brew services start postgresql@16
brew services start redis

# Terminal 2 — backend
cd backend
npm run migrate
npm run seed
npm run dev

# Terminal 3 — frontend
cd frontend
npm run dev
```

Open:

- App: <http://localhost:5174>
- API health: <http://localhost:8000/health>
- Postman collection: `postman/GoVia.Postman.collection.json`

Verify before starting:

```bash
curl -s http://localhost:8000/health | jq
curl -s -X POST http://localhost:8000/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"rider1@govia.demo","password":"Govia@123"}' | jq '.data.user'
```

### Tabs to prepare

1. **Rider** — `rider1@govia.demo`
2. **Driver** — `driver1@govia.demo`
3. **Admin** — `admin@govia.demo`
4. **Postman** — collection imported, environment selected

All demo passwords: **`Govia@123`**.

### Reset between rehearsals

```bash
cd backend
npm run reset:demo
npm run seed
```

This removes demonstration rides/accounts and recreates a clean history. Drivers start
offline by design.

---

## 2. Ten-minute script

### 0:00–1:00 — Frame the problem

Say:

> GoVia is a ride-sharing system with three roles. PostgreSQL is the source of truth,
> Redis holds only ephemeral state, and Socket.IO pushes live updates. The critical
> question is how to assign exactly one driver when several requests race.

Show the README architecture diagram or the running admin overview.

### 1:00–2:30 — Rider requests a ride

1. Log in as `rider1@govia.demo`.
2. Point out the saved Chandigarh–Mohali–Rajpura places on the map.
3. Select **Chitkara University → Elante Mall**.
4. Let the quote appear.

Say:

> The browser sends coordinates, never a fare. The server computes haversine distance,
> estimated duration at 24 km/h, then ₹40 + ₹12/km + ₹2/min. The breakdown is returned
> with the quote.

5. Click **Book ride**.

Expected: the rider lands on the active ride page showing “Finding a nearby driver”.

Optional: in Postman, replay the same booking key. Show `replayed: true` and the same
`rideId`. This is PostgreSQL-backed idempotency, not an in-memory cache.

### 2:30–4:30 — Driver receives and accepts

1. Switch to the driver tab (`driver1@govia.demo`).
2. Toggle **Go online**.
3. Point out the location line: a Redis key with a 30-second TTL, refreshed every 5 seconds.

Within a second or two a **New ride offer** dialog appears.

Say:

> The matching worker runs every second. It filters online drivers with a location fresher
> than 15 seconds, excludes drivers already on a ride, ranks by distance, and creates a
> 15-second offer.

4. Click **Accept ride**.

Expected:

- Driver page shows “Active ride #…” with the rider and pickup.
- Rider page changes to “Your driver is on the way”.
- Both receive the update over Socket.IO.

### 4:30–6:00 — Complete the lifecycle

On the driver tab:

1. **Mark arrived at pickup** → rider sees “Your driver has arrived”.
2. **Start the trip** → rider sees “You are on your way”.
3. **Complete the trip** → rider sees “Trip completed” and the payment panel.

Say:

> Every transition is validated against an explicit state machine inside a transaction.
> A skipped step returns 409. The ride timeline is built from the append-only
> `ride_events` table.

### 6:00–7:30 — Payment and webhook idempotency

On the rider tab:

1. Click **Pay ₹… with Demo UPI**.

Expected: “Payment receipt” with a SUCCESS state.

Say:

> The backend creates a PENDING payment row and returns a callback signed with
> HMAC-SHA256. The browser relays that signed callback to the public webhook, which
> verifies the signature, provider reference and amount. The browser never sees the
> webhook secret.

Show the duplicate in Postman:

1. Open **06 · Payments → Relay signed webhook** — run once.
2. Run **Duplicate webhook** — show `duplicate: true`.

Say:

> `payment_events` has a unique `(payment_id, payload_hash)` constraint, so a repeated
> callback is acknowledged but changes nothing.

Optional abuse demo: change one digit of the signature in Postman → **403**.

### 7:30–9:00 — Admin operations and the lab

Switch to the admin tab:

1. **Overview** — counts, status distribution, revenue.
2. **Rides / Payments / Drivers / Users** — real rows with filters.
3. **Monitoring** — request counts, latency percentiles, cache hit rate, socket events.

Open **System Design Lab**, click **Run all demonstrations**.

Expected results:

- Cache: miss then hit on a real database aggregate.
- Race: two concurrent accepts, one success and one conflict.
- Idempotency: two bookings, one ride.
- Rollback: forced failure leaves no rows behind.

Say:

> These are not animations. Each demo calls the same services used by the product and
> cleans up isolated fixture accounts afterwards.

### 9:00–10:00 — Close with evidence

Show:

```bash
cd backend && npm test
```

Expected: **79 passing**.

Then summarize:

> PostgreSQL guarantees the invariants; Redis keeps ephemeral state cheap; the locks and
> unique indexes make assignment correct; tests prove the race and the payment replay.
> Known limits are stated in the README: straight-line distance, simulated payments,
> in-process worker and metrics.

---

## 3. Fallback plans

### No offer appears

1. Confirm the driver is online.
2. Confirm the driver tab has sent a location (line shows a timestamp).
3. Check Redis:
   ```bash
   redis-cli KEYS 'driver:location:*'
   redis-cli TTL driver:location:<driverId>
   ```
4. Confirm the rider has no other active ride.
5. Wait for the 15-second offer, or restart the backend to reset the worker.

### Rider cannot book

Likely `409 ACTIVE_RIDE_EXISTS`. Cancel the active ride first, or reset:

```bash
cd backend && npm run reset:demo && npm run seed
```

### Payment is already successful

Use a fresh completed ride, or reset the demo data.

### Map tiles do not load

The map shows a deliberate fallback message. The ride flow still works; explain that tiles
require network access and coordinates are unaffected.

### Port already in use

```bash
lsof -tiTCP:8000 -sTCP:LISTEN | xargs kill
lsof -tiTCP:5174 -sTCP:LISTEN | xargs kill
```

---

## 4. Commands worth having ready

```bash
# Health and readiness
curl -s http://localhost:8000/health | jq
curl -s http://localhost:8000/health/ready | jq

# Counts
psql -d govia_db -c "SELECT status, count(*) FROM rides GROUP BY status;"
psql -d govia_db -c "SELECT count(*) FROM ride_offers WHERE status = 'PENDING';"
psql -d govia_db -c "SELECT payment_id, ride_id, status, attempt_count FROM payments ORDER BY payment_id DESC LIMIT 5;"

# Redis evidence
redis-cli TTL driver:location:22
redis-cli GET cache:fare-config

# Tests
cd backend && npm test

# Frontend production build
cd frontend && npm run build
```

---

## 5. What not to claim

- Do not call the estimate a live road route; it is a straight-line approximation.
- Do not call the payment real; it is a signed simulation.
- Do not claim horizontal scaling of the worker or Socket.IO.
- Do not claim Prometheus/Grafana integration; metrics are in-process.
