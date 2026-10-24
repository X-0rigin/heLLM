-- ═══════════════════════════════════════════════════════════════════════════
-- 025: audit_logs (docs/SCHEMA-MAPPING.md §1.4, §5 row 025)
--
-- Append-only record of state-changing calls, written by services/audit.js.
-- org_id is NOT NULL: every audited event belongs to a tenant; events that
-- happen before a tenant is known go to the application log, not here.
-- resource_id is TEXT because resources mix integer and uuid keys.
-- details carries metadata only — never conversation content and never the
-- raw device_id (devices.id is recorded instead).
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS audit_logs (
  id            SERIAL PRIMARY KEY,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  org_id        INTEGER NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  user_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  event_type    TEXT NOT NULL,
  resource_type TEXT,
  resource_id   TEXT,
  details       JSONB,
  ip_address    INET,
  user_agent    TEXT
);

CREATE INDEX IF NOT EXISTS idx_audit_org_created   ON audit_logs (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_event_created ON audit_logs (event_type, created_at DESC);
