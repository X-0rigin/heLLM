-- Add color column to llms for custom-added LLMs
ALTER TABLE llms ADD COLUMN IF NOT EXISTS color TEXT;
