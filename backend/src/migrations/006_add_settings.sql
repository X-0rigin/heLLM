-- Settings table — single-row, enforced by CHECK (id = 1)
CREATE TABLE IF NOT EXISTS settings (
  id                      INTEGER PRIMARY KEY DEFAULT 1,
  org_name                VARCHAR(255) NOT NULL DEFAULT 'My Organisation',
  notification_email      VARCHAR(255) NOT NULL DEFAULT '',
  policy_sync_interval    INTEGER      NOT NULL DEFAULT 60,
  notify_hard_block       BOOLEAN      NOT NULL DEFAULT true,
  notify_hard_block_email VARCHAR(255) NOT NULL DEFAULT '',
  notify_warn             BOOLEAN      NOT NULL DEFAULT false,
  notify_warn_email       VARCHAR(255) NOT NULL DEFAULT '',
  notify_log              BOOLEAN      NOT NULL DEFAULT false,
  notify_log_email        VARCHAR(255) NOT NULL DEFAULT '',
  updated_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT settings_single_row CHECK (id = 1)
);

-- Seed default settings (no-op if row already exists)
INSERT INTO settings (
  id, org_name, notification_email, policy_sync_interval,
  notify_hard_block, notify_hard_block_email,
  notify_warn,       notify_warn_email,
  notify_log,        notify_log_email
) VALUES (
  1, 'Acme Corp', 'security@acme.com', 60,
  true,  'security@acme.com',
  false, 'security@acme.com',
  false, 'security@acme.com'
) ON CONFLICT (id) DO NOTHING;
