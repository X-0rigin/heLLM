ALTER TABLE users
  ADD COLUMN IF NOT EXISTS password_needs_reset BOOLEAN DEFAULT false;
