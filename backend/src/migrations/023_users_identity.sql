-- ═══════════════════════════════════════════════════════════════════════════
-- 023: users identity columns (docs/SCHEMA-MAPPING.md §3.3, §5 row 023)
--
-- * auth_kind: 'password' (org user) | 'device' (anonymous extension install).
-- * password becomes nullable; a CHECK keeps it mandatory for password users.
-- * users.role default 'admin' → 'employee' (a writer that stops setting the
--   column must not mint admins).
-- * users.org_id FK: ON DELETE SET NULL on a NOT NULL column can never fire;
--   replaced with ON DELETE RESTRICT. The constraint is found by shape rather
--   than by its auto-generated name.
--
-- Idempotent; every ADD CONSTRAINT is guarded (42710 is not swallowed by run.js).
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS auth_kind VARCHAR(20) NOT NULL DEFAULT 'password';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_auth_kind_check') THEN
    ALTER TABLE users
      ADD CONSTRAINT users_auth_kind_check CHECK (auth_kind IN ('password', 'device'));
  END IF;
END $$;

ALTER TABLE users ALTER COLUMN password DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_password_required_check') THEN
    ALTER TABLE users
      ADD CONSTRAINT users_password_required_check
      CHECK (auth_kind = 'device' OR password IS NOT NULL);
  END IF;
END $$;

ALTER TABLE users ALTER COLUMN role SET DEFAULT 'employee';

-- ── users.org_id → organisations: SET NULL → RESTRICT ──────────────────────
DO $$
DECLARE
  fk_name TEXT;
BEGIN
  SELECT c.conname INTO fk_name
    FROM pg_constraint c
   WHERE c.conrelid  = 'users'::regclass
     AND c.confrelid = 'organisations'::regclass
     AND c.contype   = 'f'
     AND c.conkey    = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = 'users'::regclass AND attname = 'org_id')]
     AND c.confdeltype <> 'r'
   LIMIT 1;

  IF fk_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE users DROP CONSTRAINT %I', fk_name);
    RAISE NOTICE '023: dropped users.org_id FK % (was ON DELETE SET NULL)', fk_name;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_org_id_fkey') THEN
    ALTER TABLE users
      ADD CONSTRAINT users_org_id_fkey
      FOREIGN KEY (org_id) REFERENCES organisations(id) ON DELETE RESTRICT;
    RAISE NOTICE '023: added users_org_id_fkey ON DELETE RESTRICT';
  END IF;
END $$;
