-- Extend existing auth users table with employee profile fields
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS name   VARCHAR(255),
  ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'active';

-- Groups table (no org FK — organisations table does not exist in this schema)
CREATE TABLE IF NOT EXISTS groups (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(255) NOT NULL,
  description TEXT,
  color       VARCHAR(7)   DEFAULT '#6b7280',
  created_at  TIMESTAMP    DEFAULT NOW()
);

-- User-to-group mapping
CREATE TABLE IF NOT EXISTS user_groups (
  user_id  INTEGER REFERENCES users(id)  ON DELETE CASCADE,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, group_id)
);

-- Add user tracking fields to violations
ALTER TABLE violations
  ADD COLUMN IF NOT EXISTS user_email VARCHAR(255),
  ADD COLUMN IF NOT EXISTS user_name  VARCHAR(255);

-- Seed 3 test employee users
-- password column is NOT NULL; placeholder hash = bcrypt('changeme')
INSERT INTO users (email, password, name, role, status) VALUES
  ('alice@acme.com', '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy', 'Alice Johnson', 'employee', 'active'),
  ('bob@acme.com',   '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy', 'Bob Smith',     'employee', 'active'),
  ('carol@acme.com', '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy', 'Carol White',   'employee', 'active')
ON CONFLICT (email) DO NOTHING;

-- Seed 3 test groups
INSERT INTO groups (name, description, color) VALUES
  ('Engineering', 'Software engineering team', '#2563eb'),
  ('Finance',     'Finance and accounting team', '#16a34a'),
  ('HR',          'Human resources team',        '#d97706')
ON CONFLICT DO NOTHING;
