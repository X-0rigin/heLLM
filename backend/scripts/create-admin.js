require('dotenv').config();
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production'
    ? { rejectUnauthorized: false }
    : false,
});

async function createAdmin() {
  const email = process.env.ADMIN_EMAIL || 'admin@hellm.io';
  const password = process.env.ADMIN_PASSWORD || 'Admin@2026!';

  const hash = await bcrypt.hash(password, 10);

  // Create org first
  const org = await pool.query(`
    INSERT INTO organisations (name, admin_email)
    VALUES ('heLLM', $1)
    ON CONFLICT (admin_email) DO UPDATE
    SET name = EXCLUDED.name
    RETURNING id
  `, [email]);

  const orgId = org.rows[0].id;
  console.log('Organisation id:', orgId);

  // Create admin user
  await pool.query(`
    INSERT INTO users (email, password, role)
    VALUES ($1, $2, 'admin')
    ON CONFLICT (email) DO UPDATE
    SET password = EXCLUDED.password
  `, [email, hash]);

  console.log('Admin created successfully!');
  console.log('Email:', email);
  console.log('Password:', password);

  await pool.end();
}

createAdmin().catch(console.error);
