const crypto = require('crypto');

const KEY_PREFIX = 'hellm_ek_';

function generateKey() {
  return KEY_PREFIX + crypto.randomBytes(32).toString('hex');
}

function hashKey(plaintext) {
  return crypto.createHash('sha256').update(plaintext).digest('hex');
}

module.exports = { generateKey, hashKey };
