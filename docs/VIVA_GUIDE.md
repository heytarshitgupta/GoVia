# GoVia — Viva Preparation Guide

Model answers to the questions an examiner is most likely to ask. Answers are short enough
to say aloud, with a pointer to the code or document that proves them.

---

## 1. Architecture

**Q1. Why a modular monolith instead of microservices?**
The correctness-critical work — ride, offer, driver and payment — needs local transactions.
A monolith gives us ACID guarantees without distributed-saga complexity. The modules are
separated by routes → controller → service → repository, so extraction remains possible.
See `docs/ARCHITECTURE.md` §1.

**Q2. What are the module boundaries?**
Auth, users, drivers, fares, rides, matching, payments, locations, admin, monitoring and
lab. Each owns its HTTP routes and SQL repositories; nothing crosses directly into another
module's tables except through its repository/service.

**Q3. Where does business logic live?**
In services. Controllers only translate HTTP, and repositories only run SQL. That is why
the concurrency and lifecycle rules are testable without starting a browser.

**Q4. What is the request lifecycle?**
Helmet/CORS → JSON limit → request id and timing → rate limit → JWT authentication →
RBAC → controller → service → repository → JSON envelope. Errors converge in one handler.

**Q5. What happens if Redis is down?**
Authentication, rides, history and payments continue against PostgreSQL. Live matching
pauses rather than guessing positions; cache-aside recomputes; rate limiting falls back to
in-process counters. `/health` reports `degraded`. See `README.md` §8 and
`docs/ARCHITECTURE.md` §12.

---

## 2. Database

**Q6. Why PostgreSQL as the source of truth?**
Rides, offers, payments and audit events are durable business facts. Redis is allowed to
lose data on restart; PostgreSQL is not. Every monetary and lifecycle decision is committed
there.

**Q7. How is the schema normalized?**
Users hold identity; driver profiles extend drivers 1:1; vehicles are separate; rides
reference users and driver profiles; offers reference rides and drivers; payments are 1:1
with rides; payment events and ride events are append-only children. There is no repeating
group and no derived fare stored twice.

**Q8. Which constraints enforce correctness?**
Coordinate and money checks, `COMPLETED`/`CANCELLED` timestamp checks, case-insensitive
email uniqueness, `(rider_id, request_key)` uniqueness, partial unique indexes for one
active ride per rider/driver, `(ride_id, driver_id)` offer uniqueness, and
`(payment_id, payload_hash)` webhook uniqueness. See `docs/DATABASE.md`.

**Q9. Why partial unique indexes?**
A rider may have many historical rides but only one active one. A partial index expresses
“unique only among rows matching this predicate”, which a plain unique index cannot.

**Q10. Why `NUMERIC` for coordinates and money?**
`NUMERIC` avoids binary floating-point drift for fares and gives deterministic distances.
JavaScript converts to numbers only for presentation and the final rounding step.

**Q11. How do migrations work?**
Filename-ordered SQL files, each applied in a transaction with a checksum stored in
`schema_migrations`. A mismatch aborts startup. An advisory lock prevents two containers
from migrating simultaneously.

---

## 3. Matching and concurrency

**Q12. How does a driver get selected?**
Online + fresh Redis location (≤15s) + no active ride + not already offered this ride.
Candidates are ranked by straight-line distance to pickup, nearest first.

**Q13. How are offers timed?**
The worker creates an offer with `expires_at = now() + 15s`. Every tick expires stale
pending offers and emits `offer_expired`. Rejected or expired offers free the ride for the
next candidate.

**Q14. What happens if nobody accepts?**
After the 60-second matching window the worker cancels the ride with
`NO_DRIVER_AVAILABLE`, records the reason and notifies the rider.

**Q15. How do you guarantee exactly one driver?**
Two layers. First, acceptance locks the ride, driver profile, rider and offer rows in a
fixed order and re-checks state. Second, partial unique indexes reject a second active ride
at the database level. The second concurrent accept gets `409 DRIVER_UNAVAILABLE`.

**Q16. Why lock in a fixed order?**
Consistent ordering prevents deadlocks between acceptance, cancellation and status updates.
The documented order is ride → driver profile → user → offer.

**Q17. Why also use `pg_try_advisory_xact_lock`?**
It prevents two matching workers from offering the same ride at the same time. It is
transaction-scoped, so it releases automatically on commit or rollback.

**Q18. How is the race actually tested?**
`tests/concurrency.test.js` sends two accepts with `Promise.all`, asserts one `200` and one
`409`, then queries PostgreSQL to assert exactly one active assignment.

**Q19. Could two riders get the same driver in production?**
Not through this code path. The driver row lock serialises accepts, and
`uq_driver_active_ride` is the final guard even if application logic were bypassed.

---

## 4. Idempotency and payments

**Q20. What is idempotency and where is it stored?**
Repeating the same request must not create a second effect. Booking keys and payload
fingerprints live in the `rides` table, so they survive restarts and work across processes.

