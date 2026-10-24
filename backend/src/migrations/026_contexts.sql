-- ═══════════════════════════════════════════════════════════════════════════
-- 026: contexts (docs/SCHEMA-MAPPING.md §1.2, §5 row 026)
--
-- A captured AI conversation. raw_content holds the full transcript, so this
-- is the most sensitive table in the product. UUID ids: they are handed to the
-- extension and must not be enumerable. user_id survives its author (SET NULL);
-- the org owns the row.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS contexts (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  org_id            INTEGER NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  user_id           INTEGER REFERENCES users(id) ON DELETE SET NULL,
  source_platform   TEXT NOT NULL
                    CONSTRAINT contexts_source_platform_check CHECK (source_platform IN ('claude', 'chatgpt', 'gemini')),
  raw_content       JSONB NOT NULL,
  processed_content JSONB
);

CREATE INDEX IF NOT EXISTS idx_contexts_org_created  ON contexts (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_contexts_user_created ON contexts (user_id, created_at DESC);
