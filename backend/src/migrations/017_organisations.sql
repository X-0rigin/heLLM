-- Organisations table for multi-tenant support + trial tracking
CREATE TABLE IF NOT EXISTS organisations (
  id                    SERIAL PRIMARY KEY,
  name                  VARCHAR(255) NOT NULL,
  admin_email           VARCHAR(255),
  trial_ends_at         TIMESTAMP,
  subscription_status   VARCHAR(20) DEFAULT 'trial',
  plan                  VARCHAR(20) DEFAULT 'trial',
  signup_source         VARCHAR(50),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- subscription_status: trial | active | expired | canceled
-- plan:                trial | team | business | enterprise
-- signup_source:       website | extension | invited

-- Link users to organisations
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS org_id INTEGER REFERENCES organisations(id) ON DELETE SET NULL;
