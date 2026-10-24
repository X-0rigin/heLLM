-- ═══════════════════════════════════════════════════════════════════════════
-- Multi-tenancy Phase 1: schema only
-- Adds org_id to every tenant-scoped table, backfills existing data to the
-- legacy admin's org, fixes unique constraints. Routes are NOT yet updated —
-- behaviour is unchanged after this migration.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── Step 1: add org_id columns (nullable for now) ──────────────────────────
ALTER TABLE rules         ADD COLUMN IF NOT EXISTS org_id INTEGER REFERENCES organisations(id) ON DELETE CASCADE;
ALTER TABLE llms          ADD COLUMN IF NOT EXISTS org_id INTEGER REFERENCES organisations(id) ON DELETE CASCADE;
ALTER TABLE violations    ADD COLUMN IF NOT EXISTS org_id INTEGER REFERENCES organisations(id) ON DELETE CASCADE;
ALTER TABLE groups        ADD COLUMN IF NOT EXISTS org_id INTEGER REFERENCES organisations(id) ON DELETE CASCADE;
ALTER TABLE settings      ADD COLUMN IF NOT EXISTS org_id INTEGER REFERENCES organisations(id) ON DELETE CASCADE;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS org_id INTEGER REFERENCES organisations(id) ON DELETE CASCADE;
ALTER TABLE messages      ADD COLUMN IF NOT EXISTS org_id INTEGER REFERENCES organisations(id) ON DELETE CASCADE;

-- ── Step 2: find / create the legacy org and backfill ──────────────────────
DO $$
DECLARE
  legacy_org_id      INTEGER;
  legacy_admin_id    INTEGER;
  legacy_admin_email TEXT;
  org_name_val       TEXT;
BEGIN
  -- Pick the oldest admin as the "legacy" admin who owns existing data
  SELECT id, email INTO legacy_admin_id, legacy_admin_email
  FROM users
  WHERE role = 'admin'
  ORDER BY id ASC
  LIMIT 1;

  IF legacy_admin_id IS NULL THEN
    RAISE NOTICE 'No admin user found — skipping backfill';
    RETURN;
  END IF;

  SELECT COALESCE(org_name, 'Default Organisation')
    INTO org_name_val
    FROM settings
   ORDER BY id ASC
   LIMIT 1;

  IF org_name_val IS NULL THEN
    org_name_val := 'Default Organisation';
  END IF;

  -- Reuse admin's existing org if any, otherwise create one
  SELECT org_id INTO legacy_org_id FROM users WHERE id = legacy_admin_id;

  IF legacy_org_id IS NULL THEN
    INSERT INTO organisations (name, admin_email, subscription_status, plan, signup_source)
    VALUES (org_name_val, legacy_admin_email, 'active', 'enterprise', 'invited')
    RETURNING id INTO legacy_org_id;

    -- Attach all org-less users to the legacy org
    UPDATE users SET org_id = legacy_org_id WHERE org_id IS NULL;
  END IF;

  -- Backfill data tables
  UPDATE rules         SET org_id = legacy_org_id WHERE org_id IS NULL;
  UPDATE llms          SET org_id = legacy_org_id WHERE org_id IS NULL;
  UPDATE violations    SET org_id = legacy_org_id WHERE org_id IS NULL;
  UPDATE groups        SET org_id = legacy_org_id WHERE org_id IS NULL;
  UPDATE settings      SET org_id = legacy_org_id WHERE org_id IS NULL;
  UPDATE conversations SET org_id = legacy_org_id WHERE org_id IS NULL;
  UPDATE messages      SET org_id = legacy_org_id WHERE org_id IS NULL;

  RAISE NOTICE 'Backfilled existing data to legacy org id %', legacy_org_id;
END $$;

-- ── Step 3: fix unique constraints to be per-org ───────────────────────────

-- llms: domain was globally unique, now unique per org
ALTER TABLE llms DROP CONSTRAINT IF EXISTS llms_domain_key;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'llms_org_domain_unique'
  ) THEN
    ALTER TABLE llms ADD CONSTRAINT llms_org_domain_unique UNIQUE (org_id, domain);
  END IF;
END $$;

-- settings: drop the single-row CHECK, give id a real sequence, enforce
-- one settings row per org via UNIQUE (org_id)
ALTER TABLE settings DROP CONSTRAINT IF EXISTS settings_single_row;

CREATE SEQUENCE IF NOT EXISTS settings_id_seq OWNED BY settings.id;
ALTER TABLE settings ALTER COLUMN id SET DEFAULT nextval('settings_id_seq');
SELECT setval(
  'settings_id_seq',
  GREATEST((SELECT COALESCE(MAX(id), 0) FROM settings), 1)
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'settings_org_unique'
  ) THEN
    ALTER TABLE settings ADD CONSTRAINT settings_org_unique UNIQUE (org_id);
  END IF;
END $$;

-- ── Step 4: indexes for org_id (read perf) ─────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_rules_org_id         ON rules(org_id);
CREATE INDEX IF NOT EXISTS idx_llms_org_id          ON llms(org_id);
CREATE INDEX IF NOT EXISTS idx_violations_org_id    ON violations(org_id);
CREATE INDEX IF NOT EXISTS idx_groups_org_id        ON groups(org_id);
CREATE INDEX IF NOT EXISTS idx_conversations_org_id ON conversations(org_id);
CREATE INDEX IF NOT EXISTS idx_messages_org_id      ON messages(org_id);
