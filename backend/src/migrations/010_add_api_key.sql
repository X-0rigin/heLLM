-- Add api_key column to settings table
ALTER TABLE settings ADD COLUMN IF NOT EXISTS api_key VARCHAR(255);
