// Violation alerts by email.
//
// A violation is alerted when the org has switched on alerts for its action
// (Settings, Notifications) or its rule asks for it (rule.notify 'admin' or
// 'admin_manager'). Recipients: the action's own address, else the default
// alert address; plus, for 'admin_manager', active managers who share a group
// with the user. Nothing is sent when no address applies.
//
// Each (org, recipient, action) gets at most one email per 10 minutes; later
// ones are counted and the next email reports how many were held back. The
// email never contains the captured text (see email.sendViolationAlert).
//
// The outcome is written to the violation: 'sent' | 'throttled' | 'failed' |
// 'no_recipient' | 'off', with the recipients and time when sent.

const db = require('../db');
const email = require('./email');
const { llmNameFromUrl } = require('./llm');

const ACTION_SETTING = { hard_block: 'notify_hard_block', warn: 'notify_warn', redact: 'notify_redact', silent_log: 'notify_log' };
const WINDOW = "INTERVAL '10 minutes'";

const pending = new Set();

async function recipientsFor(v) {
  const col = ACTION_SETTING[v.action];
  const orgOn = !!v[col];
  const ruleAsks = v.rule_notify === 'admin' || v.rule_notify === 'admin_manager';
  if (!orgOn && !ruleAsks) return { off: true, list: [] };

  const list = [];
  const primary = (v[`${col}_email`] || v.notification_email || '').trim().toLowerCase();
  if (primary) list.push(primary);
  if (v.rule_notify === 'admin_manager' && v.user_email) {
    const { rows } = await db.query(
      `SELECT DISTINCT lower(mu.email) AS email
         FROM users vu
         JOIN user_groups vg ON vg.user_id = vu.id
         JOIN user_groups mg ON mg.group_id = vg.group_id
         JOIN users mu ON mu.id = mg.user_id AND mu.status = 'active' AND mu.org_id = $1
         JOIN memberships m ON m.user_id = mu.id AND m.org_id = $1 AND m.role = 'manager'
        WHERE vu.email = $2 AND vu.org_id = $1 AND mu.id <> vu.id`,
      [v.org_id, v.user_email]
    );
    for (const r of rows) if (!list.includes(r.email)) list.push(r.email);
  }
  return { off: false, list };
}

// Claims the send slot for one recipient. Returns { send: true, heldBack } or
// { send: false } when an alert went to them for this action in the window.
async function claim(orgId, recipient, action) {
  return db.withTransaction(async (c) => {
    await c.query(
      `INSERT INTO alert_throttle (org_id, recipient, action, last_sent_at) VALUES ($1, $2, $3, '-infinity')
       ON CONFLICT DO NOTHING`, [orgId, recipient, action]);
    const { rows: [t] } = await c.query(
      `SELECT last_sent_at > NOW() - ${WINDOW} AS recent, held_back FROM alert_throttle
        WHERE org_id = $1 AND recipient = $2 AND action = $3 FOR UPDATE`, [orgId, recipient, action]);
    if (t.recent) {
      await c.query(`UPDATE alert_throttle SET held_back = held_back + 1 WHERE org_id = $1 AND recipient = $2 AND action = $3`, [orgId, recipient, action]);
      return { send: false };
    }
    await c.query(`UPDATE alert_throttle SET last_sent_at = NOW(), held_back = 0 WHERE org_id = $1 AND recipient = $2 AND action = $3`, [orgId, recipient, action]);
    return { send: true, heldBack: t.held_back };
  });
}

async function alertViolation(violationId, { send = email.sendViolationAlert } = {}) {
  const { rows: [v] } = await db.query(
    `SELECT v.id, v.org_id, v.action, v.url, v.keyword, v.user_email, v.user_name, v.created_at,
            r.notify AS rule_notify, r.label AS rule_label, r.keyword AS rule_keyword, r.rule_type,
            s.notification_email, s.notify_hard_block, s.notify_hard_block_email, s.notify_warn, s.notify_warn_email,
            s.notify_redact, s.notify_redact_email, s.notify_log, s.notify_log_email,
            o.name AS org_name
       FROM violations v
       JOIN organisations o ON o.id = v.org_id
       LEFT JOIN rules r ON r.id = v.rule_id AND r.org_id = v.org_id
       LEFT JOIN settings s ON s.org_id = v.org_id
      WHERE v.id = $1`, [violationId]);
  if (!v) return null;

  const { off, list } = await recipientsFor(v);
  let outcome;
  const sentTo = [];
  if (off) outcome = 'off';
  else if (!list.length) outcome = 'no_recipient';
  else {
    let failed = false;
    const ruleLabel = v.rule_type === 'file' || v.keyword === 'file_upload'
      ? 'File upload'
      : (v.rule_label && v.rule_label !== 'Custom' ? v.rule_label : (v.rule_keyword || v.keyword));
    for (const to of list) {
      const slot = await claim(v.org_id, to, v.action);
      if (!slot.send) continue;
      try {
        await send({
          to, orgName: v.org_name, violationId: v.id, action: v.action, ruleLabel,
          userEmail: v.user_email, userName: v.user_name, llm: llmNameFromUrl(v.url), at: v.created_at, heldBack: slot.heldBack,
        });
        sentTo.push(to);
      } catch (err) {
        failed = true;
        console.error('[alerts] send failed for violation', v.id, '-', err.message);
      }
    }
    outcome = sentTo.length ? 'sent' : failed ? 'failed' : 'throttled';
  }
  await db.query(
    `UPDATE violations SET notify_outcome = $2, notified_to = $3, notified_at = $4 WHERE id = $1`,
    [v.id, outcome, sentTo.length ? sentTo : null, sentTo.length ? new Date() : null]
  );
  return { outcome, sentTo };
}

// Fire-and-forget from request handlers; never throws.
function queueAlert(violationId) {
  const p = alertViolation(violationId)
    .catch((err) => console.error('[alerts] violation', violationId, '-', err.message))
    .finally(() => pending.delete(p));
  pending.add(p);
}

// Resolves once queued alerts finish (used on shutdown and by tests).
async function settled() {
  while (pending.size) await Promise.allSettled([...pending]);
}

module.exports = { alertViolation, queueAlert, settled };
