-- Append-only ride audit trail. Every committed lifecycle transition writes a
-- row here so state changes are explainable during the viva.
CREATE TABLE ride_events (
  event_id   BIGSERIAL PRIMARY KEY,
  ride_id    BIGINT NOT NULL REFERENCES rides(ride_id) ON DELETE CASCADE,
  status     VARCHAR(12) NOT NULL,
  actor_id   BIGINT REFERENCES users(user_id),
  note       TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_ride_events_ride ON ride_events (ride_id, created_at);
