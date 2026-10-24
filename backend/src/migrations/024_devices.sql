-- ═══════════════════════════════════════════════════════════════════════════
-- 024: devices (docs/SCHEMA-MAPPING.md §3.2, §5 row 024)
--
-- One row per extension install. `device_id` is client-generated and the lookup
-- key: it is resolved before any tenant is known, which makes it the second
-- documented global-unique exception to rule 12. Treat it as a bearer secret
-- (never logged, never written to audit_logs).
--
-- `user_id` is the identity the device currently acts as (anonymous device
-- user) or is attributed to after a claim (password user). It is never an
-- identity source for password users: register issues tokens only when the
-- user is auth_kind = 'device'.
--
-- There is deliberately no devices.org_id: "devices of org X" is a join
-- through users.org_id, so claim and org switch cannot leave it stale.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS devices (
  id                SERIAL PRIMARY KEY,
  device_id         UUID NOT NULL,
  user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  user_agent        TEXT,
  extension_version TEXT,
  revoked_at        TIMESTAMPTZ,
  CONSTRAINT devices_device_id_unique UNIQUE (device_id)
);

CREATE INDEX IF NOT EXISTS idx_devices_user_id ON devices(user_id);
