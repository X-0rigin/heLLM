-- Fix rule_type for seeded rules that were inserted before rule_type column existed
UPDATE rules SET rule_type = 'pii'     WHERE keyword IN ('SSN', 'credit card');
UPDATE rules SET rule_type = 'keyword' WHERE keyword IN ('password', 'confidential', 'DROP TABLE', 'API key', 'secret', 'private key');
