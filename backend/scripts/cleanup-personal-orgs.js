// Reclaims personal workspaces nobody can reach any more
// (docs/SCHEMA-MAPPING.md §3.2 flow 6).
//
//   npm run cleanup-personal-orgs            # delete
//   npm run cleanup-personal-orgs -- --dry-run
//   PERSONAL_ORG_RETENTION_DAYS=30           # default
//
// A personal organisation is reclaimed when every member is a device identity
// that is either inactive (claimed away by a password user) or whose devices
// have all been re-pointed elsewhere, gone, or unseen for the retention window.
// Never-claimed spam registrations therefore age out; a live install is kept.
// Any personal org with a password member is skipped (should not exist).
//
// Per org, in one transaction: user-scoped rules (no FK), then the users
// (cascading memberships, devices, user_groups, conversations, messages;
// contexts/transfers/audit user_id → NULL), then the organisation (cascading
// rules, llms, settings, violations, groups, audit_logs, contexts, transfers).
// Deleting the org first is blocked by users.org_id ON DELETE RESTRICT, by design.

require('dotenv').config();
const db = require('../src/db');

const DRY_RUN = process.argv.includes('--dry-run');
const RETENTION_DAYS = Number(process.env.PERSONAL_ORG_RETENTION_DAYS || 30);

const CANDIDATES_SQL = `
  SELECT o.id, o.name
    FROM organisations o
   WHERE o.kind = 'personal'
     AND NOT EXISTS (
           SELECT 1 FROM users u
            WHERE u.org_id = o.id
              AND (
                u.auth_kind <> 'device'
                OR (
                  u.status = 'active'
                  AND EXISTS (
                    SELECT 1 FROM devices d
                     WHERE d.user_id = u.id
                       AND d.revoked_at IS NULL
                       AND d.last_seen_at > NOW() - ($1::int * INTERVAL '1 day')
                  )
                )
              )
         )
   ORDER BY o.id`;

async function reclaim(orgId) {
  return db.withTransaction(async (client) => {
    await client.query(`SELECT 1 FROM organisations WHERE id = $1 FOR UPDATE`, [orgId]);
    const rules = await client.query(`DELETE FROM rules WHERE org_id = $1 AND scope = 'user'`, [orgId]);
    const users = await client.query(`DELETE FROM users WHERE org_id = $1`, [orgId]);
    await client.query(`DELETE FROM organisations WHERE id = $1`, [orgId]);
    return { userRules: rules.rowCount, users: users.rowCount };
  });
}

async function main() {
  if (!Number.isInteger(RETENTION_DAYS) || RETENTION_DAYS < 1) {
    throw new Error('PERSONAL_ORG_RETENTION_DAYS must be a positive integer');
  }
  const { rows } = await db.query(CANDIDATES_SQL, [RETENTION_DAYS]);
  console.log(`${rows.length} personal organisation(s) eligible (retention ${RETENTION_DAYS} days)${DRY_RUN ? ' — dry run' : ''}`);
  let reclaimed = 0;
  for (const org of rows) {
    if (DRY_RUN) {
      console.log(`would reclaim org ${org.id} (${org.name})`);
      continue;
    }
    const r = await reclaim(org.id);
    reclaimed++;
    console.log(`reclaimed org ${org.id} (${org.name}): ${r.users} user(s), ${r.userRules} user-scoped rule(s)`);
  }
  console.log(`done: ${reclaimed} reclaimed`);
}

main()
  .catch((err) => {
    console.error('cleanup-personal-orgs failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => db.pool.end());
