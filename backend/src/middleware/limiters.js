const rateLimit = require('express-rate-limit');

// Per-identity write limiter for authenticated routes. Keyed on the user id from
// requireAuth (must run after it), so a flood from one identity, including a
// freely minted device identity, cannot exhaust the pool for everyone else.
function perUserWriteLimiter({ max, windowMs = 60 * 60 * 1000, what = 'requests' }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `user:${req.user ? req.user.id : 'anon'}`,
    message: { error: `Too many ${what}. Please try again later.`, code: 'rate_limited' },
  });
}

module.exports = { perUserWriteLimiter };
