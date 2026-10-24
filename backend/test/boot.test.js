const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkJwtSecret, checkDatabase } = require('../src/services/boot');

test('checkJwtSecret refuses missing and placeholder values', () => {
  for (const v of [undefined, '', 'change_this_to_a_long_random_secret_min_32_chars', 'replace_me', 'your_secret_here', 'secret', 'password', 'XXX']) {
    assert.equal(checkJwtSecret(v).ok, false, JSON.stringify(v));
  }
});

test('checkJwtSecret warns under 32 characters and accepts longer values', () => {
  const short = checkJwtSecret('a'.repeat(31));
  assert.equal(short.ok, true);
  assert.match(short.warning, /31 characters/);
  const long = checkJwtSecret('a'.repeat(32));
  assert.deepEqual(long, { ok: true });
  // a real secret that merely contains a placeholder word is fine
  assert.equal(checkJwtSecret('secretive-and-long-enough-value-123456').ok, true);
});

test('checkDatabase reports success and failure without throwing', async () => {
  assert.deepEqual(await checkDatabase({ query: async () => ({}) }), { ok: true });
  const r = await checkDatabase({ query: async () => { throw new Error('nope'); } });
  assert.equal(r.ok, false);
  assert.match(r.error, /nope/);
});
