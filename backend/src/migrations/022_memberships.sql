-- ═══════════════════════════════════════════════════════════════════════════
-- 022: memberships — the one place a role is stored (docs/SCHEMA-MAPPING.md §3.4)
--
-- One row per (user, org). users.role keeps being written (mirrored) by the
-- routes until migration 028 drops it; until then the middleware falls back
-- to users.role when a membership row is missing.
--
-- Idempotent: CREATE … IF NOT EXISTS, backfill with ON CONFLICT DO NOTHING,
-- owner promotion guarded by NOT EXISTS. Runs in the runner's transaction.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS memberships (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id)         ON DELETE CASCADE,
  org_id     INTEGER NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  role       VARCHAR(20) NOT NULL DEFAULT 'employee'
             CONSTRAINT memberships_role_check CHECK (role IN ('owner', 'admin', 'manager', 'employee')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT memberships_user_org_unique UNIQUE (user_id, org_id)
);

CREATE INDEX IF NOT EXISTS idx_memberships_user_id ON memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_memberships_org_id  ON memberships(org_id);

-- ── Backfill: one row per existing user from (users.org_id, users.role) ────
-- * the admin whose email equals organisations.admin_email becomes owner,
--   but only while still role = 'admin' (a demoted signup account is not
--   re-promoted at boot);
-- * known roles copy verbatim; anything else degrades to 'employee' rather
--   than aborting the migration (users.role has never had a CHECK).
DO $$
DECLARE
  n_rows INTEGER;
BEGIN
  INSERT INTO memberships (user_id, org_id, role, created_at)
  SELECT u.id, u.org_id,
         CASE
           WHEN u.role = 'admin' AND u.email = o.admin_email THEN 'owner'
           WHEN u.role IN ('admin', 'manager', 'employee') THEN u.role
           ELSE 'employee'
         END,
         u.created_at
    FROM users u
    JOIN organisations o ON o.id = u.org_id
  ON CONFLICT (user_id, org_id) DO NOTHING;
  GET DIAGNOSTICS n_rows = ROW_COUNT;
  RAISE NOTICE '022: backfilled % membership row(s)', n_rows;

  -- Orgs still without an owner: promote the oldest ACTIVE admin. Ties on
  -- created_at are broken by id (011 inserted several users in one statement
  -- sharing one NOW()). An org with no active admin ends with no owner.
  UPDATE memberships m SET role = 'owner'
   WHERE m.id = (SELECT m2.id
                   FROM memberships m2
                   JOIN users u2 ON u2.id = m2.user_id
                  WHERE m2.org_id = m.org_id
                    AND m2.role = 'admin'
                    AND u2.status = 'active'
                  ORDER BY u2.created_at, u2.id
                  LIMIT 1)
     AND NOT EXISTS (SELECT 1 FROM memberships m3 WHERE m3.org_id = m.org_id AND m3.role = 'owner');
  GET DIAGNOSTICS n_rows = ROW_COUNT;
  RAISE NOTICE '022: promoted % oldest active admin(s) to owner', n_rows;
END $$;
