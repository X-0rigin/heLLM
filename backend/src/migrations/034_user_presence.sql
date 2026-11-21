-- When a user's browser extension last fetched policy (throttled to one write
-- per 5 minutes), and when an invitation email was last actually sent. The
-- Users page shows who is protected and who has never signed in.
ALTER TABLE users ADD COLUMN IF NOT EXISTS extension_seen_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS invited_at TIMESTAMPTZ;
