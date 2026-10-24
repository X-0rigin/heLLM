// Audit writer (docs/SCHEMA-MAPPING.md §1.4). Metadata only: never conversation
// content, never the raw device_id.
//
// Two modes:
//   * with `client` (inside db.withTransaction): the row commits or rolls back
//     with the caller's writes. A failed insert fails the transaction, which is
//     the right outcome for a security product — no state change without its
//     audit row.
//   * without `client`: best-effort on the pool; a failure is logged and never
//     fails the caller's request.

const net = require('net');
const db = require('../db');

const INSERT_SQL = `
  INSERT INTO audit_logs
    (org_id, user_id, event_type, resource_type, resource_id, details, ip_address, user_agent)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`;

// ip_address is INET: an unparseable value would raise 22P02 and, inside the
// caller's transaction, fail the whole state change. Store only a clean IP.
function cleanIp(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  let ip = raw.trim();
  const zone = ip.indexOf('%');
  if (zone > 0) ip = ip.slice(0, zone);                      // IPv6 zone id
  const v4port = ip.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/); // some proxies append :port
  if (v4port) ip = v4port[1];
  return net.isIP(ip) ? ip : null;
}

function requestMeta(req) {
  const ip = cleanIp(req?.ip);
  const ua = (req?.headers?.['user-agent'] || '').slice(0, 500) || null;
  return { ip, ua };
}

async function logEvent({ client, orgId, userId, eventType, resourceType, resourceId, details, req }) {
  if (!Number.isInteger(orgId)) {
    throw new Error('logEvent: orgId is required (tenant-less events belong in the application log)');
  }
  if (typeof eventType !== 'string' || !eventType) {
    throw new Error('logEvent: eventType is required');
  }
  const { ip, ua } = requestMeta(req);
  const params = [
    orgId,
    userId ?? null,
    eventType,
    resourceType ?? null,
    resourceId == null ? null : String(resourceId),
    details == null ? null : JSON.stringify(details),
    ip,
    ua,
  ];

  if (client) {
    await client.query(INSERT_SQL, params);
    return;
  }
  try {
    await db.query(INSERT_SQL, params);
  } catch (err) {
    console.warn('[audit] write failed:', eventType, err.message);
  }
}

module.exports = { logEvent };
