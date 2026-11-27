# GoVia — Git Development Report

This report explains how the repository history was produced, how to review it, and what
the history does and does not claim.

---

## 1. Commit conventions

GoVia uses [Conventional Commits](https://www.conventionalcommits.org/) with a scoped
subject:

```
<type>(<scope>): <imperative summary>
```

| Type | Meaning | Example |
| --- | --- | --- |
| `feat` | New user-visible or API capability | `feat(matching): add transactional offer acceptance with row locks` |
| `fix` | Correction of a real defect | `fix(matching): iterate deadline cancellation rows and return 400 for bad JSON` |
| `refactor` | Behaviour-preserving restructuring | `refactor(drivers): serve vehicle profile through cache-aside` |
| `test` | Test-only change | `test(server): cover ride lifecycle, offer race and payment idempotency` |
| `docs` | Documentation only | `docs(database): document schema, invariants and migration strategy` |
| `build` | Build, container or deployment configuration | `build(infra): add Docker Compose stack, Nginx proxy and Postman collection` |
| `chore` | Workspace and tooling setup | `chore(backend): initialize Express backend workspace` |

Scopes used: `repo`, `backend`, `frontend`, `database`, `auth`, `security`, `rides`,
`matching`, `payments`, `driver`, `locations`, `admin`, `monitoring`, `platform`, `cache`,
`seed`, `socket`, `utils`, `validation`, `web`, `infra`, `api`, `architecture`, `database`,
`testing`, `mapping`, `demo`, `viva`, `report`, `progress`, `readme`.

Rules followed:

- Imperative mood (`add`, not `added`).
- One logical change per commit where practical.
- No commit that leaves the backend unloadable or the frontend unbuildable.
- No secrets, credentials, `.env` files or database dumps committed.
- No force-push, no history rewrite, no fabricated author identities.
- No fabricated timestamps. Commits are dated when they were actually made.

---

## 2. Snapshot statistics

At the time of writing:

| Metric | Value |
| --- | ---: |
| Total commits | **62** |
| `feat` | 40 |
| `docs` | 10 |
| `chore` | 4 |
| `test` | 3 |
| `fix` | 3 |
| `refactor` | 1 |
| `build` | 1 |
| Files tracked (source, docs, config) | ≈ 130 |
| Development span | Single-day incremental build (2026-12-04) |

The history will continue to grow toward the agreed **100–150 commit** range through
genuine forward work. The final count should be read from the repository:

```bash
git rev-list --count HEAD
```

A single-day span is stated plainly: the project was built in one focused session rather
than backdating commits to look like a multi-week effort.

---

## 3. Development phases

### Phase 1 — Repository and workspace foundation (commits 1–2)

```
aee768a chore(repo): initialize GoVia repository with ignore rules
1c3d48f chore(backend): initialize Express backend workspace
3e1b09d chore(frontend): initialize React Vite frontend workspace
```

Outcome: a clean workspace with ignored dependencies, environment files and build output.

### Phase 2 — Shared backend primitives (commits 3–12)

Environment, logger, errors, PostgreSQL pool/transactions, Redis client, domain constants,
geo/pagination utilities, metrics, cache utilities, validator.

This phase deliberately front-loaded the primitives so later modules would not duplicate
configuration or invent inconsistent error shapes.

### Phase 3 — Database schema as atomic migrations (commits 13–21)

One commit per table: users, driver profiles, vehicles, rides, ride offers, payments and
payment events, ride events, then the checksummed migration runner.

Why one table per commit: each migration is independently reviewable, and the constraints
that carry the correctness story (partial unique indexes, idempotency keys) are visible in
isolation.

### Phase 4 — Authentication, security and HTTP plumbing (commits 22–29)

JWT signing/verification, authentication middleware, RBAC, rate limiting, repositories,
transactional registration/login, request logging, JSON error handling.

### Phase 5 — Fare, ride and socket core (commits 30–38)

Server-side quotes; ride persistence and locking; idempotent booking, lifecycle and
cancellation; Socket.IO authentication and ride-room authorization.

### Phase 6 — Matching (commits 39–41)

Distance ranking over fresh Redis locations, timed offer creation, transactional acceptance
with row locks and unique-index handling.

### Phase 7 — Locations, drivers, payments (commits 42–46)

TTL location storage, anonymous nearby feed, driver availability/location/earnings,
simulated provider, HMAC webhook and payment idempotency.

### Phase 8 — Admin, monitoring, lab, seed, server wiring (commits 47–52)

Dashboard and tables, monitoring service, System Design Lab, profile endpoint, sockets and
worker wiring, graceful shutdown, idempotent seed and reset.

### Phase 9 — Frontend (commits 53–57)

Vite foundation and design system, auth/rider/payment pages, driver workspace, admin
console and lab, role-based routing.

### Phase 10 — Tests (commits 58–60)

Isolated test harness, auth/fare coverage, lifecycle and race coverage, payment
idempotency, Redis TTL and cache-aside.

### Phase 11 — Infrastructure and documentation (commits 61 onward)

Docker Compose, Nginx, Postman collection, README, architecture, database, API, mapping,
demo, viva, implementation report, test report, progress and this report.

---

## 4. What makes the history reviewable

### Atomic schema commits

Each table is its own commit with its constraints and indexes. A reviewer can inspect
`004_create_rides.sql` alone and see:

- the lifecycle status check;
- the `COMPLETED`/`CANCELLED` timestamp checks;
- the idempotency unique index;
- the partial unique indexes for one active ride per rider and driver.

### Layer-by-layer feature commits

Matching is split into:

1. ranking and timed offer creation;
2. transactional acceptance;
3. race-condition fixes.

This mirrors the design reasoning: select candidates, then protect the critical section,
then harden edge cases.

### Tests as their own commits

Test files are not bundled into feature commits. A reviewer can see exactly when coverage
for the race, the webhook replay and Redis TTL was added.

### Fixes separated from features

The matching worker defect is a standalone `fix` commit, not hidden inside a feature
commit. That makes the debugging story visible.

---

## 5. Representative commits

| Commit | Why it matters |
| --- | --- |
| `aee768a` | Repository initialisation |
| `38687c5` | Central role and lifecycle constants |
| `5de30d3` | Rides schema with lifecycle and active-ride constraints |
| `95805e1` | Transactional registration, login and profile |
| `5871e37` | Idempotent booking, lifecycle and cancellation |
| `1eea50e` | Transactional offer acceptance with row locks |
| `6e5cef2` | Simulated payment provider with signed webhook |
| `8759b63` | Database-backed admin dashboard and monitoring |
| `6b98617` | Matching worker defect fix |
| `286c0ab` | Isolated test harness |
| `e48bfc4` | Lifecycle, race and payment tests |
| `bda523d` | Docker, Nginx and Postman |
| `5cf4513` | Complete API documentation |

Hashes are stable because the history is not rewritten.

---

## 6. History hygiene

Verified:

```bash
# No environment files or secrets tracked
git ls-files | grep -E '(^|/)\.env$' || echo "no .env tracked"

# No database dumps
git ls-files | grep -E '\.(dump|sql\.gz)$' || echo "no dumps tracked"

# No node_modules or build output
git ls-files | grep -E 'node_modules|^frontend/dist/' || echo "no dependencies or dist tracked"
```

- `.env.example` files contain placeholders only.
- Real local secrets were generated for the running instance and never committed.
- `sessionStorage` tokens exist only in the browser at runtime.
- Seed passwords are explicitly labelled local demonstration credentials.
- No author identity was fabricated; commits use the configured local Git identity.

---

## 7. Relationship to the commit target

The original brief suggested roughly 200–300 meaningful commits. The first build produced
52 substantive commits because work was delivered in module-sized slices rather than
artificially fragmented.

The revised target is **100–150 total commits**. The approach is:

- continue with genuine documentation, tests, quality improvements and robustness features;
- never create empty, no-op or duplicate commits;
- never backdate commits or rewrite existing history;
- report the true final count from `git rev-list --count HEAD`.

At the time of writing the total is 62. The expected landing zone after the planned work is
approximately **110–120**, which is inside the agreed range.

---

## 8. How to review the history

```bash
# Compact overview
git log --oneline --reverse

# Group by phase
git log --oneline --reverse | sed -n '1,20p'
git log --oneline --reverse | sed -n '21,40p'
git log --oneline --reverse | sed -n '41,62p'

# Inspect one commit
git show 1eea50e --stat
git show 1eea50e

# Files changed per commit
git log --stat --oneline

# Confirm no secrets
git ls-files | grep -E '(^|/)\.env$' || echo "clean"

# Final count
git rev-list --count HEAD
```

---

## 9. Limitations of this report

- Counts are a snapshot; later commits change them.
- The project was built in one session, so all commit dates fall on the same day. This is
  reported honestly rather than simulated.
- Commit size is not uniform. Schema and infrastructure commits are larger than
  documentation commits.
- The history proves incremental delivery and separation of concerns; it does not by itself
  prove code quality. The tests and the running system are the quality evidence.
