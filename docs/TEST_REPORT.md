# GoVia — Test Report

**Date:** 2026-12-04  
**Build:** final local verification build  
**Author:** project author  
**Environment:** macOS (darwin), Node.js v24.19.0, PostgreSQL 16, Redis 7

---

## 1. Test strategy

Three layers:

1. **Automated integration tests** — real HTTP requests against a real Express process,
   real PostgreSQL test database and real Redis. No mocked database or mocked transaction
   manager.
2. **Manual browser verification** — role journeys exercised in the running React app.
3. **Build verification** — Vite production build for the frontend.

The automated suite is the primary evidence. Manual checks cover rendering, navigation and
cross-tab real-time behaviour that the API tests cannot observe.

---

## 2. How to reproduce

```bash
# Infrastructure
brew services start postgresql@16
brew services start redis

# Test database (once)
psql postgres -c "CREATE DATABASE govia_test_db OWNER govia;"

# Run
cd backend
npm test
```

The test script is:

```json
"test": "NODE_ENV=test node --test --test-concurrency=1 tests/*.test.js"
```

`NODE_ENV=test` makes the pool select `TEST_DATABASE_URL`. Each suite runs migrations and
truncates `payment_events, payments, ride_events, ride_offers, rides, vehicles,
driver_profiles, users` with `RESTART IDENTITY CASCADE`, then clears `rate:*` Redis keys.
Suites run sequentially to keep rate-limit windows and fixture identities deterministic.

---

## 3. Summary

| Metric | Result |
| --- | --- |
| Test files | 19 |
| Suites | 20 |
| Tests | **91** |
| Passed | **91** |
| Failed | **0** |
| Cancelled / skipped | 0 |
| Wall time | ≈ 5.0 s (excluding process startup) |
| Frontend production build | Passed |

```
ℹ tests 91
ℹ suites 20
ℹ pass 91
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
```

---

## 4. Results by suite

### 4.1 Authentication and authorization — 9/9

| Test | Assertion |
| --- | --- |
| Registers a rider and returns a usable JWT | `201`, role `RIDER`, `/auth/me` succeeds |
| Rejects duplicate email | `409 EMAIL_TAKEN` |
| Never allows public registration as ADMIN | `400`, role validation error |
| Enforces password strength and confirmation | weak password and mismatch both `400` |
| Registers a driver with a vehicle | `201`, vehicle returned, initially offline |
| Logs in; rejects bad credentials and unknown accounts identically | `200`; both failures `401` with the same message |
| Rejects missing and tampered tokens | both `401` |
| Enforces RBAC | rider → admin endpoint `403`; admin `200` |
| Does not trust a stale token after account deletion | deleted account token `401` |

### 4.2 Fare quotes — 2/2

| Test | Assertion |
| --- | --- |
| Calculates fare on the server | distance ≈ haversine, duration = distance/24 h, total = base + distance + time, route type labelled |
| Rejects malformed coordinates and anonymous callers | latitude 200 → `400`; no token → `401` |

### 4.3 Ride booking and lifecycle — 5/5

| Test | Assertion |
| --- | --- |
| Books and replays idempotently | first `201`; same key `200` + `replayed: true`; same key with different payload `409 IDEMPOTENCY_KEY_REUSED` |
| Blocks a second active ride and requires a key | `409 ACTIVE_RIDE_EXISTS`; missing key `400`; rider cannot drive (`403`) |
| Matches a nearby driver and enforces the state machine | offer received; accept → `ASSIGNED`; second accept `409`; skip to `COMPLETED` `409`; `ARRIVED → IN_PROGRESS → COMPLETED` all `200`; audit events in order |
| Cancels before start, refuses afterwards | cancel `200` with reason; second cancel `409`; rider can book again |
| Hides rides from unrelated users and validates ids | stranger `404`; non-numeric id `400`; active ride resolves correctly |

### 4.4 Concurrent offer acceptance — 2/2

| Test | Assertion |
| --- | --- |
| Two competing rides, one driver | both rides booked; both offers pending; two accepts with `Promise.all` → statuses `[200, 409]`; loser code `DRIVER_UNAVAILABLE`; exactly one `ASSIGNED`, one `REQUESTED`; database has exactly one active assignment |
| Cross-driver acceptance | intruder receives `403 FORBIDDEN`; ride remains `REQUESTED` |

### 4.5 Simulated payments — 4/4

| Test | Assertion |
| --- | --- |
| Rejects payment before completion | `409 RIDE_NOT_COMPLETED` |
| Signs and applies a callback once | HMAC matches, webhook `200`, `applied: true`, `duplicate: false`; replay `duplicate: true`; stored payment `SUCCESS`; re-initiation `409 PAYMENT_ALREADY_SUCCESS` |
| Forged and altered callbacks | forged signature `403`; valid signature over altered amount `400`; malformed payload `403` |
| Failure then retry | failed callback stores `FAILED`; retry creates `PENDING`; successful callback stores `SUCCESS`; `attempt_count` = 2 |

