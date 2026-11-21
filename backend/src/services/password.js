// One place for password hashing and generated passwords (CLAUDE.md rules 8, 13).
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const BCRYPT_COST = 12;

function hashPassword(plain) {
  return bcrypt.hash(plain, BCRYPT_COST);
}

// Temporary password for an invitation: 14 characters from an alphabet without
// look-alikes (0/O, 1/l/I), chosen with the CSPRNG.
const TEMP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
function tempPassword(length = 14) {
  let out = '';
  for (let i = 0; i < length; i++) out += TEMP_ALPHABET[crypto.randomInt(TEMP_ALPHABET.length)];
  return out;
}

// Compared against when an email is unknown, so a failed login costs the same
// bcrypt work whether or not the account exists.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), BCRYPT_COST);

module.exports = { BCRYPT_COST, hashPassword, tempPassword, DUMMY_HASH };
