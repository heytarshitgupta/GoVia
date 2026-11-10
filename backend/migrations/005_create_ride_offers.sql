-- Timed offers addressed to one driver for one ride. The offer timeout is
-- enforced here with expires_at; the matching worker expires stale offers.
CREATE TABLE ride_offers (
  offer_id     BIGSERIAL PRIMARY KEY,
  ride_id      BIGINT NOT NULL REFERENCES rides(ride_id) ON DELETE CASCADE,
  driver_id    BIGINT NOT NULL REFERENCES driver_profiles(driver_id) ON DELETE CASCADE,
  status       VARCHAR(10) NOT NULL DEFAULT 'PENDING'
               CHECK (status IN ('PENDING', 'ACCEPTED', 'REJECTED', 'EXPIRED')),
  expires_at   TIMESTAMPTZ NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  responded_at TIMESTAMPTZ
);

-- A driver is offered a given ride at most once in this prototype.
CREATE UNIQUE INDEX uq_offer_ride_driver ON ride_offers (ride_id, driver_id);
CREATE INDEX idx_offers_driver_status ON ride_offers (driver_id, status);
CREATE INDEX idx_offers_pending_expiry ON ride_offers (status, expires_at) WHERE status = 'PENDING';
