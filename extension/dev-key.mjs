// Public key that gives unpacked dev builds a stable extension ID, so managed
// policy can be addressed to that ID (docs/LOCAL-MANAGED-TESTING.md).
// Public only: the private half was discarded, and nothing is signed with it.
// Injected by build.mjs in dev mode only. Production builds leave it out so the
// Web Store assigns the real ID.
import { createHash } from 'node:crypto'

export const DEV_PUBLIC_KEY = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqWW/8kahMLQgKO9z6z9JydnMm4BHgf/MfEtgOB9c+CAuL5sW2feIE4gIBMbbNh2nd6gSwRSFRaQHN/L4yNC1nLv7N03SsH5qsRr+o6ksLu/Tx6T/LZ+UsZDVJrnIREGJ0sQTIHSHjfWXnVAO0lIOz1fXw6eZ0i5I1nbQwt7+BddZCcUylnOf7LoxHEEXptuEnpPzfKAxb3bAoet5dSBorf+Z3TVTHk+YMDH1WmKgI9RP8ANQJ+Wx8HPMjDQ6/6r5USsjj2CIFhfFhrTgGD+TpxJF8p1nI3JbaBR5cEnyeXJkSfwrlZb27RF0UsAhwYIP0KBop1y8q/Ay2KDhxzceKwIDAQAB'

// Chrome's rule: first 16 bytes of SHA-256 of the DER key, hex digits mapped to a-p.
export function extensionIdFromKey(base64Key) {
  return createHash('sha256').update(Buffer.from(base64Key, 'base64')).digest('hex').slice(0, 32)
    .replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + parseInt(c, 16)))
}
