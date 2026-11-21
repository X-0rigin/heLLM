const express = require('express');
const db      = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { DEFAULT_RULES } = require('../services/seedOrg');
const { confirmsOrgName } = require('../services/confirm');
const { logEvent } = require('../services/audit');

const router = express.Router();

const VALID_ACTIONS    = ['hard_block', 'warn', 'silent_log', 'redact'];
const VALID_RULE_TYPES = ['keyword', 'pii', 'file', 'code', 'regex'];
const VALID_NOTIFY     = ['none', 'admin', 'admin_manager'];
const VALID_SCOPES     = ['org', 'group', 'user'];
const VALID_MATCH_MODES = ['exact', 'contains'];

// Length caps. keyword/label/note are pushed to the extension and compiled as regex
// and rendered into the DOM there, so bound them on write (defence-in-depth against
// oversized payloads / ReDoS source). label matches the VARCHAR(100) column.
const MAX_LEN = { keyword: 500, label: 100, note: 2000 };
function lengthError({ keyword, label, note }) {
  if (typeof keyword === 'string' && keyword.length > MAX_LEN.keyword) return 'keyword too long';
  if (typeof label   === 'string' && label.length   > MAX_LEN.label)   return 'label too long';
  if (typeof note    === 'string' && note.length    > MAX_LEN.note)    return 'note too long';
  return null;
}

// Validate scope + scope_id within the caller's org. Throws an error string.
async function resolveScope(scope = 'org', scope_id, orgId) {
  if (!VALID_SCOPES.includes(scope)) throw `scope must be one of: ${VALID_SCOPES.join(', ')}`;

  if (scope === 'org') return { scope: 'org', scope_id: null };

  const id = Number(scope_id);
  if (!Number.isInteger(id) || id < 1) throw `scope_id is required and must be a positive integer when scope is '${scope}'`;

  if (scope === 'group') {
    const { rowCount } = await db.query('SELECT 1 FROM groups WHERE id = $1 AND org_id = $2', [id, orgId]);
    if (!rowCount) throw `Group with id ${id} not found`;
    return { scope: 'group', scope_id: id };
  }

  // scope === 'user'
  const { rowCount } = await db.query('SELECT 1 FROM users WHERE id = $1 AND org_id = $2', [id, orgId]);
  if (!rowCount) throw `User with id ${id} not found`;
  return { scope: 'user', scope_id: id };
}

const RULES_SELECT = `
  SELECT r.*,
    CASE
      WHEN r.scope = 'group' THEN g.name
      WHEN r.scope = 'user'  THEN COALESCE(u.name, u.email)
      ELSE 'Everyone'
    END AS scope_label,
    CASE WHEN r.scope = 'group' THEN g.color ELSE NULL END AS scope_color
  FROM rules r
  LEFT JOIN groups g ON g.id = r.scope_id AND r.scope = 'group'
  LEFT JOIN users  u ON u.id = r.scope_id AND r.scope = 'user'
`;

