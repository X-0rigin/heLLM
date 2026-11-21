-- ═══════════════════════════════════════════════════════════════════════════
-- 032: rules.enabled — pause a rule without deleting it
--
-- A paused rule stays listed in the console but is left out of /api/policy, so
-- the extension stops enforcing it within a minute. Existing rules stay active.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE rules ADD COLUMN IF NOT EXISTS enabled BOOLEAN NOT NULL DEFAULT true;
