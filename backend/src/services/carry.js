// Carry access: who may use the conversation-transfer feature.
//
// Resolution order (docs: the org row, then group membership, then the user):
//   device identity on a personal workspace     → enabled, source 'personal'
//   no carry_access row                          → personal org: enabled 'default'
//                                                  team org: disabled
//   row.enabled = false                          → disabled
//   scope 'all'                                  → enabled, source 'org'
//   scope 'groups' and user is in a listed group → enabled, source 'group'
//   scope 'users'  and user is listed            → enabled, source 'user'
//   otherwise                                    → disabled, source 'not_targeted'
//
// The result is a plain { enabled, source } so routes and /api/policy can hand
// it straight to clients.

const db = require('../db');

const SCOPES = ['all', 'groups', 'users'];

const RESOLVE_SQL = `
  SELECT ca.enabled, ca.scope,
         EXISTS (SELECT 1 FROM carry_access_targets t
                  WHERE t.org_id = $1 AND t.target_type = 'user' AND t.target_id = $2) AS user_target,
         EXISTS (SELECT 1 FROM carry_access_targets t
                   JOIN user_groups ug ON ug.group_id = t.target_id
                  WHERE t.org_id = $1 AND t.target_type = 'group' AND ug.user_id = $2) AS group_target
    FROM carry_access ca
   WHERE ca.org_id = $1`;

function decide(row, { orgKind, userTarget, groupTarget }) {
  if (!row) {
    return orgKind === 'personal'
      ? { enabled: true, source: 'default' }
      : { enabled: false, source: 'disabled' };
  }
  if (!row.enabled) return { enabled: false, source: 'disabled' };
  if (row.scope === 'all') return { enabled: true, source: 'org' };
  if (row.scope === 'groups') return groupTarget ? { enabled: true, source: 'group' } : { enabled: false, source: 'not_targeted' };
  if (row.scope === 'users') return userTarget ? { enabled: true, source: 'user' } : { enabled: false, source: 'not_targeted' };
  return { enabled: false, source: 'disabled' };
}

// user: req.user ({ id, org_id, auth_kind, org_kind }). `client` optional.
async function canCarry(user, { client } = {}) {
  if (!user || !user.org_id) return { enabled: false, source: 'disabled' };
  if (user.auth_kind === 'device' && user.org_kind === 'personal') {
    return { enabled: true, source: 'personal' };
  }
  const q = client ? client.query.bind(client) : db.query;
  const { rows: [row] } = await q(RESOLVE_SQL, [user.org_id, user.id]);
  return decide(row ?? null, { orgKind: user.org_kind, userTarget: !!row?.user_target, groupTarget: !!row?.group_target });
}

