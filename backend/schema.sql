-- Run this file against the PostgreSQL database configured in DATABASE_URL.
CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(254) NOT NULL UNIQUE,
  password_hash TEXT,
  google_sub TEXT UNIQUE,
  role VARCHAR(16) NOT NULL DEFAULT 'seeker' CHECK (role IN ('donor','seeker','admin')),
  blood_group VARCHAR(3),
  phone VARCHAR(10),
  age SMALLINT CHECK (age IS NULL OR (age BETWEEN 18 AND 65)),
  state VARCHAR(80),
  district VARCHAR(80),
  availability VARCHAR(16) NOT NULL DEFAULT 'unavailable' CHECK (availability IN ('available','unavailable')),
  contact_consent BOOLEAN NOT NULL DEFAULT FALSE,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS users_donor_search_idx ON users (role,blood_group,availability) WHERE is_active=TRUE;
CREATE TABLE IF NOT EXISTS blood_requests (
  id BIGSERIAL PRIMARY KEY,
  requester_id BIGINT NOT NULL REFERENCES users(id),
  donor_id BIGINT NOT NULL REFERENCES users(id),
  blood_group VARCHAR(3) NOT NULL,
  state VARCHAR(80) NOT NULL,
  district VARCHAR(80) NOT NULL,
  message VARCHAR(1000) NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','in_progress','completed','rejected','cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS blood_requests_requester_idx ON blood_requests(requester_id,created_at DESC);
CREATE INDEX IF NOT EXISTS blood_requests_donor_idx ON blood_requests(donor_id,created_at DESC);

CREATE TABLE IF NOT EXISTS password_resets (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS password_resets_user_idx ON password_resets(user_id, expires_at);
