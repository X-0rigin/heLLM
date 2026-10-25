// Admin control of Carry (the conversation-transfer feature).
//
//   GET /api/carry-access   current configuration + every member resolved
//   PUT /api/carry-access   { enabled, scope, group_ids, user_ids } — replaces
//                           the configuration and targets atomically; audited

const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { getConfig, replaceConfig, configProblem } = require('../services/carry');
const { logEvent } = require('../services/audit');

const router = express.Router();

router.get('/', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    res.json(await getConfig(req.user.org_id));
  } catch (err) {
    console.error('[carry-access] get failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.put('/', requireAuth, requireRole('admin'), async (req, res) => {
  const body = req.body || {};
  const problem = configProblem(body);
  if (problem) return res.status(400).json({ error: problem, code: 'validation_failed' });

  const orgId = req.user.org_id;
  try {
    await db.withTransaction(async (client) => {
      await replaceConfig(client, orgId, req.user.id, body);
      await logEvent({
        client, req,
        orgId, userId: req.user.id,
        eventType: 'carry_access.updated', resourceType: 'carry_access', resourceId: orgId,
        details: {
          enabled: body.enabled, scope: body.scope,
          group_ids: [...new Set(body.group_ids ?? [])], user_ids: [...new Set(body.user_ids ?? [])],
        },
      });
    });
    res.json(await getConfig(orgId));
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message, code: 'validation_failed' });
    console.error('[carry-access] put failed:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
