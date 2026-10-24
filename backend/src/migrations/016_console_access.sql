ALTER TABLE users
  ADD COLUMN IF NOT EXISTS can_access_console BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS password_reset_token VARCHAR(255),
  ADD COLUMN IF NOT EXISTS password_reset_expires TIMESTAMP,
  ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS activated_at TIMESTAMP;

-- Existing admins should keep console access
UPDATE users SET can_access_console = true WHERE role = 'admin';
