-- ═══════════════════════════════════════════════════════════════════════════
-- 030: org_enrolment_keys — managed-Chrome enrolment secrets
--
-- Generated with crypto.randomBytes(32), shown once, stored only as SHA-256.
-- An org may hold several active keys so rotation is non-disruptive. key_hash is
-- globally unique because the key is resolved before the tenant is known (third
-- documented exception to rule 12, see docs/SCHEMA-MAPPING.md §3.5).
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS org_enrolment_keys (
  id         SERIAL PRIMARY KEY,
  org_id     INTEGER NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  key_hash   TEXT NOT NULL,
  label      TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  CONSTRAINT org_enrolment_keys_hash_unique UNIQUE (key_hash)
);

CREATE INDEX IF NOT EXISTS idx_enrolment_keys_org ON org_enrolment_keys (org_id, created_at DESC);
