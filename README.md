# GoVia — Your Journey. Your Way.

**GoVia — Design and Implementation of a Ride-Sharing System**  
Course: **24CSE0318** · System Design FA-1 assessment  
Stack: React + Vite · Node.js + Express · PostgreSQL 16 · Redis · Socket.IO

GoVia is a working, full-stack ride-sharing system built around a single authoritative
PostgreSQL database, Redis-backed ephemeral state, transactional driver matching and
real-time updates. Every dashboard, fare, list and metric shown in the interface comes
from the API and database — there are no hardcoded demo panels or dead buttons.

---

## 1. What the system does

| Role | Capabilities |
| --- | --- |
| **Rider** | Register/login, saved demo places, server-side fare quote, idempotent booking, live driver tracking, cancel before start, ride history, simulated UPI/card/cash payment |
| **Driver** | Online/offline availability, 5-second location simulation, distance-ranked timed offers, transactional accept/reject, arrived → start → complete controls, earnings and history |
| **Admin** | Operations dashboard, user/driver/ride/payment tables, live monitoring metrics, System Design Lab (cache, race, idempotency, rollback) |

Core ride lifecycle:

```
REQUESTED ──► ASSIGNED ──► ARRIVED ──► IN_PROGRESS ──► COMPLETED
     │            │            │
     └────────────┴────────────┴──► CANCELLED (before the trip starts)
```

Any transition outside this state machine returns **409 `INVALID_TRANSITION`**.

---

## 2. Architecture at a glance

```
┌──────────────────────────────┐        ┌──────────────────────────────┐
│  React SPA (Vite, port 5174) │        │  Nginx (Docker, port 8080)   │
│  Leaflet + OpenStreetMap     │◄──────►│  static app + reverse proxy  │
└──────────────┬───────────────┘        └──────────────┬───────────────┘
               │ HTTPS/JSON + WebSocket                │
┌──────────────▼───────────────────────────────────────▼───────────────┐
│                    Express API (modular monolith, 8000)              │
│  auth · users · drivers · fares · rides · matching · payments        │
│  locations · admin · monitoring · lab   + Socket.IO gateway          │
└──────────────┬───────────────────────────────┬───────────────────────┘
               │ SQL (pool, transactions)      │ Redis commands
┌──────────────▼───────────────┐   ┌───────────▼───────────────────────┐
│ PostgreSQL 16 (authoritative)│   │ Redis (ephemeral)                 │
│ users, rides, offers,        │   │ live driver location (30s TTL),   │
│ payments, events, audit log  │   │ cache-aside, rate-limit counters  │
└──────────────────────────────┘   └───────────────────────────────────┘
```

Key design choices:

- **PostgreSQL is the source of truth.** Redis only holds data that is allowed to disappear:
  live locations, cache entries and rate-limit windows.
- **Plain parameterized SQL**, no ORM — explicit locks, indexes and constraints are visible
  in the code and in the viva.
- **Matching worker** polls every second, ranks online drivers by fresh Redis location, and
  creates a 15-second offer. Acceptance is a transaction with `SELECT … FOR UPDATE`.
- **Exactly-one assignment** is guaranteed twice: row locks serialise competing accepts, and
  partial unique indexes (`uq_driver_active_ride`, `uq_rider_active_ride`) reject duplicates
  at the database level.
- **Booking and payment idempotency** are persisted in PostgreSQL, not only in memory.

Detailed write-ups: [ARCHITECTURE](docs/ARCHITECTURE.md) · [DATABASE](docs/DATABASE.md) ·
[API](docs/API_DOCUMENTATION.md).

---

## 3. Quick start (local)

### Prerequisites

- Node.js **20+**
- PostgreSQL **16**
- Redis **7**

### 3.1 Create the databases

```bash
psql postgres -c "CREATE ROLE govia LOGIN PASSWORD 'govia_local_password';"
psql postgres -c "CREATE DATABASE govia_db OWNER govia;"
psql postgres -c "CREATE DATABASE govia_test_db OWNER govia;"
```

### 3.2 Backend

```bash
cd backend
cp .env.example .env        # then set unique local secrets
npm install
npm run migrate
npm run seed
npm run dev                 # http://localhost:8000
```

Generate local secrets rather than keeping the placeholders:

```bash
openssl rand -hex 32        # JWT_SECRET
openssl rand -hex 32        # PAYMENT_WEBHOOK_SECRET
```

### 3.3 Frontend

```bash
cd frontend
cp .env.example .env        # VITE_API_URL=http://localhost:8000/api/v1
npm install
npm run dev                 # http://localhost:5174
```

### 3.4 Demo accounts

All seeded local accounts use the password **`Govia@123`**.

