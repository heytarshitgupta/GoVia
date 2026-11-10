-- Rides store the authoritative quote, lifecycle timestamps and the booking
-- idempotency key. Coordinates and money use exact NUMERIC types.
CREATE TABLE rides (
  ride_id                   BIGSERIAL PRIMARY KEY,
  rider_id                  BIGINT NOT NULL REFERENCES users(user_id),
  driver_id                 BIGINT REFERENCES driver_profiles(driver_id),
  pickup_name               VARCHAR(160) NOT NULL,
  pickup_lat                NUMERIC(9, 6) NOT NULL,
  pickup_lng                NUMERIC(9, 6) NOT NULL,
  destination_name          VARCHAR(160) NOT NULL,
  destination_lat           NUMERIC(9, 6) NOT NULL,
  destination_lng           NUMERIC(9, 6) NOT NULL,
  estimated_distance_km     NUMERIC(8, 2) NOT NULL CHECK (estimated_distance_km >= 0),
  estimated_duration_minutes NUMERIC(8, 2) NOT NULL CHECK (estimated_duration_minutes >= 0),
  estimated_fare            NUMERIC(10, 2) NOT NULL CHECK (estimated_fare >= 0),
  status                    VARCHAR(12) NOT NULL DEFAULT 'REQUESTED'
                            CHECK (status IN ('REQUESTED', 'ASSIGNED', 'ARRIVED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  request_key               VARCHAR(100) NOT NULL,
  request_fingerprint       VARCHAR(64) NOT NULL,
  cancellation_reason       TEXT,
  cancelled_by              BIGINT REFERENCES users(user_id),
  created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at                TIMESTAMPTZ,
  completed_at              TIMESTAMPTZ,
  cancelled_at              TIMESTAMPTZ,
  CONSTRAINT chk_ride_pickup_lat CHECK (pickup_lat BETWEEN -90 AND 90),
  CONSTRAINT chk_ride_pickup_lng CHECK (pickup_lng BETWEEN -180 AND 180),
  CONSTRAINT chk_ride_destination_lat CHECK (destination_lat BETWEEN -90 AND 90),
  CONSTRAINT chk_ride_destination_lng CHECK (destination_lng BETWEEN -180 AND 180),
  CONSTRAINT chk_ride_distinct_endpoints CHECK (pickup_lat <> destination_lat OR pickup_lng <> destination_lng),
  CONSTRAINT chk_ride_completed_at CHECK (
    (status = 'COMPLETED' AND completed_at IS NOT NULL)
    OR (status <> 'COMPLETED')
  ),
  CONSTRAINT chk_ride_cancelled_at CHECK (
    (status = 'CANCELLED' AND cancelled_at IS NOT NULL)
    OR (status <> 'CANCELLED')
  )
);

CREATE UNIQUE INDEX uq_rider_request_key ON rides (rider_id, request_key);

-- One rider may have at most one outstanding ride.
CREATE UNIQUE INDEX uq_rider_active_ride ON rides (rider_id)
  WHERE status IN ('REQUESTED', 'ASSIGNED', 'ARRIVED', 'IN_PROGRESS');

-- One driver may be assigned to at most one active ride.
CREATE UNIQUE INDEX uq_driver_active_ride ON rides (driver_id)
  WHERE driver_id IS NOT NULL AND status IN ('ASSIGNED', 'ARRIVED', 'IN_PROGRESS');

CREATE INDEX idx_rides_rider_history ON rides (rider_id, created_at DESC);
CREATE INDEX idx_rides_driver_history ON rides (driver_id, created_at DESC);
CREATE INDEX idx_rides_status_created ON rides (status, created_at DESC);
