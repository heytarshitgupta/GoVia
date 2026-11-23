# GoVia — Database Design

PostgreSQL 16 is the authoritative store. Every fare, status, assignment, payment and audit
row lives here. Redis is only a cache and ephemeral location store.

---

## 1. Entity–relationship model

```mermaid
erDiagram
    USERS ||--o| DRIVER_PROFILES : "driver profile"
    USERS ||--o{ RIDES : "requests as rider"
    DRIVER_PROFILES ||--o{ RIDES : "is assigned"
    DRIVER_PROFILES ||--o| VEHICLES : "owns"
    RIDES ||--o{ RIDE_OFFERS : "is offered through"
    DRIVER_PROFILES ||--o{ RIDE_OFFERS : "receives"
    RIDES ||--o| PAYMENTS : "has one logical payment"
    PAYMENTS ||--o{ PAYMENT_EVENTS : "receives callbacks"
    RIDES ||--o{ RIDE_EVENTS : "audit trail"

    USERS {
        bigserial user_id PK
        varchar name
        varchar email
        text password_hash
        varchar role
        timestamptz created_at
        timestamptz updated_at
    }
    DRIVER_PROFILES {
        bigint driver_id PK,FK
        boolean is_online
        timestamptz created_at
        timestamptz updated_at
    }
    VEHICLES {
        bigserial vehicle_id PK
        bigint driver_id FK,UK
        varchar registration_no
        varchar model
        timestamptz created_at
    }
    RIDES {
        bigserial ride_id PK
        bigint rider_id FK
        bigint driver_id FK
        varchar pickup_name
        numeric pickup_lat
        numeric pickup_lng
        varchar destination_name
        numeric destination_lat
        numeric destination_lng
        numeric estimated_distance_km
        numeric estimated_duration_minutes
        numeric estimated_fare
        varchar status
        varchar request_key
        varchar request_fingerprint
        text cancellation_reason
        bigint cancelled_by FK
        timestamptz created_at
        timestamptz updated_at
        timestamptz started_at
        timestamptz completed_at
        timestamptz cancelled_at
    }
    RIDE_OFFERS {
        bigserial offer_id PK
        bigint ride_id FK
        bigint driver_id FK
        varchar status
        timestamptz expires_at
        timestamptz created_at
        timestamptz responded_at
    }
    PAYMENTS {
        bigserial payment_id PK
        bigint ride_id FK,UK
        numeric amount
        varchar status
        varchar method
        varchar provider_ref UK
        varchar idempotency_key
        integer attempt_count
        text failure_reason
        timestamptz created_at
        timestamptz updated_at
    }
    PAYMENT_EVENTS {
        bigserial event_id PK
        bigint payment_id FK
        varchar provider_ref
        varchar outcome
        varchar payload_hash
        timestamptz created_at
    }
    RIDE_EVENTS {
        bigint event_id PK
        bigint ride_id FK
        varchar status
        bigint actor_id FK
        text note
        timestamptz created_at
    }
```

---

## 2. Table reference

### 2.1 `users`

One identity table for all roles. Roles are constrained to `RIDER`, `DRIVER`, `ADMIN`.

```sql
CREATE UNIQUE INDEX uq_users_email ON users (lower(email));
CREATE INDEX idx_users_role ON users (role);
```

- Email uniqueness is **case-insensitive**, matching application normalisation.
- The application hashes passwords with bcrypt; the hash never leaves the backend.
- `role` is part of the JWT but is re-read from this table on every authenticated request.

### 2.2 `driver_profiles`

A 1:1 extension of a `DRIVER` user. Keeping it separate avoids nullable driver-only columns
on `users` and gives a dedicated row to lock during acceptance.

```sql
CREATE INDEX idx_driver_profiles_online ON driver_profiles (is_online) WHERE is_online = TRUE;
```

### 2.3 `vehicles`

One vehicle per driver in this prototype (documented simplification).

```sql
CREATE UNIQUE INDEX uq_vehicles_registration ON vehicles (upper(registration_no));
```

### 2.4 `rides`

The central table. Coordinates use `NUMERIC(9,6)` (~11 cm precision) and money uses
`NUMERIC(10,2)`.

Important constraints:

| Constraint | Purpose |
| --- | --- |
| `chk_ride_pickup_lat/lng`, `chk_ride_destination_lat/lng` | Valid coordinate ranges |
| `chk_ride_distinct_endpoints` | Pickup and destination differ |
| `chk_ride_completed_at` | A `COMPLETED` ride must have `completed_at` |
| `chk_ride_cancelled_at` | A `CANCELLED` ride must have `cancelled_at` |
| `uq_rider_request_key (rider_id, request_key)` | Booking idempotency |
| `uq_rider_active_ride` *(partial)* | One active ride per rider |
| `uq_driver_active_ride` *(partial)* | One active ride per driver |

Partial indexes are the database-level guarantee behind the concurrency story:

```sql
CREATE UNIQUE INDEX uq_rider_active_ride ON rides (rider_id)
  WHERE status IN ('REQUESTED', 'ASSIGNED', 'ARRIVED', 'IN_PROGRESS');

CREATE UNIQUE INDEX uq_driver_active_ride ON rides (driver_id)
  WHERE driver_id IS NOT NULL AND status IN ('ASSIGNED', 'ARRIVED', 'IN_PROGRESS');
```

History indexes support the rider, driver and admin list queries:

```sql
CREATE INDEX idx_rides_rider_history  ON rides (rider_id, created_at DESC);
CREATE INDEX idx_rides_driver_history ON rides (driver_id, created_at DESC);
CREATE INDEX idx_rides_status_created ON rides (status, created_at DESC);
```

### 2.5 `ride_offers`

Timed offers addressed to one driver for one ride.