// GET /api/rules
router.get('/', requireAuth, requireRole('admin'), async (req, res) => {
  const { search, action, type } = req.query;
  const orgId = req.user.org_id;

  const conditions = ['r.org_id = $1'];
  const values = [orgId];
  let i = 2;

  if (search) {
    conditions.push(`(r.keyword ILIKE $${i} OR r.label ILIKE $${i} OR r.note ILIKE $${i})`);
    values.push(`%${search}%`);
    i++;
  }
  if (action && VALID_ACTIONS.includes(action)) {
    conditions.push(`r.action = $${i++}`);
    values.push(action);
  }
  if (type && VALID_RULE_TYPES.includes(type)) {
    conditions.push(`r.rule_type = $${i++}`);
    values.push(type);
  }

  const where = `WHERE ${conditions.join(' AND ')}`;

  try {
    const [dataRes, countRes] = await Promise.all([
      db.query(RULES_SELECT + ` ${where} ORDER BY r.id ASC`, values),
      db.query(`SELECT COUNT(*)::int AS count FROM rules r ${where}`, values),
    ]);
    res.json({ rules: dataRes.rows, total: countRes.rows[0].count });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Per-(org, scope) duplicate check. Returns the conflicting row or null.
// Two rules for the same keyword are allowed if their scopes differ — that's
// how org → group → user overrides work. The duplicate guard only prevents
// two rules of the same scope+keyword.
async function findDuplicate(rule_type, keyword, label, orgId, scope, scopeId, excludeId = null, q = db.query) {
  const params = [orgId, scope];
  let sql;
  const scopeIdClause = scopeId === null
    ? 'AND scope_id IS NULL'
    : `AND scope_id = $${params.push(scopeId)}`;

  if (rule_type === 'file') {
    sql = `SELECT id, action FROM rules WHERE org_id = $1 AND scope = $2 ${scopeIdClause} AND rule_type = 'file'`;
  } else if (rule_type === 'pii') {
    params.push(label || null);
    sql = `SELECT id, action FROM rules WHERE org_id = $1 AND scope = $2 ${scopeIdClause} AND rule_type = 'pii' AND label = $${params.length}`;
  } else {
    params.push(keyword?.trim(), rule_type);
    sql = `SELECT id, action FROM rules WHERE org_id = $1 AND scope = $2 ${scopeIdClause} AND keyword = $${params.length - 1} AND rule_type = $${params.length}`;
  }

  if (excludeId) {
    params.push(Number(excludeId));
    sql += ` AND id != $${params.length}`;
  }
  sql += ' LIMIT 1';

  const { rows } = await q(sql, params);
  return rows[0] || null;
}

// POST /api/rules/batch
router.post('/batch', requireAuth, requireRole('admin'), async (req, res) => {
  const { keywords, action, note, rule_type = 'keyword', notify = 'none', label, scope, scope_id, match_mode = 'exact', enabled = true } = req.body;
  const orgId = req.user.org_id;

  if (!Array.isArray(keywords) || keywords.length === 0)
    return res.status(400).json({ error: 'keywords array is required' });
  if (!VALID_ACTIONS.includes(action))       return res.status(400).json({ error: 'invalid action' });
  if (!VALID_RULE_TYPES.includes(rule_type)) return res.status(400).json({ error: 'invalid rule_type' });
  if (!VALID_NOTIFY.includes(notify))        return res.status(400).json({ error: 'invalid notify' });
  if (!VALID_MATCH_MODES.includes(match_mode)) return res.status(400).json({ error: 'match_mode must be exact or contains' });
  if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'enabled must be a boolean' });
  { const e = lengthError({ label, note }); if (e) return res.status(400).json({ error: e }); }
  if (keywords.some(k => typeof k === 'string' && k.length > MAX_LEN.keyword))
    return res.status(400).json({ error: 'keyword too long' });

  let resolved;
  try { resolved = await resolveScope(scope, scope_id, orgId); }
  catch (msg) { return res.status(400).json({ error: msg }); }

  try {
    const inserted = [];
    const skipped  = [];
    for (const kw of keywords) {
      const trimmed = kw.trim();
      if (!trimmed) continue;
      const dup = await findDuplicate(rule_type, trimmed, label, orgId, resolved.scope, resolved.scope_id);
      if (dup) { skipped.push({ keyword: trimmed, existing_id: dup.id }); continue; }
      const { rows } = await db.query(
        `INSERT INTO rules (org_id, keyword, action, note, rule_type, notify, label, scope, scope_id, match_mode, enabled)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
        [orgId, trimmed, action, note || null, rule_type, notify, label || null, resolved.scope, resolved.scope_id, match_mode, enabled]
      );
      inserted.push(rows[0]);
    }
    res.status(201).json({ rules: inserted, skipped });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/rules
router.post('/', requireAuth, requireRole('admin'), async (req, res) => {
  const { keyword, action, note, rule_type = 'keyword', notify = 'none', label, scope, scope_id, match_mode = 'exact', enabled = true } = req.body;
  const orgId = req.user.org_id;

  if (!keyword || !action) return res.status(400).json({ error: 'keyword and action are required' });
  if (!VALID_ACTIONS.includes(action))       return res.status(400).json({ error: `action must be one of: ${VALID_ACTIONS.join(', ')}` });
  if (!VALID_RULE_TYPES.includes(rule_type)) return res.status(400).json({ error: 'invalid rule_type' });
  if (!VALID_NOTIFY.includes(notify))        return res.status(400).json({ error: 'invalid notify' });
  if (!VALID_MATCH_MODES.includes(match_mode)) return res.status(400).json({ error: 'match_mode must be exact or contains' });
  if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'enabled must be a boolean' });
  { const e = lengthError({ keyword, label, note }); if (e) return res.status(400).json({ error: e }); }

  let resolved;
  try { resolved = await resolveScope(scope, scope_id, orgId); }
  catch (msg) { return res.status(400).json({ error: msg }); }

  try {
    const dup = await findDuplicate(rule_type, keyword, label, orgId, resolved.scope, resolved.scope_id);
    if (dup) {
      return res.status(409).json({
        error: `A rule for "${rule_type === 'file' ? 'file upload' : keyword.trim()}" already exists`,
        existing_id: dup.id,
      });
    }
    const { rows } = await db.query(
      `INSERT INTO rules (org_id, keyword, action, note, rule_type, notify, label, scope, scope_id, match_mode, enabled)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [orgId, keyword.trim(), action, note || null, rule_type, notify, label || null, resolved.scope, resolved.scope_id, match_mode, enabled]
    );
    res.status(201).json({ rule: rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/rules/bulk  { ids, enabled?, scope?, scope_id? }
// Pause, resume or re-scope several rules in one transaction. A scope change that
// would duplicate a rule already in the target scope (or another selected rule)
// POST /api/rules/reset  { confirm: <organisation name> }
// Deletes every rule in the org and restores the starter set, in one
// transaction. Violations keep their history (rule_id becomes NULL). Audited.
router.post('/reset', requireAuth, requireRole('admin'), async (req, res) => {
  const orgId = req.user.org_id;
  try {
    const out = await db.withTransaction(async (client) => {
      if (!(await confirmsOrgName(client, orgId, req.body?.confirm))) return null;
      const { rowCount } = await client.query('DELETE FROM rules WHERE org_id = $1', [orgId]);
      for (const r of DEFAULT_RULES) {
        await client.query(
          `INSERT INTO rules (org_id, keyword, action, note, rule_type, label, scope) VALUES ($1, $2, $3, $4, $5, $6, 'org')`,
          [orgId, r.keyword, r.action, r.note, r.rule_type, r.label]
        );
      }
      await logEvent({ client, req, orgId, userId: req.user.id, eventType: 'rules.reset', resourceType: 'organisation', resourceId: orgId, details: { removed: rowCount, restored: DEFAULT_RULES.length } });
      return { removed: rowCount, restored: DEFAULT_RULES.length };
    });
    if (!out) return res.status(400).json({ error: 'Type the organisation name to confirm', code: 'confirmation_required' });
    res.json(out);
  } catch (err) {
    console.error('[rules] reset failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// fails as a whole with 409 and the conflicting keywords.
router.patch('/bulk', requireAuth, requireRole('admin'), async (req, res) => {
  const { ids, enabled, scope, scope_id } = req.body || {};
  const orgId = req.user.org_id;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500) return res.status(400).json({ error: 'ids must be an array of 1 to 500 rule ids' });
  const validIds = [...new Set(ids.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  if (validIds.length === 0) return res.status(400).json({ error: 'no valid ids provided' });
  if (enabled === undefined && scope === undefined) return res.status(400).json({ error: 'Nothing to update' });
  if (enabled !== undefined && typeof enabled !== 'boolean') return res.status(400).json({ error: 'enabled must be a boolean' });

  let resolved = null;
  if (scope !== undefined) {
    try { resolved = await resolveScope(scope, scope_id, orgId); }
    catch (msg) { return res.status(400).json({ error: msg }); }
  }

  try {
    const result = await db.withTransaction(async (client) => {
      const { rows: targets } = await client.query(
        'SELECT * FROM rules WHERE org_id = $1 AND id = ANY($2::int[]) ORDER BY id FOR UPDATE', [orgId, validIds]
      );
      const q = client.query.bind(client);
      const conflicts = [];
      for (const r of targets) {
        const fields = [], values = [];
        let i = 1;
        if (enabled !== undefined) { fields.push(`enabled=$${i++}`); values.push(enabled); }
        if (resolved) {
          const dup = await findDuplicate(r.rule_type, r.keyword, r.label, orgId, resolved.scope, resolved.scope_id, r.id, q);
          if (dup) { conflicts.push(r.rule_type === 'file' ? 'file upload' : r.label || r.keyword); continue; }
          fields.push(`scope=$${i++}`); values.push(resolved.scope);
          fields.push(`scope_id=$${i++}`); values.push(resolved.scope_id);
        }
        values.push(r.id, orgId);
        await client.query(`UPDATE rules SET ${fields.join(',')} WHERE id=$${i} AND org_id=$${i + 1}`, values);
      }
      if (conflicts.length) {
        const err = new Error('conflict'); err.conflicts = conflicts; throw err;
      }
      return { updated: targets.length };
    });
    res.json(result);
  } catch (err) {
    if (err.conflicts) {
      return res.status(409).json({ error: `Already in that scope: ${err.conflicts.join(', ')}`, conflicts: err.conflicts });
    }
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/rules/:id
router.patch('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid rule id' });
  const orgId = req.user.org_id;

  const { keyword, action, note, rule_type, notify, label, scope, scope_id, match_mode, enabled } = req.body;
  if (action    && !VALID_ACTIONS.includes(action))       return res.status(400).json({ error: 'invalid action' });
  if (rule_type && !VALID_RULE_TYPES.includes(rule_type)) return res.status(400).json({ error: 'invalid rule_type' });
  if (notify    && !VALID_NOTIFY.includes(notify))        return res.status(400).json({ error: 'invalid notify' });
  if (match_mode !== undefined && !VALID_MATCH_MODES.includes(match_mode)) return res.status(400).json({ error: 'match_mode must be exact or contains' });
  if (enabled !== undefined && typeof enabled !== 'boolean') return res.status(400).json({ error: 'enabled must be a boolean' });
  { const e = lengthError({ keyword, label, note }); if (e) return res.status(400).json({ error: e }); }

  const fields = [], values = [];
  let i = 1;
  if (keyword   !== undefined) { fields.push(`keyword=$${i++}`);   values.push(keyword.trim()); }
  if (action    !== undefined) { fields.push(`action=$${i++}`);    values.push(action); }
  if (note      !== undefined) { fields.push(`note=$${i++}`);      values.push(note || null); }
  if (rule_type !== undefined) { fields.push(`rule_type=$${i++}`); values.push(rule_type); }
  if (notify    !== undefined) { fields.push(`notify=$${i++}`);    values.push(notify); }
  if (label     !== undefined) { fields.push(`label=$${i++}`);     values.push(label || null); }
  if (match_mode !== undefined) { fields.push(`match_mode=$${i++}`); values.push(match_mode); }
  if (enabled !== undefined) { fields.push(`enabled=$${i++}`); values.push(enabled); }

  if (scope !== undefined) {
    let resolved;
    try { resolved = await resolveScope(scope, scope_id, orgId); }
    catch (msg) { return res.status(400).json({ error: msg }); }
    fields.push(`scope=$${i++}`);    values.push(resolved.scope);
    fields.push(`scope_id=$${i++}`); values.push(resolved.scope_id);
  }

  if (!fields.length) return res.status(400).json({ error: 'Nothing to update' });
  values.push(id);
  values.push(orgId);

  try {
    const { rows, rowCount } = await db.query(
      `UPDATE rules SET ${fields.join(',')} WHERE id=$${i} AND org_id=$${i + 1} RETURNING *`,
      values
    );
    if (rowCount === 0) return res.status(404).json({ error: 'Rule not found' });
    res.json({ rule: rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/rules/bulk
router.delete('/bulk', requireAuth, requireRole('admin'), async (req, res) => {
  const { ids } = req.body;
  const orgId = req.user.org_id;

  if (!Array.isArray(ids) || ids.length === 0)
    return res.status(400).json({ error: 'ids array is required' });
  const validIds = ids.map(Number).filter(id => Number.isInteger(id) && id > 0);
  if (validIds.length === 0) return res.status(400).json({ error: 'no valid ids provided' });

  try {
    const { rowCount } = await db.query(
      'DELETE FROM rules WHERE id = ANY($1::int[]) AND org_id = $2',
      [validIds, orgId]
    );
    res.json({ deleted: rowCount });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/rules/:id
router.delete('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid rule id' });
  const orgId = req.user.org_id;

  try {
    const { rowCount } = await db.query(
      'DELETE FROM rules WHERE id = $1 AND org_id = $2',
      [id, orgId]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'Rule not found' });
    res.json({ deleted: id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