**Q21. What if the same key is used with different coordinates?**
The fingerprint differs and the API returns `409 IDEMPOTENCY_KEY_REUSED` instead of silently
returning the wrong ride.

**Q22. How is the payment callback authenticated?**
The backend signs `eventId|paymentId|providerRef|amount|outcome` with HMAC-SHA256 using a
server-only secret. The webhook recomputes the signature and compares it in constant time.

**Q23. Why can the browser relay the callback safely?**
The browser receives a signed payload, not the secret. It cannot forge a different amount or
outcome because the signature would no longer match.

**Q24. How are duplicate webhooks handled?**
`payment_events` stores a unique `(payment_id, payload_hash)`. The second callback returns
`duplicate: true` and applies nothing.

**Q25. What if a payment fails and the rider retries?**
The same payment row is reused, `attempt_count` increments, a new provider reference is
generated only if needed, and a successful retry is allowed.

**Q26. Why not trust the amount from the client?**
The amount is copied from the server-side ride estimate. The callback must also match that
amount, so a tampered payload fails even with a valid signature over different data.

---

## 5. Security

**Q27. How is privilege escalation prevented?**
Public registration accepts only `RIDER` and `DRIVER`; `ADMIN` fails validation. Admins come
only from the seed. Tests assert this explicitly.

**Q28. Role check vs ownership check?**
Both are required. A rider role does not mean access to every ride; the service also checks
`rider_id`/`driver_id`. Unauthorized reads return `404` to avoid leaking existence.

**Q29. Where is the JWT stored and what is the trade-off?**
In `sessionStorage` for this demo, cleared on tab close. It is readable by JavaScript, so a
strict Content-Security-Policy and XSS prevention matter. A production system should prefer
short-lived access tokens in httpOnly, Secure, SameSite cookies with CSRF protection.

**Q30. How are brute-force attempts limited?**
Redis fixed windows: login per IP + email (10 per 5 minutes), booking (10/min), quotes
(30/min), locations (60/min), payments (20/min), webhook (60/min). If Redis fails, an
in-memory counter preserves a degraded limit.

**Q31. What protects SQL injection?**
All queries use parameter placeholders (`$1`, `$2`); user input is never interpolated into
SQL text.

---

## 6. Real-time and frontend

**Q32. How are sockets authenticated?**
The JWT is sent in the Socket.IO handshake. The server verifies it and reloads the user
before accepting the connection. Clients join `user:<id>` automatically.

**Q33. Can a rider subscribe to someone else's ride room?**
No. `ride:subscribe` checks that the caller is the rider, the assigned driver, or an admin.
Otherwise it returns `{ ok: false }`.

**Q34. What if a socket event is missed?**
The frontend polls active ride and offers as a fallback. Real-time is an optimisation, not
the only delivery mechanism.

**Q35. How does the driver location simulation work?**
The driver page computes a step toward pickup or destination every 5 seconds and posts it.
The backend stores it in Redis with a 30-second TTL and emits it to the ride participants.

---

## 7. Testing and operations

**Q36. What is tested automatically?**
Auth/RBAC, fares, booking idempotency, the full lifecycle, cancellation, the concurrent
accept race, cross-driver offer theft, payment signature abuse, duplicate callbacks, failure
retry, Redis TTL, stale-location exclusion, cache-aside, and nearby-driver privacy. Currently
85 tests in 19 suites.

**Q37. Why a separate test database?**
`NODE_ENV=test` selects `govia_test_db`; each suite runs migrations and truncates tables.
Tests never touch demonstration data in `govia_db`.

**Q38. How is monitoring real rather than fabricated?**
Middleware records every request, status and duration in an in-process registry. Cache hits,
matching attempts, conflicts, socket events and rate-limit rejections are incremented at the
point they happen. The admin page renders that snapshot. It is explicitly not Prometheus.

**Q39. What are the main scaling bottlenecks?**
The single matching worker, single Socket.IO process without a Redis adapter, and admin
aggregates on the primary database. The documented path is a dedicated worker/queue, a
Socket.IO adapter, and read replicas.

**Q40. What would you improve with more time?**
Production token handling, Prometheus/Grafana, a real routing engine, browser automation
tests, vehicle classes and surge pricing, and load testing the matching path.

---

## 8. Reflection questions

**Q41. What was the hardest bug?**
The matching worker crashed when the deadline query returned an unexpected shape
(`expiredRides is not iterable`). It was fixed by iterating `rows` correctly and adding a
regression path; the fix is in the history as `fix(matching): …`.

**Q42. What did you learn about correctness?**
Application checks are not enough on their own. The strongest guarantee came from putting
invariants in the schema — partial unique indexes — and then testing the race rather than
assuming it.

**Q43. What is the most honest limitation?**
The distance model is a straight line, the payment provider is simulated, and the worker and
metrics are process-local. The reports state this rather than presenting the prototype as a
production service.
