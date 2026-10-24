-- Allow 'redact' as a valid action in the rules table
ALTER TABLE rules DROP CONSTRAINT IF EXISTS rules_action_check;
ALTER TABLE rules ADD CONSTRAINT rules_action_check
  CHECK (action IN ('hard_block', 'warn', 'silent_log', 'redact'));

-- Store the original (pre-redaction) and redacted text on violations
ALTER TABLE violations ADD COLUMN IF NOT EXISTS original_snippet TEXT;
ALTER TABLE violations ADD COLUMN IF NOT EXISTS redacted_snippet TEXT;
