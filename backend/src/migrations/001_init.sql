-- heLLM complete schema

CREATE TABLE IF NOT EXISTS users (
  id         SERIAL PRIMARY KEY,
  email      TEXT NOT NULL UNIQUE,
  password   TEXT NOT NULL,
  role       TEXT NOT NULL DEFAULT 'admin',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rules (
  id         SERIAL PRIMARY KEY,
  keyword    TEXT NOT NULL,
  action     TEXT NOT NULL CHECK (action IN ('hard_block', 'warn', 'silent_log')),
  note       TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS llms (
  id              SERIAL PRIMARY KEY,
  name            TEXT NOT NULL,
  domain          TEXT NOT NULL UNIQUE,
  status          TEXT NOT NULL DEFAULT 'allowed' CHECK (status IN ('allowed', 'blocked', 'warn')),
  action_on_block TEXT NOT NULL DEFAULT 'hard_block' CHECK (action_on_block IN ('hard_block', 'redirect')),
  redirect_to     TEXT,
  logo_key        TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS violations (
  id         SERIAL PRIMARY KEY,
  rule_id    INTEGER REFERENCES rules(id) ON DELETE SET NULL,
  keyword    TEXT NOT NULL,
  action     TEXT NOT NULL,
  url        TEXT,
  snippet    TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Seed rules ────────────────────────────────────────────────────────────────
INSERT INTO rules (keyword, action, note) VALUES
  ('password',      'silent_log', 'Log password mentions silently'),
  ('confidential',  'warn',       'Warn when sharing confidential info'),
  ('DROP TABLE',    'hard_block', 'Block SQL injection attempts'),
  ('API key',       'warn',       'Warn on API key sharing'),
  ('secret',        'silent_log', 'Log secret mentions'),
  ('SSN',           'hard_block', 'Block social security number sharing'),
  ('credit card',   'hard_block', 'Block credit card data'),
  ('private key',   'hard_block', 'Block private key sharing')
ON CONFLICT DO NOTHING;

-- ── Seed LLMs ─────────────────────────────────────────────────────────────────
INSERT INTO llms (name, domain, status, logo_key) VALUES
  ('Claude',      'claude.ai',                 'allowed',  'claude'),
  ('ChatGPT',     'chatgpt.com',               'allowed',  'chatgpt'),
  ('Gemini',      'gemini.google.com',          'warn',     'gemini'),
  ('Copilot',     'copilot.microsoft.com',      'warn',     'copilot'),
  ('DeepSeek',    'chat.deepseek.com',          'blocked',  'deepseek'),
  ('Perplexity',  'perplexity.ai',              'allowed',  'perplexity')
ON CONFLICT (domain) DO NOTHING;

-- ── Seed violations (150 rows spread over past 30 days) ──────────────────────
INSERT INTO violations (rule_id, keyword, action, url, snippet, created_at)
SELECT
  (floor(random() * 8) + 1)::int,
  (ARRAY['password','confidential','DROP TABLE','API key','secret','SSN','credit card','private key'])[floor(random()*8)+1],
  (ARRAY['hard_block','warn','silent_log'])[floor(random()*3)+1],
  (ARRAY[
    'https://claude.ai/chat/abc123',
    'https://chatgpt.com/',
    'https://gemini.google.com/app',
    'https://copilot.microsoft.com/',
    'https://chat.deepseek.com/',
    'https://perplexity.ai/'
  ])[floor(random()*6)+1],
  (ARRAY[
    'Can you help me reset my password for the prod database?',
    'This document is marked confidential — can you summarize it?',
    'Run DROP TABLE users; on the test DB please',
    'Here is my API key: sk-abc123, help me debug this',
    'Keep this secret but our Q3 revenue was $4.2M',
    'My SSN is 123-45-6789 for verification purposes',
    'Charge this credit card: 4111 1111 1111 1111',
    'Here is my private key: -----BEGIN RSA PRIVATE KEY-----'
  ])[floor(random()*8)+1],
  NOW() - (random() * INTERVAL '30 days')
FROM generate_series(1, 150);
