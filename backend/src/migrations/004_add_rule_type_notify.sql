-- Add rule_type and notify columns to rules
ALTER TABLE rules ADD COLUMN IF NOT EXISTS rule_type TEXT NOT NULL DEFAULT 'keyword';
ALTER TABLE rules ADD COLUMN IF NOT EXISTS notify    TEXT NOT NULL DEFAULT 'none';
