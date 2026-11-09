-- Initial model: one driver owns exactly one vehicle.
CREATE TABLE vehicles (
  vehicle_id      BIGSERIAL PRIMARY KEY,
  driver_id       BIGINT NOT NULL UNIQUE REFERENCES driver_profiles(driver_id) ON DELETE CASCADE,
  registration_no VARCHAR(20) NOT NULL,
  model           VARCHAR(80) NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_vehicle_registration CHECK (char_length(trim(registration_no)) >= 4)
);

CREATE UNIQUE INDEX uq_vehicles_registration ON vehicles (upper(registration_no));