### 4.6 Redis cache, TTL and freshness — 5/5

| Test | Assertion |
| --- | --- |
| Stores locations with bounded TTL | API reports `ttlSeconds`; Redis `TTL` is `> 0` and `<=` configured TTL; nearby feed returns one anonymous marker at distance 0 |
| Excludes stale locations | a location older than the freshness window produces no nearby marker and no offer |
| Fare config cache-aside | first quote `hit: false`; second `hit: true`; configuration identical |
| Cache-aside unit behaviour | miss loads once; hit does not reload; forced refresh reloads again |
| Nearby privacy | anonymous `401`; driver role `403` |

### 4.7 Expanded integration coverage — 33/33

| Suite | Tests | Assertion |
| --- | ---: | --- |
| Driver availability and offers | 5 | Profile/vehicle/stats, availability validation and RBAC, location TTL, offline blocked during an active ride, single rejection then `409` |
| Ride history filters | 4 | Pagination metadata, status filters, invalid page/limit/status, driver-scoped history |
| Admin dashboard and tables | 7 | Dashboard counts and cache miss→hit, user search/role filters, driver table, ride/payment status filters, CSV exports, monitoring shape, non-admin `403` |
| Health, routing and malformed requests | 8 | `/health` and probes, unknown route `404`, malformed JSON `400`, oversized body `413`, auth failures, request-id echo, safe metadata, `no-store` headers |
| Socket ride-room authorization | 6 | Rider ownership, assigned driver, unrelated users rejected, admin access, unknown rides, room naming |
| Rate limiting | 3 | Login and booking windows return `429`, quota headers present |

### 4.8 Unit coverage — 31/31

| Module | Tests | Assertion |
| --- | ---: | --- |
| Geo utilities | 4 | Symmetric haversine distance, coordinate ranges, rounding, trip estimate |
| Pagination utilities | 3 | Defaults, invalid values, metadata boundaries |
| Request validator | 7 | Email normalisation, password rules, string bounds, numeric ranges, coordinates, enums, registration normalisation |
| CSV utilities | 3 | Escaping, column order, empty exports, dated filenames |
| API errors | 4 | Status/code pairs, messages, `asyncHandler` forwarding |
| Metrics | 3 | Percentiles, request/error rate, cache/matching/socket counters |
| Serializers | 7 | Ride, cancelled ride, audit event, offer countdown and expiry |

---

## 5. Manual browser verification

| Check | Result |
| --- | --- |
| Rider login and dashboard | Passed |
| Location presets and map rendering | Passed |
| Live quote with fare breakdown | Passed |
| Book ride and redirect to active ride | Passed |
| Driver login, go online, location acknowledgement | Passed |
| Offer overlay appears and accept succeeds | Passed |
| Rider status updates across assigned/arrived/in-progress/completed | Passed |
| Payment panel completes and shows receipt | Passed |
| Rider history includes the completed ride | Passed |
| Driver earnings reflect successful payments | Passed |
| Admin overview, users, drivers, rides, payments | Passed |
| Admin monitoring metrics | Passed |
| System Design Lab: all four demos | Passed |
| Public registration as rider | Passed |
| Public registration as admin rejected | Passed |
| Responsive layout at desktop and tablet widths | Passed |
| Browser console errors during normal flows | None in final pass |

---

## 6. Build verification

```bash
cd frontend
npm run build
```

Result: success. Output included `dist/index.html`, a CSS bundle and a JS bundle. Vite warned
that the main chunk exceeds 500 kB; this is a performance note, not a failure, and
route-level code splitting is future work.

```bash
cd backend
node -e "import('./src/app.js')"
```

Result: module graph loads without errors.

---

## 7. Coverage gaps and risks

| Gap | Impact | Mitigation |
| --- | --- | --- |
| No browser automation | UI regressions would not be caught automatically | Manual checklist above; Playwright is future work |
| No load test | Throughput and latency under concurrency unknown | Race correctness tested; performance claims are not made |
| Docker Compose not executed locally | Container configuration unverified at runtime | YAML and Dockerfiles reviewed; local services verified natively |
| In-process metrics | Metrics reset on restart and do not aggregate across instances | Documented as a limitation |
| No chaos testing | Redis/PostgreSQL failure modes not fault-injected | Degraded paths implemented and documented |
| Fixed demo password | Seed accounts share a known password | Local/demo only; clearly labelled; never used in production |

---

## 8. Conclusion

All 91 automated tests pass, covering the highest-risk behaviours: authentication and RBAC,
server-side fare, idempotent booking, the full lifecycle, concurrent assignment, payment
callback integrity and Redis TTL/freshness. The expanded suites add driver availability,
offer rejection, history and admin filters, health probes, malformed input, rate limits and
unit coverage for shared utilities. Manual browser verification covers the three role
journeys and the System Design Lab. The remaining gaps are explicitly performance,
container runtime and UI automation rather than correctness of the implemented flows.

> This report reflects the suite at the time of writing. If additional tests are committed,
> re-run `npm test` and update the counts rather than relying on this snapshot.