```sql
CREATE UNIQUE INDEX uq_offer_ride_driver ON ride_offers (ride_id, driver_id);
CREATE INDEX idx_offers_driver_status ON ride_offers (driver_id, status);
CREATE INDEX idx_offers_pending_expiry ON ride_offers (status, expires_at) WHERE status = 'PENDING';
```

- `uq_offer_ride_driver` prevents duplicate offers to the same driver for the same ride.
- `idx_offers_pending_expiry` makes the worker's expiry sweep cheap.
- `expires_at` is the authoritative deadline; the worker updates stale rows to `EXPIRED`.

Offer statuses: `PENDING`, `ACCEPTED`, `REJECTED`, `EXPIRED`.

### 2.6 `payments` and `payment_events`

One logical payment row per ride, with attempts counted on the same row.

| Column | Notes |
| --- | --- |
| `amount` | Copied from the server-side ride estimate; never from the client |
| `status` | `PENDING`, `SUCCESS`, `FAILED` |
| `method` | `UPI`, `CARD`, `CASH` |
| `provider_ref` | Unique simulated provider reference, reused across retries |
| `attempt_count` | Incremented on every initiation attempt |

`payment_events` is the webhook inbox:

```sql
CONSTRAINT uq_payment_event_payload UNIQUE (payment_id, payload_hash)
```

The unique pair makes callback processing idempotent even if two callbacks arrive
simultaneously: one inserts, the other observes the existing event and returns
`duplicate: true`.

### 2.7 `ride_events`

Append-only audit trail. Every committed lifecycle change writes a row with the actor and a
human-readable note. This powers the ride timeline and answers "who changed what, when".

```sql
CREATE INDEX idx_ride_events_ride ON ride_events (ride_id, created_at);
```

---

## 3. Invariants

The schema and services jointly maintain:

1. An email maps to at most one account (case-insensitive).
2. A rider has at most one ride in `REQUESTED/ASSIGNED/ARRIVED/IN_PROGRESS`.
3. A driver has at most one ride in `ASSIGNED/ARRIVED/IN_PROGRESS`.
4. A booking key maps to one ride per rider and one payload fingerprint.
5. A ride has at most one logical payment row.
6. A payment callback payload is applied at most once.
7. `COMPLETED` implies `completed_at`; `CANCELLED` implies `cancelled_at`.
8. Every lifecycle transition produces a `ride_events` row.
9. `estimated_fare` is always the server-computed value.

---

## 4. Migrations

Migrations live in `backend/migrations` and run in filename order through
`src/config/migrate.js`.

- The runner creates `schema_migrations (filename, checksum, applied_at)`.
- Each file runs inside a transaction together with its registry insert.
- A checksum mismatch aborts startup, preventing silent schema drift.
- A PostgreSQL advisory lock serialises concurrent migration runs (useful when several
  containers start together).
- `npm run migrate` is idempotent.

Files:

| File | Contents |
| --- | --- |
| `001_create_users.sql` | Users, email/role indexes |
| `002_create_driver_profiles.sql` | Driver extension table |
| `003_create_vehicles.sql` | Vehicle table and registration uniqueness |
| `004_create_rides.sql` | Rides, lifecycle checks, idempotency and active-ride indexes |
| `005_create_ride_offers.sql` | Timed offers |
| `006_create_payments.sql` | Payments and webhook event inbox |
| `007_create_ride_events.sql` | Audit trail |

---

## 5. Transactions and isolation

`withTransaction(fn)` in `src/config/db.js`:

1. Acquires a pooled client.
2. `BEGIN`.
3. Runs the callback with that client.
4. `COMMIT` on success, `ROLLBACK` on error.
5. Retries only transient serialization/deadlock failures (`40001`, `40P01`), never
   business errors.
6. Always releases the client.

Default isolation is PostgreSQL `READ COMMITTED`, which is sufficient because every critical
read uses explicit row locks (`FOR UPDATE`) or a unique index.

Standard lock order across the codebase:

```
ride → driver_profiles → users → ride_offers
```

Consistent ordering prevents deadlocks between acceptance, cancellation and status updates.

---

## 6. Seed and reset

```bash
cd backend
npm run seed        # idempotent demo users, vehicles, history, payments
npm run reset:demo  # removes demonstration data
```

The seed:

- creates the same accounts only once (matched by lower-case email);
- creates three drivers with vehicles, all initially **offline**;
- inserts completed and cancelled historical rides with realistic timestamps;
- inserts matching successful payments and audit events;
- never inserts plaintext passwords — only bcrypt hashes of the local demo password.

Seeded data is labelled as demonstration data in both the script output and reports.

---

## 7. Representative queries

Eligible drivers for a ride (used by matching):

```sql
SELECT dp.driver_id, u.name, v.registration_no, v.model
  FROM driver_profiles dp
  JOIN users u ON u.user_id = dp.driver_id
  LEFT JOIN vehicles v ON v.driver_id = dp.driver_id
 WHERE dp.is_online = TRUE
   AND NOT EXISTS (
     SELECT 1 FROM rides r
      WHERE r.driver_id = dp.driver_id
        AND r.status = ANY($2::text[])
   )
   AND NOT EXISTS (
     SELECT 1 FROM ride_offers o
      WHERE o.ride_id = $1 AND o.driver_id = dp.driver_id
   );
```

Driver earnings use conditional aggregates:

```sql
SELECT count(*) FILTER (WHERE r.status = 'COMPLETED')::int AS completed_rides,
       COALESCE(sum(p.amount) FILTER (WHERE p.status = 'SUCCESS'), 0) AS total_earnings
  FROM rides r
  LEFT JOIN payments p ON p.ride_id = r.ride_id
 WHERE r.driver_id = $1;
```

Admin dashboard aggregates are computed from the same tables and cached for 20 seconds.
