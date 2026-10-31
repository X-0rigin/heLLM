// The device claim (docs/SCHEMA-MAPPING.md §3.2 flow 2), shared by password login
// and managed enrolment. Every function runs on the caller's transaction client.

const { logEvent } = require('./audit');

async function lockDevice(client, deviceId) {
  const { rows: [d] } = await client.query(
    `SELECT d.id, d.user_id, d.revoked_at, holder.auth_kind AS holder_kind
       FROM devices d
       JOIN users holder ON holder.id = d.user_id
      WHERE d.device_id = $1
      FOR UPDATE OF d`,
    [deviceId]
  );
  return d ?? null;
}

const refusal = (status, code, message) => ({ error: { status, code, message } });

// Re-points the device to `user`, deactivates the anonymous identity it leaves
// behind (register answers login_required from now on, and the cleanup job can
// reclaim its workspace), and audits a change of holder.
async function repoint(client, req, user, d) {
  await client.query('UPDATE devices SET user_id = $1, last_seen_at = NOW() WHERE id = $2', [user.id, d.id]);
  if (d.holder_kind === 'device') {
    await client.query(`UPDATE users SET status = 'inactive' WHERE id = $1 AND auth_kind = 'device'`, [d.user_id]);
  }
  if (d.user_id !== user.id) {
    await logEvent({
      client, req,
      orgId: user.org_id, userId: user.id,
      eventType: 'device.claimed', resourceType: 'device', resourceId: d.id,
      details: { device_row_id: d.id, from_user_id: d.user_id },
    });
  }
  return { did: d.id, claimed: true, rotate: false };
}

// Password login: the device must exist and the presented token must hold it.
async function claimForLogin(client, req, user, { deviceId, proofSub }) {
  const d = await lockDevice(client, deviceId);
  if (!d) return refusal(404, 'device_not_found', 'Unknown device');
  if (d.revoked_at) return refusal(403, 'device_revoked', 'This device has been revoked');
  if (d.user_id !== proofSub) return refusal(403, 'device_not_held', 'The presented token does not hold this device');
  // Held by a different password user: never re-point; the extension rotates.
  if (d.holder_kind === 'password' && d.user_id !== user.id) return { did: null, claimed: false, rotate: true };
  return repoint(client, req, user, d);
}

// Enrolment: an unseen device is attributed directly. Taking a device from an
// anonymous identity still needs proof of possession: the enrolment key proves
// membership of an org, not possession of this browser, and without the proof
// a key holder could pull someone else's device into their org.
async function claimForEnrolment(client, req, user, { deviceId, proofSub, userAgent }) {
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [deviceId]);
  const d = await lockDevice(client, deviceId);
  if (!d) {
    const { rows: [row] } = await client.query(
      `INSERT INTO devices (device_id, user_id, user_agent) VALUES ($1, $2, $3) RETURNING id`,
      [deviceId, user.id, userAgent]
    );
    return { did: row.id, claimed: true, rotate: false };
  }
  if (d.revoked_at) return refusal(403, 'device_revoked', 'This device has been revoked');
  if (d.user_id === user.id) return repoint(client, req, user, d);
  if (d.holder_kind === 'password') return { did: null, claimed: false, rotate: true };
  if (!Number.isInteger(proofSub)) return refusal(400, 'device_token_required', 'The current device token is required to claim a device');
  if (d.user_id !== proofSub) return refusal(403, 'device_not_held', 'The presented token does not hold this device');
  return repoint(client, req, user, d);
}

module.exports = { claimForLogin, claimForEnrolment };
