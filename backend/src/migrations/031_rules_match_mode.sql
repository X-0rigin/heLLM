-- ═══════════════════════════════════════════════════════════════════════════
-- 031: rules.match_mode — how a plain-text keyword matches
--
--   exact     whole word or phrase only: "hell" matches "hell" but not "hello"
--   contains  anywhere, including inside other words
--
-- Regex patterns (regex rules, and PII patterns) ignore it. The default is
-- 'exact', so existing keyword rules stop matching inside longer words when the
-- extension that understands this column is installed. Older extensions ignore
-- the field and keep matching anywhere.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE rules ADD COLUMN IF NOT EXISTS match_mode TEXT NOT NULL DEFAULT 'exact';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rules_match_mode_check') THEN
    ALTER TABLE rules ADD CONSTRAINT rules_match_mode_check CHECK (match_mode IN ('exact', 'contains'));
  END IF;
END $$;
