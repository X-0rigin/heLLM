-- ═══════════════════════════════════════════════════════════════════════════
-- 027: transfers (docs/SCHEMA-MAPPING.md §1.3, §5 row 027)
--
-- A record that a context was pasted into a target platform. Write-only
-- from the API today. user_id survives its author; the org owns the row.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS transfers (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  org_id          INTEGER NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
  context_id      UUID NOT NULL REFERENCES contexts(id) ON DELETE CASCADE,
  source_platform TEXT NOT NULL,
  target_platform TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending'
                  CONSTRAINT transfers_status_check CHECK (status IN ('pending', 'success', 'failed', 'blocked')),
  error_message   TEXT
);

CREATE INDEX IF NOT EXISTS idx_transfers_org_created ON transfers (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transfers_context     ON transfers (context_id);
