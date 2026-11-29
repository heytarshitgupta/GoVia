# GoVia — Operations Runbook

Practical instructions for running, checking, resetting and recovering the local system.

---

## 1. Services and ports

| Service | Local address | Notes |
| --- | --- | --- |
| Frontend (Vite) | `http://localhost:5174` | Development server |
| Backend API | `http://localhost:8000` | Express + Socket.IO |
| Health | `http://localhost:8000/health` | Public summary |
| Readiness | `http://localhost:8000/health/ready` | Database + Redis checks |
| PostgreSQL | `localhost:5432` | Database `govia_db` |
| Redis | `localhost:6379` | Ephemeral state |
| Docker front door | `http://localhost:8080` | Nginx + built SPA |

---

## 2. Start and stop

### macOS with Homebrew

```bash
brew services start postgresql@16
brew services start redis

cd backend && npm run dev
cd frontend && npm run dev
```

Stop:

```bash
brew services stop redis
brew services stop postgresql@16
```

### Docker

```bash
docker compose up --build
docker compose down
docker compose down -v   # also removes database and Redis volumes
```

---

## 3. Configuration

Backend reads `backend/.env` (see `backend/.env.example`). Required:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `TEST_DATABASE_URL` | Test database |
| `REDIS_URL` | Redis connection string |
| `JWT_SECRET` | Token signing key |
| `PAYMENT_WEBHOOK_SECRET` | HMAC key for simulated callbacks |

Timing and fare defaults are documented in `.env.example`. Do not commit `.env`.

Generate local secrets:

```bash
openssl rand -hex 32
```

---

## 4. Database operations

```bash
cd backend

npm run migrate      # idempotent, checksummed
npm run seed         # idempotent demo data
npm run reset:demo   # remove demonstration data
```

Inspect:

```bash
psql -d govia_db -c "SELECT status, count(*) FROM rides GROUP BY status;"
psql -d govia_db -c "SELECT count(*) FROM ride_offers WHERE status = 'PENDING';"
psql -d govia_db -c "SELECT payment_id, ride_id, status, attempt_count FROM payments ORDER BY payment_id DESC LIMIT 10;"
psql -d govia_db -c "SELECT filename, applied_at FROM schema_migrations ORDER BY filename;"
```

### Backup and restore

```bash
pg_dump -d govia_db -Fc -f govia_backup.dump
pg_restore -d govia_db --clean --if-exists govia_backup.dump
```

Dumps are ignored by Git and must not be committed.

---

## 5. Redis operations

```bash
redis-cli ping
redis-cli KEYS 'driver:location:*'
redis-cli TTL driver:location:22
redis-cli GET cache:fare-config
redis-cli --scan --pattern 'rate:*' | head
```

Safe to flush in development:

```bash
redis-cli FLUSHDB
```

Flushing loses live positions, caches and rate-limit windows only. Rides and payments remain
in PostgreSQL.

---

## 6. Health checks

```bash
curl -s http://localhost:8000/health | jq
curl -s http://localhost:8000/health/live | jq
curl -s http://localhost:8000/health/ready | jq
```

Expected healthy summary:

```json
{
  "success": true,
  "data": { "status": "ok", "service": "govia-backend", "timestamp": "..." }
}
```

`status: degraded` means PostgreSQL is up but Redis is not. Matching pauses; the rest of the
API continues.

---

## 7. Logs

Local development writes structured JSON to stdout. Typical locations when started in the
background:

```bash
tail -f /tmp/govia-backend.log
tail -f /tmp/govia-frontend.log
```

Look for:

- `http_request` — method, route, status, duration;
- `matching_worker_started`;
- `ride_offer_created`;
- `ride_cancelled_no_driver`;
- `redis_unavailable`;
- `server_start_failed`.

Passwords and tokens are never logged.

---

## 8. Smoke test

With the stack running and seeded:

```bash
./scripts/smoke-test.sh
```

It logs in as the seeded rider and driver, clears an active ride, quotes, books twice with the
same idempotency key, waits for an offer, accepts, completes the lifecycle, initiates a
payment, relays the signed webhook, verifies the duplicate callback, and leaves the driver
offline. It adds one completed ride to the demonstration database.

---

## 9. Common failures

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `Missing required environment variables` | No `backend/.env` | Copy `.env.example`, set secrets |
| `Database schema is missing` | Migrations not run | `npm run migrate` |
| `ECONNREFUSED 5432` | PostgreSQL stopped | `brew services start postgresql@16` |
| `ECONNREFUSED 6379` | Redis stopped | `brew services start redis`; health shows degraded until fixed |
| Login returns `429` | Rate limit hit | Wait for the window or clear `rate:*` keys |
| Rider gets `409 ACTIVE_RIDE_EXISTS` | Existing active ride | Cancel it or `npm run reset:demo && npm run seed` |
| No offers appear | Driver offline, stale location, or already on a ride | Go online, push location, complete/cancel the active ride |
| Payment `409 PAYMENT_ALREADY_SUCCESS` | Ride already paid | Use a fresh completed ride |
| Port 8000/5174 busy | Previous process | `lsof -tiTCP:8000 -sTCP:LISTEN \| xargs kill` |
| Map tiles blank | No external network | Expected fallback; ride flow still works |

---

## 10. Deployment checklist

- [ ] Unique secrets in the environment, not in Git.
- [ ] `NODE_ENV=production`, `DEMO_MODE=false`.
- [ ] TLS terminated at the proxy.
- [ ] CORS limited to the real frontend origin.
- [ ] Demo accounts removed.
- [ ] Migrations run as a release step.
- [ ] Health checks wired to the orchestrator.
- [ ] Logs shipped to a central store.
- [ ] Database backups scheduled and restore-tested.
- [ ] Redis persistence/HA decision documented.
- [ ] Payment provider replaced before any real transaction.
