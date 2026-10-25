-- ═══════════════════════════════════════════════════════════════════════════
-- 029: Carry access — admin-controlled enablement of the transfer feature
--
-- carry_access: one row per organisation. `scope` says who inside an enabled
-- org may carry: everyone, members of the listed groups, or the listed users.
-- carry_access_targets: the listed groups/users. target_id has no FK because
-- it points at either groups or users; a deleted target simply stops matching.
--
-- Seed: personal workspaces (kind = 'personal') are enabled for everyone,
-- team organisations start disabled. New orgs get their row from seedOrg().
-- Idempotent; runs in the runner's transaction.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS carry_access (
  org_id     INTEGER PRIMARY KEY REFERENCES organisations(id) ON DELETE CASCADE,
  enabled    BOOLEAN NOT NULL DEFAULT false,
  scope      TEXT NOT NULL DEFAULT 'all'
             CONSTRAINT carry_access_scope_check CHECK (scope IN ('all', 'groups', 'users')),
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS carry_access_targets (
  id          SERIAL PRIMARY KEY,
  org_id      INTEGER NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL
              CONSTRAINT carry_access_targets_type_check CHECK (target_type IN ('group', 'user')),
  target_id   INTEGER NOT NULL,
  CONSTRAINT carry_access_targets_unique UNIQUE (org_id, target_type, target_id)
);

CREATE INDEX IF NOT EXISTS idx_carry_access_targets_org ON carry_access_targets (org_id);

DO $$
DECLARE
  n INTEGER;
BEGIN
  INSERT INTO carry_access (org_id, enabled, scope)
  SELECT id, (kind = 'personal'), 'all'
    FROM organisations
  ON CONFLICT (org_id) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RAISE NOTICE '029: seeded carry_access for % organisation(s) (personal = enabled, team = disabled)', n;
END $$;
