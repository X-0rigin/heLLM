-- ═══════════════════════════════════════════════════════════════════════════
-- 021: remove the fixture accounts seeded by migration 011
--
-- 011 inserted alice@acme.com, bob@acme.com and carol@acme.com with the public
-- bcrypt hash of 'changeme', and 018/019 later attached them to the legacy
-- organisation. They are live, extension-capable logins with a known password.
-- 019 now deletes such fixtures on an empty database; this file removes them
-- from databases that ran 011 before that change (i.e. production).
--
-- Guard: rows are matched on the EXACT seeded addresses only, never by domain,
-- so a real user who happens to be at acme.com is untouched. Everything that
-- references the fixtures goes with them: violations (user_email, no FK),
-- user-scoped rules (scope_id, no FK) and group memberships (FK cascade, but
-- deleted explicitly so the counts are logged). Idempotent.
--
-- No BEGIN/COMMIT here: run.js wraps the file in one transaction.
-- ═══════════════════════════════════════════════════════════════════════════

DO $$
DECLARE
  fixture_emails CONSTANT TEXT[] := ARRAY['alice@acme.com', 'bob@acme.com', 'carol@acme.com'];
  fixture_ids    INTEGER[];
  n_violations   INTEGER;
  n_rules        INTEGER;
  n_groups       INTEGER;
  n_users        INTEGER;
  r              RECORD;
BEGIN
  SELECT COALESCE(array_agg(id), '{}') INTO fixture_ids
    FROM users
   WHERE email = ANY (fixture_emails);

  IF COALESCE(array_length(fixture_ids, 1), 0) = 0 THEN
    RAISE NOTICE '021: no 011 fixture accounts present — nothing to do';
    RETURN;
  END IF;

  FOR r IN
    SELECT id, email, role, status, org_id,
           password = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy' AS has_seed_password
      FROM users WHERE id = ANY (fixture_ids) ORDER BY id
  LOOP
    RAISE NOTICE '021: removing user % (%, role %, status %, org %, seed password: %)',
      r.id, r.email, r.role, r.status, r.org_id, r.has_seed_password;
  END LOOP;

  DELETE FROM violations WHERE user_email = ANY (fixture_emails);
  GET DIAGNOSTICS n_violations = ROW_COUNT;

  DELETE FROM rules WHERE scope = 'user' AND scope_id = ANY (fixture_ids);
  GET DIAGNOSTICS n_rules = ROW_COUNT;

  DELETE FROM user_groups WHERE user_id = ANY (fixture_ids);
  GET DIAGNOSTICS n_groups = ROW_COUNT;

  -- conversations/messages cascade from users (012).
  DELETE FROM users WHERE id = ANY (fixture_ids);
  GET DIAGNOSTICS n_users = ROW_COUNT;

  RAISE NOTICE '021: removed % user(s), % violation(s), % user-scoped rule(s), % group membership(s)',
    n_users, n_violations, n_rules, n_groups;
END $$;
