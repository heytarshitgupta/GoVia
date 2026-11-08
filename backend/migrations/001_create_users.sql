-- Users: all three application roles share one identity table.
CREATE TABLE users (
  user_id       BIGSERIAL PRIMARY KEY,
  name          VARCHAR(120) NOT NULL CHECK (char_length(trim(name)) >= 2),
  email         VARCHAR(254) NOT NULL,
  password_hash TEXT NOT NULL,
  role          VARCHAR(10) NOT NULL CHECK (role IN ('RIDER', 'DRIVER', 'ADMIN')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Emails are normalised to lower case by the application. The unique index
-- guarantees one account per address even under concurrent registration.
CREATE UNIQUE INDEX uq_users_email ON users (lower(email));
CREATE INDEX idx_users_role ON users (role);
