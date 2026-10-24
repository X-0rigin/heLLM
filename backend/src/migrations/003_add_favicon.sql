-- Add favicon_url column to llms for auto-fetched favicons
ALTER TABLE llms ADD COLUMN IF NOT EXISTS favicon_url TEXT;
