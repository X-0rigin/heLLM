const db = require('../db');

// Default rules every new org gets.
// Four PII regex rules + one keyword rule. `keyword` stores the pattern for
// rule_type='pii' (must match dashboard's PII_PATTERNS in Rules.jsx); `label`
// is the display name shown in the Console list.
const DEFAULT_RULES = [
  {
    rule_type: 'pii',
    label:     'SSN',
    keyword:   String.raw`\b\d{3}-\d{2}-\d{4}\b`,
    action:    'hard_block',
    note:      'Block US social security numbers',
  },
  {
    rule_type: 'pii',
    label:     'Credit Card',
    keyword:   String.raw`\b\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}\b`,
    action:    'hard_block',
    note:      'Block credit-card numbers',
  },
  {
    rule_type: 'pii',
    label:     'Aadhaar Number',
    keyword:   String.raw`\b[2-9]{1}[0-9]{3}\s?[0-9]{4}\s?[0-9]{4}\b`,
    action:    'hard_block',
    note:      'Block Indian Aadhaar numbers',
  },
  {
    rule_type: 'pii',
    label:     'Phone',
    keyword:   String.raw`\b(\+?91[\s-]?)?[6-9]\d{9}\b|(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b`,
    action:    'warn',
    note:      'Warn on phone-number sharing',
  },
  {
    rule_type: 'keyword',
    label:     null,
    keyword:   'password',
    action:    'silent_log',
    note:      'Log password mentions silently',
  },
];

// Default LLMs every new org gets — all allowed by default; admin can restrict
// per-LLM from Console → LLM Control.
const DEFAULT_LLMS = [
  { name: 'Claude',     domain: 'claude.ai',              status: 'allowed', logo_key: 'claude' },
  { name: 'ChatGPT',    domain: 'chatgpt.com',            status: 'allowed', logo_key: 'chatgpt' },
  { name: 'Gemini',     domain: 'gemini.google.com',      status: 'allowed', logo_key: 'gemini' },
  { name: 'Copilot',    domain: 'copilot.microsoft.com',  status: 'allowed', logo_key: 'copilot' },
  { name: 'DeepSeek',   domain: 'chat.deepseek.com',      status: 'allowed', logo_key: 'deepseek' },
  { name: 'Perplexity', domain: 'perplexity.ai',          status: 'allowed', logo_key: 'perplexity' },
];

// Seeds default rules + LLMs + a settings row for a freshly-created org.
// Idempotent: skips rows that already exist (so callers can safely retry).
//
// `client`: pass the client from db.withTransaction so the seed commits (or rolls
// back) together with the organisation row. Without it the seed runs on the pool,
// i.e. on other connections, which cannot see an uncommitted org row.
//
// `carryEnabled`: whether the new org may use Carry (transfers). Personal
// workspaces pass true (device registration); team orgs default to false and
// an admin enables Carry from the console.
async function seedOrg(orgId, { orgName, client, carryEnabled = false } = {}) {
  if (!Number.isInteger(orgId) || orgId < 1) {
    throw new Error('seedOrg: orgId must be a positive integer');
  }
  const q = client ? client.query.bind(client) : db.query;

  // Rules — keyword+rule_type is the natural key
  for (const r of DEFAULT_RULES) {
    await q(
      `INSERT INTO rules (org_id, keyword, action, note, rule_type, label, scope)
       VALUES ($1, $2, $3, $4, $5, $6, 'org')
       ON CONFLICT DO NOTHING`,
      [orgId, r.keyword, r.action, r.note, r.rule_type, r.label]
    );
  }

  // LLMs — (org_id, domain) is unique
  for (const l of DEFAULT_LLMS) {
    await q(
      `INSERT INTO llms (org_id, name, domain, status, logo_key)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (org_id, domain) DO NOTHING`,
      [orgId, l.name, l.domain, l.status, l.logo_key]
    );
  }

  // Settings — one row per org
  await q(
    `INSERT INTO settings (org_id, org_name, notification_email)
     VALUES ($1, $2, '')
     ON CONFLICT (org_id) DO NOTHING`,
    [orgId, orgName || 'My Organisation']
  );

  // Carry access — one row per org
  await q(
    `INSERT INTO carry_access (org_id, enabled, scope)
     VALUES ($1, $2, 'all')
     ON CONFLICT (org_id) DO NOTHING`,
    [orgId, !!carryEnabled]
  );
}

module.exports = { seedOrg, DEFAULT_RULES, DEFAULT_LLMS };
