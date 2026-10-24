// Boot: validate configuration, prove the database answers, then listen.
// `npm run migrate` already ran. Checks live in services/boot.js (tested).
require('dotenv').config();
const { checkJwtSecret, checkDatabase } = require('./services/boot');

async function main() {
  const secret = checkJwtSecret(process.env.JWT_SECRET);
  if (!secret.ok) {
    console.error('[boot]', secret.error);
    process.exit(1);
  }
  if (secret.warning) console.warn('[boot]', secret.warning);

  const db = require('./db');
  const database = await checkDatabase(db);
  if (!database.ok) {
    console.error('[boot]', database.error);
    process.exit(1);
  }
  console.log('[boot] database reachable');

  const app  = require('./app');
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`heLLM backend running on http://localhost:${PORT}`);
  });
}

main().catch((err) => {
  console.error('[boot] fatal:', err.message);
  process.exit(1);
});
