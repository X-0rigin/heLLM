-- Single-use codes that move a fresh signup from the marketing site into the
-- console. The site redirects with the code; the console exchanges it for a
-- session. Replaces putting a session token in the URL. Only a hash is stored.
CREATE TABLE IF NOT EXISTS auth_handoffs (
  code_hash  TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_auth_handoffs_expires ON auth_handoffs (expires_at);
