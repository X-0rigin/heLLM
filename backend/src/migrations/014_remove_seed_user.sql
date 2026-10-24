-- Remove the insecure hardcoded seed user created in 001_init.sql.
-- Admin users are created via the /api/setup endpoint instead.
DELETE FROM users WHERE email = 'admin@hellm.local';