| Email | Role | Notes |
| --- | --- | --- |
| `rider1@govia.demo` | RIDER | Pre-seeded ride history |
| `rider2@govia.demo` | RIDER | Second rider for race scenarios |
| `driver1@govia.demo` | DRIVER | Maruti Suzuki Dzire, starts offline |
| `driver2@govia.demo` | DRIVER | Hyundai Aura, starts offline |
| `driver3@govia.demo` | DRIVER | Tata Tigor, starts offline |
| `admin@govia.demo` | ADMIN | Seed-only account; public registration can never create an admin |

> Seeded records are clearly demonstration data, not real customer activity.

---

## 4. Tests

The backend suite runs against the separate `govia_test_db` database and truncates it
between test files.

```bash
cd backend
npm test
```

Result on the final build: **91 tests across 20 suites, 91 passing**.

| Suite | Coverage |
| --- | --- |
| Authentication and authorization | Registration, login, JWT tampering, RBAC, deleted-account tokens, admin escalation |
| Fare quotes | Server-side base + distance + time formula, invalid coordinates, unauthenticated calls |
| Ride booking and lifecycle | Idempotent booking, replay, key reuse, active-ride guard, full state machine, audit trail, cancellation |
| Concurrent offer acceptance | Two riders race for one driver → exactly one assignment; cross-driver accept rejected |
| Simulated payments | HMAC webhook, duplicate callback, forged signature, altered amount, failure then retry |
| Redis cache and TTL | Location TTL, stale-location exclusion, cache-aside hit/miss, anonymous nearby-driver privacy |

See [TEST_REPORT](docs/TEST_REPORT.md) for the full report.

---

## 5. Docker (single command)

```bash
docker compose up --build
```

- App: <http://localhost:8080>
- API: <http://localhost:8000>
- PostgreSQL: `localhost:5432` · Redis: `localhost:6379`

The backend container runs migrations, seeds idempotent demo data, then starts the API.
Override `JWT_SECRET`, `PAYMENT_WEBHOOK_SECRET` and `POSTGRES_PASSWORD` in the shell or a
local `.env` file before sharing the stack.

---

## 6. Project layout

```
GoVia/
├── backend/
│   ├── migrations/          # 7 checksummed SQL migrations
│   ├── seeds/               # idempotent demo seed + reset script
│   ├── src/
│   │   ├── config/          # env, pool, Redis, migration runner
│   │   ├── middleware/      # auth, RBAC, rate limit, errors, request ids
│   │   ├── modules/         # auth, rides, matching, payments, admin, lab …
│   │   ├── sockets/         # authenticated Socket.IO gateway
│   │   └── utils/           # cache, geo, metrics, validation, pagination
│   └── tests/               # node:test integration suites
├── frontend/
│   └── src/
│       ├── pages/           # rider, driver, admin, auth
│       ├── components/      # map, payment panel, UI primitives
│       ├── context/         # auth, socket, toast
│       └── services/        # typed API wrappers
├── infrastructure/nginx/    # production-style reverse proxy
├── postman/                 # collection + local environment
├── docs/                    # design, API, testing and viva material
└── docker-compose.yml
```

---

## 7. Documentation index

| Document | Purpose |
| --- | --- |
| [ARCHITECTURE](docs/ARCHITECTURE.md) | Components, request flow, matching algorithm, concurrency, security |
| [DATABASE](docs/DATABASE.md) | ER model, tables, constraints, indexes, invariants |
| [API_DOCUMENTATION](docs/API_DOCUMENTATION.md) | Every endpoint, payload, status code and socket event |
| [SYLLABUS_MAPPING](docs/SYLLABUS_MAPPING.md) | Requirement → implementation → evidence matrix |
| [TEST_REPORT](docs/TEST_REPORT.md) | Automated and manual verification results |
| [DEMO_GUIDE](docs/DEMO_GUIDE.md) | Ten-minute live demonstration script |
| [VIVA_GUIDE](docs/VIVA_GUIDE.md) | Examiner questions with model answers |
| [IMPLEMENTATION_REPORT](docs/IMPLEMENTATION_REPORT.md) | Academic report: objectives, method, results, limitations |
| [DEVELOPMENT_PROGRESS](docs/DEVELOPMENT_PROGRESS.md) | Phase checklist and current state |
| [GIT_DEVELOPMENT_REPORT](docs/GIT_DEVELOPMENT_REPORT.md) | Commit strategy and history analysis |

---

## 8. Honest limitations

- Distance and duration use a **straight-line approximation**, not a road-routing engine;
  the UI labels this explicitly.
- Payments are **simulated**. No card data is collected or stored; the provider callback is
  signed by the backend and relayed by the browser.
- The matching worker is an in-process poller. The advisory lock and unique indexes make
  assignment correct, but a horizontally scaled deployment would move the worker to a
  dedicated process or job queue.
- Monitoring metrics are **in-process** since the last restart, not Prometheus/Grafana.
- One vehicle per driver and one logical payment row per ride are deliberate prototype
  simplifications.
