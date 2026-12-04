# GoVia — Requirement and Syllabus Mapping

This document maps each assessment expectation to the implementation and to concrete
evidence that can be inspected or demonstrated. It is written against the FA-1 case study
brief, not against invented syllabus unit numbers.

---

## 1. Core requirement matrix

| # | Expectation | Implementation | Evidence |
| --- | --- | --- | --- |
| 1 | A named, working ride-sharing application | **GoVia**, tagline “Your Journey. Your Way.”, React + Express + PostgreSQL + Redis + Socket.IO | `README.md`, running app on `:5174` |
| 2 | Three roles with different capabilities | `RIDER`, `DRIVER`, `ADMIN`; role-specific navigation and guards | `src/config/constants.js`, `frontend/src/routes/ProtectedRoute.jsx` |
| 3 | Public registration cannot create admins | Validator allows only `RIDER`/`DRIVER`; admin exists only in seed | `auth.service.js`, `tests/auth.test.js` |
| 4 | Real authentication | bcrypt hashes, JWT HS256, issuer + expiry, per-request user reload | `middleware/auth.js`, `modules/auth/*` |
| 5 | Role-based authorization | `requireRole`, `requireDriver`, `requireAdmin` + resource ownership checks | `middleware/auth.js`, `tests/auth.test.js` |
| 6 | Ride lifecycle state machine | `REQUESTED → ASSIGNED → ARRIVED → IN_PROGRESS → COMPLETED`; cancellation before start | `RIDE_TRANSITIONS`, `ride.service.js` |
| 7 | Invalid transitions rejected | `409 INVALID_TRANSITION`; UI only shows legal actions | `ride.service.js`, `tests/rides.test.js` |
| 8 | Server-side fare | Base ₹40 + ₹12/km + ₹2/min, haversine distance, rounded on the server | `fare.service.js`, `tests/fare.test.js` |
| 9 | Demo geography | Chitkara University, Sector 17, Railway Station, Elante, Airport, Phase 7, Rajpura with real OSM coordinates | `frontend/src/utils/locations.js`, `seeds/seed.js` |
| 10 | Map interface | Leaflet + OpenStreetMap, markers, route polyline, tile-failure fallback | `components/MapView.jsx` |
| 11 | Transactional driver acceptance | One transaction: ride → driver profile → rider → offer locks | `offer.service.js` |
| 12 | Exactly-one assignment race test | Two simultaneous accepts → one `200`, one `409`; DB assertion | `tests/concurrency.test.js` |
| 13 | Booking idempotency | Persisted key + payload fingerprint; replay returns the same ride | `ride.service.js`, `tests/rides.test.js` |
| 14 | Payment idempotency | `payment_events (payment_id, payload_hash)` unique inbox | `006_create_payments.sql`, `tests/payments.test.js` |
| 15 | Simulated payment with signed webhook | HMAC-SHA256 over `eventId\|paymentId\|providerRef\|amount\|outcome` | `payment.service.js`, `tests/payments.test.js` |
| 16 | Offer timeout | 15 seconds (`OFFER_TIMEOUT_SECONDS`), worker expires stale offers | `matching.service.js`, `offer.repository.js` |
| 17 | Matching window | 60 seconds, then `NO_DRIVER_AVAILABLE` cancellation | `matching.service.js` |
| 18 | Location update interval | Driver UI simulates GPS every 5 seconds | `DriverDashboard.jsx` |
| 19 | Location freshness | 15-second freshness filter in Redis reads | `matching.service.js`, `nearby.service.js` |
| 20 | Redis TTL | 30-second live-location key, 300s fare cache, 20s dashboard cache | `location.service.js`, `cache.js`, `tests/cache.test.js` |
| 21 | Real-time updates | Authenticated Socket.IO, personal and ride rooms | `sockets/io.js`, `SocketContext.jsx` |
| 22 | Admin dashboard | Counts, status distribution, 7-day revenue, cached 20s | `admin.service.js`, `AdminOverviewPage.jsx` |
| 23 | Admin tables | Users, drivers, rides, payments with search/filter/pagination | `admin.service.js`, `frontend/src/pages/admin/*` |
| 24 | Monitoring with real metrics | Request counts, status mix, latency percentiles, cache hit rate, matching, sockets, rate limits | `utils/metrics.js`, `AdminMonitoringPage.jsx` |
| 25 | System Design Lab | Cache, race, idempotency, rollback demos against real services | `modules/lab/*`, `AdminLabPage.jsx` |
| 26 | Documentation | README + architecture, database, API, mapping, test, demo, viva, report, progress, Git | `README.md`, `docs/` |
| 27 | Postman collection | 8 folders covering every endpoint and signed webhook relay | `postman/GoVia.postman_collection.json` |
| 28 | Automated tests | 79 tests / 18 suites against `govia_test_db` | `backend/tests/`, `docs/TEST_REPORT.md` |
| 29 | Seed data | Idempotent demo users, vehicles, history, payments; drivers start offline | `seeds/seed.js` |
| 30 | Incremental Git history | Conventional commits, atomic scope, no secrets | `docs/GIT_DEVELOPMENT_REPORT.md` |
| 31 | Premium, responsive UI | Off-white/charcoal palette, green/red accents, loading/empty/error states | `frontend/src/styles/index.css`, screenshots |
| 32 | Honest limitations | Straight-line distance, simulated payment, in-process worker/metrics | `README.md` §8 |

