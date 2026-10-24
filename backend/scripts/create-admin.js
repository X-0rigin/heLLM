// Bootstraps (or re-keys) an admin from the command line.
//
//   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='…' [ADMIN_ORG_NAME='Acme'] npm run create-admin
//
// New email  → organisation + admin user + default policy, in one transaction.
// Known admin → password reset to ADMIN_PASSWORD, console access restored, any
//              outstanding password-reset token revoked; the organisation is kept.
// Known non-admin → refused, unless ADMIN_PROMOTE=1 is set explicitly, because a
//              mistyped address would otherwise promote a customer's employee.
// Both inputs are required: there is no default password (ground rule 6).

require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('../src/db');
const { seedOrg } = require('../src/services/seedOrg');
const { emailProblem } = require('../src/services/validation');

const MIN_PASSWORD_LENGTH = 8;

async function createAdmin() {
  const email    = (process.env.ADMIN_EMAIL || '').toLowerCase().trim();
  const password = process.env.ADMIN_PASSWORD || '';
  const orgName  = (process.env.ADMIN_ORG_NAME || 'heLLM').trim();

  if (emailProblem(email)) {
    console.error('ADMIN_EMAIL is required and must be a valid, non-reserved email address.');
    process.exit(1);
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    console.error(`ADMIN_PASSWORD is required and must be at least ${MIN_PASSWORD_LENGTH} characters.`);
    process.exit(1);
  }

  const hash = await bcrypt.hash(password, 12);

  const result = await db.withTransaction(async (client) => {
    const existing = await client.query(
      `SELECT u.id, u.org_id, u.role, u.status, o.name AS org_name
         FROM users u
         LEFT JOIN organisations o ON o.id = u.org_id
        WHERE u.email = $1`,
      [email]
    );

    if (existing.rows.length > 0) {
      const user = existing.rows[0];
      if (user.role !== 'admin' && process.env.ADMIN_PROMOTE !== '1') {
        throw new Error(
          `${email} exists as role '${user.role}' in organisation ${user.org_id} (${user.org_name}). ` +
          'Refusing to promote. Set ADMIN_PROMOTE=1 to do this deliberately.'
        );
      }
      console.log(`Updating existing user ${user.id} (role ${user.role}, status ${user.status}) in organisation ${user.org_id} (${user.org_name}).`);
      await client.query(
        `UPDATE users
            SET password = $1, role = 'admin', can_access_console = true,
                status = 'active', password_needs_reset = false,
                password_reset_token = NULL, password_reset_expires = NULL
          WHERE id = $2`,
        [hash, user.id]
      );
      // Ensure a membership exists; never demote an existing owner.
      await client.query(
        `INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, 'admin')
         ON CONFLICT (user_id, org_id) DO UPDATE SET role = 'admin'
         WHERE memberships.role <> 'owner'`,
        [user.id, user.org_id]
      );
      return { created: false, userId: user.id, orgId: user.org_id };
    }

    const orgRes = await client.query(
      `INSERT INTO organisations (name, admin_email, subscription_status, plan, signup_source)
       VALUES ($1, $2, 'active', 'enterprise', 'invited')
       RETURNING id`,
      [orgName, email]
    );
    const orgId = orgRes.rows[0].id;

    const userRes = await client.query(
      `INSERT INTO users (email, password, role, status, can_access_console, password_needs_reset, activated_at, org_id)
       VALUES ($1, $2, 'admin', 'active', true, false, NOW(), $3)
       RETURNING id`,
      [email, hash, orgId]
    );

    await client.query(
      `INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, 'owner')`,
      [userRes.rows[0].id, orgId]
    );

    await seedOrg(orgId, { orgName, client });
    return { created: true, userId: userRes.rows[0].id, orgId };
  });

  console.log(result.created ? 'Admin created.' : 'Existing user updated to admin.');
  console.log('Email:          ', email);
  console.log('User id:        ', result.userId);
  console.log('Organisation id:', result.orgId);
}

createAdmin()
  .catch((err) => {
    console.error('create-admin failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => db.pool.end());
