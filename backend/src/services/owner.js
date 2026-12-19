// Platform owners: the people who run heLLM itself, as opposed to the admins
// of customer organisations. They are listed by email in PLATFORM_OWNER_EMAILS
// (comma-separated). Unset or empty means nobody, so the feature is off by
// default and a customer admin can never become an owner from inside the app.
function ownerEmails() {
  return (process.env.PLATFORM_OWNER_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

// req.user comes from requireAuth, which loads email and status from the
// database on every request, so this never trusts a token claim. Only an
// active, password-authenticated console user qualifies: an anonymous device
// or an enrolled browser session never does.
function isPlatformOwner(user) {
  if (!user || user.status !== 'active' || user.auth_kind !== 'password' || !user.can_access_console) return false;
  return ownerEmails().includes(String(user.email || '').toLowerCase());
}

// Route gate. Answers 404, not 403, so the endpoint's existence is not
// revealed to anyone who is not an owner.
function requireOwner(req, res, next) {
  if (!isPlatformOwner(req.user)) return res.status(404).json({ error: 'Not found', code: 'not_found' });
  next();
}

module.exports = { isPlatformOwner, requireOwner };
