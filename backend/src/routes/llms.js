const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

const VALID_STATUSES = ['allowed', 'blocked', 'warn'];
const VALID_ACTIONS = ['hard_block', 'redirect'];

// GET /api/llms — list LLMs for the caller's org.
// Any authenticated role (the extension popup reads this), but org-scoped and
// fail-closed if the user has no org — consistent with GET /api/policy.
router.get('/', requireAuth, async (req, res) => {
  if (!req.user.org_id) {
    return res.status(409).json({ error: 'Authenticated user has no organisation' });
  }
  try {
    const { rows } = await db.query(
      'SELECT * FROM llms WHERE org_id = $1 ORDER BY id ASC',
      [req.user.org_id]
    );
    res.json({ llms: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/llms — add an LLM to the caller's org
router.post('/', requireAuth, requireRole('admin'), async (req, res) => {
  const { name, domain, status = 'allowed', action_on_block = 'hard_block', redirect_to, logo_key, color, favicon_url } = req.body;
  if (!name || !domain) return res.status(400).json({ error: 'name and domain are required' });
  if (!VALID_STATUSES.includes(status)) return res.status(400).json({ error: 'invalid status' });

  try {
    const { rows } = await db.query(
      `INSERT INTO llms (org_id, name, domain, status, action_on_block, redirect_to, logo_key, color, favicon_url)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [req.user.org_id, name, domain, status, action_on_block, redirect_to || null, logo_key || null, color || null, favicon_url || null]
    );
    res.status(201).json({ llm: rows[0] });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Domain already exists' });
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/llms/:id
router.delete('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid id' });

  try {
    const { rowCount } = await db.query(
      'DELETE FROM llms WHERE id = $1 AND org_id = $2',
      [id, req.user.org_id]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'LLM not found' });
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/llms/:id
router.patch('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid id' });

  const { status, action_on_block, redirect_to, favicon_url } = req.body;
  if (status && !VALID_STATUSES.includes(status)) return res.status(400).json({ error: 'invalid status' });
  if (action_on_block && !VALID_ACTIONS.includes(action_on_block)) return res.status(400).json({ error: 'invalid action_on_block' });

  const fields = [];
  const values = [];
  let i = 1;
  if (status)                     { fields.push(`status=$${i++}`);          values.push(status); }
  if (action_on_block)            { fields.push(`action_on_block=$${i++}`); values.push(action_on_block); }
  if (redirect_to !== undefined)  { fields.push(`redirect_to=$${i++}`);     values.push(redirect_to || null); }
  if (favicon_url  !== undefined) { fields.push(`favicon_url=$${i++}`);     values.push(favicon_url || null); }

  if (!fields.length) return res.status(400).json({ error: 'Nothing to update' });
  values.push(id);
  values.push(req.user.org_id);

  try {
    const { rows, rowCount } = await db.query(
      `UPDATE llms SET ${fields.join(',')} WHERE id=$${i} AND org_id=$${i + 1} RETURNING *`,
      values
    );
    if (rowCount === 0) return res.status(404).json({ error: 'LLM not found' });
    res.json({ llm: rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
