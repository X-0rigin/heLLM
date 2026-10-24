-- ═══════════════════════════════════════════════════════════════════════════
-- 020: organisations.kind + organisations.plan lock-down
-- Specified in docs/SCHEMA-MAPPING.md §5 (row 020). First migration of the
-- Bearer port; adds nothing that routes read yet, so behaviour is unchanged.
--
-- Runner facts this file is written around (backend/src/migrations/run.js):
--   * the whole file runs in one transaction;
--   * any error other than 42P07/42701 exits 1 and crash-loops the deploy, so
--     every CHECK/NOT NULL on an existing column is preceded by a normalising
--     UPDATE, and every ADD CONSTRAINT is guarded (42710 is not swallowed).
--
-- Before pushing, run against production and record the result:
--   SELECT plan, count(*) FROM organisations GROUP BY 1;
-- ═══════════════════════════════════════════════════════════════════════════

-- ── Step 1: normalise plan before constraining it ──────────────────────────
-- plan was VARCHAR(20) DEFAULT 'trial', nullable, never CHECKed (017). Known
-- writers only ever wrote trial / enterprise, but a hand-edited or NULL value
-- would otherwise abort the ALTERs below.
DO $$
DECLARE
  fixed INTEGER;
BEGIN
  UPDATE organisations
     SET plan = 'trial'
   WHERE plan IS NULL
      OR plan NOT IN ('trial', 'free', 'team', 'business', 'enterprise');
  GET DIAGNOSTICS fixed = ROW_COUNT;
  RAISE NOTICE '020: normalised % organisations.plan value(s) to ''trial''', fixed;
END $$;

ALTER TABLE organisations ALTER COLUMN plan SET DEFAULT 'trial';
ALTER TABLE organisations ALTER COLUMN plan SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'organisations_plan_check'
  ) THEN
    ALTER TABLE organisations
      ADD CONSTRAINT organisations_plan_check
      CHECK (plan IN ('trial', 'free', 'team', 'business', 'enterprise'));
  END IF;
END $$;

-- ── Step 2: kind — team (customer org) vs personal (one per anonymous device) ─
-- Every existing org is a customer org.
ALTER TABLE organisations
  ADD COLUMN IF NOT EXISTS kind VARCHAR(20) NOT NULL DEFAULT 'team';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'organisations_kind_check'
  ) THEN
    ALTER TABLE organisations
      ADD CONSTRAINT organisations_kind_check
      CHECK (kind IN ('team', 'personal'));
  END IF;
END $$;

-- ── signup_source ──────────────────────────────────────────────────────────
-- Stays unconstrained (017 never CHECKed it). Documented values are now:
--   website | extension | invited | device