// Admin view: the org row, its targets (with names), and every active human
// member resolved with the reason.
async function getConfig(orgId, { client } = {}) {
  const q = client ? client.query.bind(client) : db.query;
  const [{ rows: [row] }, { rows: groups }, { rows: users }, { rows: members }, { rows: [org] }] = await Promise.all([
    q(`SELECT ca.enabled, ca.scope, ca.updated_at, ca.updated_by, u.email AS updated_by_email, u.name AS updated_by_name
         FROM carry_access ca LEFT JOIN users u ON u.id = ca.updated_by WHERE ca.org_id = $1`, [orgId]),
    q(`SELECT g.id, g.name, g.color FROM carry_access_targets t JOIN groups g ON g.id = t.target_id AND g.org_id = $1
        WHERE t.org_id = $1 AND t.target_type = 'group' ORDER BY g.name`, [orgId]),
    q(`SELECT u.id, u.email, u.name FROM carry_access_targets t JOIN users u ON u.id = t.target_id AND u.org_id = $1
        WHERE t.org_id = $1 AND t.target_type = 'user' ORDER BY u.email`, [orgId]),
    q(`SELECT u.id, u.email, u.name, COALESCE(m.role, u.role) AS role,
              EXISTS (SELECT 1 FROM carry_access_targets t WHERE t.org_id = $1 AND t.target_type = 'user' AND t.target_id = u.id) AS user_target,
              COALESCE((SELECT array_agg(g.name ORDER BY g.name)
                          FROM carry_access_targets t
                          JOIN user_groups ug ON ug.group_id = t.target_id AND ug.user_id = u.id
                          JOIN groups g ON g.id = t.target_id
                         WHERE t.org_id = $1 AND t.target_type = 'group'), '{}') AS via_groups,
              COALESCE((SELECT array_agg(ug.group_id ORDER BY ug.group_id)
                          FROM user_groups ug JOIN groups g ON g.id = ug.group_id AND g.org_id = $1
                         WHERE ug.user_id = u.id), '{}') AS group_ids
         FROM users u
         LEFT JOIN memberships m ON m.user_id = u.id AND m.org_id = u.org_id
        WHERE u.org_id = $1 AND u.status = 'active' AND u.auth_kind = 'password'
        ORDER BY u.email`, [orgId]),
    q(`SELECT kind FROM organisations WHERE id = $1`, [orgId]),
  ]);

  const orgKind = org?.kind ?? 'team';
  const resolved = members.map((u) => {
    const d = decide(row ?? null, { orgKind, userTarget: u.user_target, groupTarget: u.via_groups.length > 0 });
    // group_ids lets the console preview unsaved scope changes; the server's
    // enabled/source stay authoritative.
    return { id: u.id, email: u.email, name: u.name, role: u.role, enabled: d.enabled, source: d.source, via_groups: d.source === 'group' ? u.via_groups : [], group_ids: u.group_ids };
  });

  return {
    enabled: row ? row.enabled : orgKind === 'personal',
    scope: row ? row.scope : 'all',
    updated_at: row?.updated_at ?? null,
    updated_by: row?.updated_by ? { id: row.updated_by, email: row.updated_by_email, name: row.updated_by_name } : null,
    targets: { groups, users },
    resolved,
  };
}

// Returns null when valid, else a message.
function configProblem({ enabled, scope, group_ids, user_ids }) {
  if (typeof enabled !== 'boolean') return 'enabled must be a boolean';
  if (!SCOPES.includes(scope)) return `scope must be one of: ${SCOPES.join(', ')}`;
  for (const [k, v] of [['group_ids', group_ids], ['user_ids', user_ids]]) {
    if (v === undefined) continue;
    if (!Array.isArray(v) || v.length > 1000) return `${k} must be an array of at most 1000 ids`;
    if (!v.every((x) => Number.isInteger(x) && x > 0)) return `${k} must contain positive integers`;
  }
  return null;
}

// Replaces the org's configuration atomically on the given transaction client.
// Throws { status: 400, message } when a target does not belong to the org.
async function replaceConfig(client, orgId, actorId, { enabled, scope, group_ids = [], user_ids = [] }) {
  const groupIds = [...new Set(group_ids)];
  const userIds = [...new Set(user_ids)];

  if (groupIds.length) {
    const { rows } = await client.query(`SELECT id FROM groups WHERE org_id = $1 AND id = ANY($2::int[])`, [orgId, groupIds]);
    if (rows.length !== groupIds.length) {
      const err = new Error('One or more groups do not belong to this organisation'); err.status = 400; throw err;
    }
  }
  if (userIds.length) {
    const { rows } = await client.query(
      `SELECT id FROM users WHERE org_id = $1 AND auth_kind = 'password' AND id = ANY($2::int[])`, [orgId, userIds]
    );
    if (rows.length !== userIds.length) {
      const err = new Error('One or more users do not belong to this organisation'); err.status = 400; throw err;
    }
  }

  await client.query(
    `INSERT INTO carry_access (org_id, enabled, scope, updated_by, updated_at)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (org_id) DO UPDATE SET enabled = EXCLUDED.enabled, scope = EXCLUDED.scope,
       updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [orgId, enabled, scope, actorId]
  );
  await client.query(`DELETE FROM carry_access_targets WHERE org_id = $1`, [orgId]);
  for (const id of groupIds) {
    await client.query(`INSERT INTO carry_access_targets (org_id, target_type, target_id) VALUES ($1, 'group', $2)`, [orgId, id]);
  }
  for (const id of userIds) {
    await client.query(`INSERT INTO carry_access_targets (org_id, target_type, target_id) VALUES ($1, 'user', $2)`, [orgId, id]);
  }
}

module.exports = { canCarry, getConfig, replaceConfig, configProblem, SCOPES };
