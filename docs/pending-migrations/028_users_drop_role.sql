-- ═══════════════════════════════════════════════════════════════════════════
-- 028: drop users.role — memberships is the only place a role lives
-- (docs/SCHEMA-MAPPING.md §3.4, §5 row 028)
--
-- NOT YET SHIPPED. This file ships as its own PR after a week of memberships
-- in production, together with the code change that stops writing users.role
-- (routes/auth.js signup, routes/users.js invite/patch, routes/devices.js,
-- app.js setup, scripts/create-admin.js, and the users.role fallback in
-- middleware/auth.js). Until then every writer mirrors the role into users.role
-- and the middleware falls back to it when a membership row is missing.
--
-- Irreversible. Data guard first: if any user lacks a membership for their
-- active org, abort with a clear error. A RAISE here crash-loops the deploy
-- (run.js exits 1 on anything but 42P07/42701), so the identical SELECT must be
-- run against production and return zero rows BEFORE this file is pushed:
--
--   SELECT u.id, u.email, u.org_id
--     FROM users u
--     LEFT JOIN memberships m ON m.user_id = u.id AND m.org_id = u.org_id
--    WHERE m.user_id IS NULL;
-- ═══════════════════════════════════════════════════════════════════════════

-- Arming check: run.js executes every *.sql in the migrations directory, so this
-- file is parked in docs/pending-migrations/ until it ships. If it is moved early,
-- a migrate fails loudly rather than dropping the column. Remove this block in the
-- PR that ships 028. To run deliberately:  ALTER DATABASE <db> SET hellm.ship_028 = 'on';
DO $$
BEGIN
  IF COALESCE(current_setting('hellm.ship_028', true), '') <> 'on' THEN
    RAISE EXCEPTION '028 is not armed: it ships as its own PR after a week of memberships in production (see docs/SCHEMA-MAPPING.md §5)';
  END IF;
END $$;

-- Repair first: users created by the previous container during the deploy
-- overlap window (after 022's one-shot backfill) have no membership row. Same
-- statement as 022, so it is safe to repeat.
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

DO $$
DECLARE
  orphans INTEGER;
BEGIN
  SELECT COUNT(*) INTO orphans
    FROM users u
    LEFT JOIN memberships m ON m.user_id = u.id AND m.org_id = u.org_id
   WHERE m.user_id IS NULL;

  IF orphans > 0 THEN
    RAISE EXCEPTION '028 aborted: % user(s) have no membership for their active org; backfill them before dropping users.role', orphans;
  END IF;
END $$;

ALTER TABLE users DROP COLUMN IF EXISTS role;