---

## 2. Rubric-area self-assessment

| Area | Level | Justification | Caveat |
| --- | --- | --- | --- |
| Problem understanding | **Strong** | End-to-end role journeys, explicit state machine, fare and payment rules | No formal user research; brief-derived |
| Architecture | **Strong** | Clear modular monolith, documented boundaries, failure modes, scaling path | Single deployable process |
| Database design | **Strong** | Normalized tables, constraints, partial unique indexes, audit trail, checksummed migrations | One vehicle per driver |
| Transactions & concurrency | **Strong** | Row locks, fixed lock order, advisory lock, DB uniqueness, race test | No load test at production scale |
| Caching & Redis | **Strong** | TTL locations, cache-aside, rate limits, degraded behavior, TTL tests | No cluster/sentinel |
| Idempotency | **Strong** | Booking key + fingerprint; webhook event inbox; replay tests | Key retention is permanent in prototype |
| Security | **Strong** | JWT + RBAC + ownership, bcrypt, HMAC webhook, rate limits, helmet, parameterized SQL | Token in `sessionStorage` for demo; httpOnly cookie preferable in production |
| Real-time | **Strong** | Authenticated sockets, room authorization, polling fallback | No horizontal Socket.IO adapter |
| Observability | **Adequate** | Real in-process counters, health/readiness, request ids | Not exported to Prometheus/Grafana |
| Testing | **Strong** | 79 unit and integration tests including races and forged callbacks | No browser automation suite |
| DevOps | **Adequate** | Docker Compose, Nginx, health checks, CI planned | Docker not executed on the author's machine |
| UI/UX | **Strong** | Cohesive design system, responsive layouts, clear states | No formal accessibility audit |
| Documentation | **Strong** | Ten focused documents plus Postman | Diagrams are text/Mermaid, not exported images |

---

## 3. Mapping to common system-design topics

| Topic | Where it appears in GoVia |
| --- | --- |
| Requirements engineering | Role journeys, lifecycle rules, explicit non-goals |
| Modularity and separation of concerns | route → controller → service → repository |
| Relational modelling and normalization | Seven tables, foreign keys, 1:1 driver extension |
| Indexing | Partial unique indexes, history and pending-offer indexes |
| Transactions and isolation | `withTransaction`, `FOR UPDATE`, lock ordering |
| Race conditions | Concurrent offer acceptance test |
| Idempotency | Booking key/fingerprint, webhook event inbox |
| Caching strategies | Cache-aside with TTL and hit/miss metrics |
| Event-driven communication | Socket.IO events for offers, status, location, payment |
| Security | JWT, RBAC, ownership, HMAC, rate limiting, input validation |
| Observability | Request ids, structured logs, latency percentiles, health probes |
| Failure and degradation | Redis fallbacks, matching pause, graceful shutdown |
| Testing | Unit/integration tests, concurrency and signature abuse cases |
| Technical communication | Demo script, viva guide, implementation report |

---

## 4. What is deliberately out of scope

- Real payment gateway integration and PCI scope.
- Road-network routing and live traffic ETAs.
- Multiple vehicles per driver, vehicle classes, surge pricing.
- Push notifications, SMS/email verification, password reset.
- Multi-region deployment and horizontal Socket.IO fan-out.
- Prometheus/Grafana, tracing, centralized log aggregation.

These are stated as future work rather than implied to exist.
