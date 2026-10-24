-- ═══════════════════════════════════════════════════════════════════════════
-- Multi-tenancy Phase 6: lock down org_id with NOT NULL
-- After this migration the DB enforces tenant ownership at the schema level —
-- a future bug that forgets to set org_id will hit a constraint violation
-- instead of silently leaking data across orgs.
--
-- Migration 018 already backfilled existing rows. This file re-runs that
-- backfill defensively (covers anything created between phases) before
-- flipping each org_id column to NOT NULL.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── Step 1: defensive backfill of any straggler NULLs ───────────────────────
DO $$
DECLARE
  legacy_org_id      INTEGER;
  legacy_admin_id    INTEGER;
  legacy_admin_email TEXT;
  org_name_val       TEXT;
BEGIN
  SELECT id, email INTO legacy_admin_id, legacy_admin_email
  FROM users
  WHERE role = 'admin' AND org_id IS NOT NULL
  ORDER BY id ASC
  LIMIT 1;

  -- If no admin with an org exists yet, fall back to the very first admin
  IF legacy_admin_id IS NULL THEN
    SELECT id, email INTO legacy_admin_id, legacy_admin_email
    FROM users
    WHERE role = 'admin'
    ORDER BY id ASC
    LIMIT 1;
  END IF;

  -- Fresh database (no admin has ever existed): the only org-less rows are the
  -- fixtures earlier migrations seeded — 001's rules/llms/150 fake violations,
  -- 006's 'Acme Corp' settings row, 011's three employees with the public
  -- bcrypt('changeme') hash and three groups. Adopting them into a default
  -- organisation would turn every new install into a phantom tenant with
  -- known-password logins, and leaving them makes the SET NOT NULL below fail,
  -- so the chain could never complete on a new install. Delete them instead;
  -- /api/setup then creates the first real organisation with its own seed.
  -- Inert in production: this file is already recorded in _migrations.
  IF legacy_admin_id IS NULL THEN
    DELETE FROM messages      WHERE org_id IS NULL;
    DELETE FROM conversations WHERE org_id IS NULL;
    DELETE FROM user_groups   WHERE user_id IN (SELECT id FROM users WHERE org_id IS NULL);
    DELETE FROM violations    WHERE org_id IS NULL;
    DELETE FROM rules         WHERE org_id IS NULL;
    DELETE FROM llms          WHERE org_id IS NULL;
    DELETE FROM settings      WHERE org_id IS NULL;
    DELETE FROM groups        WHERE org_id IS NULL;
    DELETE FROM users         WHERE org_id IS NULL;
    RAISE NOTICE 'No admin user found — fresh database; removed org-less fixture rows instead of backfilling';
    RETURN;
  END IF;

  SELECT org_id INTO legacy_org_id FROM users WHERE id = legacy_admin_id;

  IF legacy_org_id IS NULL THEN
    SELECT COALESCE(org_name, 'Default Organisation')
      INTO org_name_val
      FROM settings
     ORDER BY id ASC
     LIMIT 1;

    IF org_name_val IS NULL THEN
      org_name_val := 'Default Organisation';
    END IF;

    INSERT INTO organisations (name, admin_email, subscription_status, plan, signup_source)
    VALUES (org_name_val, legacy_admin_email, 'active', 'enterprise', 'invited')
    RETURNING id INTO legacy_org_id;

    UPDATE users SET org_id = legacy_org_id WHERE id = legacy_admin_id;
  END IF;

  -- Catch anything still NULL (created between phases or by routes that
  -- pre-dated phase 4). Routes are scoped now, but be defensive.
  UPDATE users         SET org_id = legacy_org_id WHERE org_id IS NULL;
  UPDATE rules         SET org_id = legacy_org_id WHERE org_id IS NULL;
  UPDATE llms          SET org_id = legacy_org_id WHERE org_id IS NULL;
  UPDATE violations    SET org_id = legacy_org_id WHERE org_id IS NULL;
  UPDATE groups        SET org_id = legacy_org_id WHERE org_id IS NULL;
  UPDATE settings      SET org_id = legacy_org_id WHERE org_id IS NULL;
  UPDATE conversations SET org_id = legacy_org_id WHERE org_id IS NULL;
  UPDATE messages      SET org_id = legacy_org_id WHERE org_id IS NULL;

  RAISE NOTICE 'Defensive backfill complete; legacy org id = %', legacy_org_id;
END $$;

-- ── Step 2: enforce NOT NULL on every org_id column ─────────────────────────
-- Postgres re-checks existing rows at this point. If any row is still NULL,
-- the migration aborts with a clear error and nothing is locked down.
ALTER TABLE users         ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE rules         ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE llms          ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE violations    ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE groups        ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE settings      ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE conversations ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE messages      ALTER COLUMN org_id SET NOT NULL;
