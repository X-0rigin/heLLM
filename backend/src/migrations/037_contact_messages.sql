-- Messages sent through the hellm.io contact form. Stored so they can be read
-- and followed up in the console (platform owners only), and so a message is
-- never lost if the notification email fails. Not tenant data: these are
-- messages to heLLM itself, so there is no org_id.
CREATE TABLE IF NOT EXISTS contact_messages (
  id          SERIAL PRIMARY KEY,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  name        TEXT NOT NULL,
  email       TEXT NOT NULL,
  company     TEXT,
  topic       TEXT NOT NULL,
  message     TEXT NOT NULL,
  handled_at  TIMESTAMPTZ,
  handled_by  INTEGER REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_contact_messages_created ON contact_messages (created_at DESC);
