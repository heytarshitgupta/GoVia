-- A driver profile is a 1:1 extension of a DRIVER user.
CREATE TABLE driver_profiles (
  driver_id  BIGINT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  is_online  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_driver_profiles_online ON driver_profiles (is_online) WHERE is_online = TRUE;
