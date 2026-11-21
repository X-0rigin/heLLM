-- Settings that do nothing are removed, and violation alerts become real.
--
-- Removed (nothing read them): settings.api_key (no code ever checked it),
-- settings.policy_sync_interval (the extension always syncs every 60 s), and
-- settings.org_name (the console and extension show organisations.name).
ALTER TABLE settings DROP COLUMN IF EXISTS api_key;
ALTER TABLE settings DROP COLUMN IF EXISTS policy_sync_interval;
ALTER TABLE settings DROP COLUMN IF EXISTS org_name;

-- Redact gets its own switch like Block, Warn and Log. New workspaces start
-- with every alert off; nothing is sent until an address is configured.
ALTER TABLE settings ADD COLUMN IF NOT EXISTS notify_redact BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS notify_redact_email VARCHAR(255) NOT NULL DEFAULT '';
ALTER TABLE settings ALTER COLUMN notify_hard_block SET DEFAULT false;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL;

-- What happened to each violation's alert: 'sent' | 'throttled' | 'failed' |
-- 'no_recipient' | 'off'. NULL for violations recorded before alerts existed.
ALTER TABLE violations ADD COLUMN IF NOT EXISTS notify_outcome TEXT;
ALTER TABLE violations ADD COLUMN IF NOT EXISTS notified_to TEXT[];
ALTER TABLE violations ADD COLUMN IF NOT EXISTS notified_at TIMESTAMPTZ;

-- At most one alert per recipient and action every 10 minutes; the next alert
-- reports how many were held back.
CREATE TABLE IF NOT EXISTS alert_throttle (
  org_id       INTEGER NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  recipient    TEXT NOT NULL,
  action       TEXT NOT NULL,
  last_sent_at TIMESTAMPTZ NOT NULL,
  held_back    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, recipient, action)
);
