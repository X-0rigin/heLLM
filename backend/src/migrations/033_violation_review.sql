-- Review trail for violations: who last changed the review status, when, and
-- an optional note for other admins.
ALTER TABLE violations ADD COLUMN IF NOT EXISTS review_note TEXT;
ALTER TABLE violations ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE violations ADD COLUMN IF NOT EXISTS reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL;

-- The open-for-review count and the list's newest-first order.
CREATE INDEX IF NOT EXISTS idx_violations_org_status  ON violations (org_id, status);
CREATE INDEX IF NOT EXISTS idx_violations_org_created ON violations (org_id, created_at DESC);
