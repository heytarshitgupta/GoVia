-- Simulated payments. One logical payment per ride; attempts are counted on
-- the same row so the model stays simple and auditable.
CREATE TABLE payments (
  payment_id      BIGSERIAL PRIMARY KEY,
  ride_id         BIGINT NOT NULL UNIQUE REFERENCES rides(ride_id) ON DELETE CASCADE,
  amount          NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
  status          VARCHAR(10) NOT NULL DEFAULT 'PENDING'
                  CHECK (status IN ('PENDING', 'SUCCESS', 'FAILED')),
  method          VARCHAR(10) NOT NULL CHECK (method IN ('UPI', 'CARD', 'CASH')),
  provider_ref    VARCHAR(120) UNIQUE,
  idempotency_key VARCHAR(120),
  attempt_count   INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  failure_reason  TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_payments_status_updated ON payments (status, updated_at DESC);

-- Webhook events are recorded so repeated provider callbacks are idempotent.
CREATE TABLE payment_events (
  event_id     BIGSERIAL PRIMARY KEY,
  payment_id   BIGINT NOT NULL REFERENCES payments(payment_id) ON DELETE CASCADE,
  provider_ref VARCHAR(120),
  outcome      VARCHAR(10) NOT NULL CHECK (outcome IN ('SUCCESS', 'FAILED')),
  payload_hash VARCHAR(64) NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_payment_event_payload UNIQUE (payment_id, payload_hash)
);
