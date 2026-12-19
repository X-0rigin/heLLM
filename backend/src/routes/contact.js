const express   = require('express');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const { sendContactMessage } = require('../services/email');

const router = express.Router();

// 5 submissions per hour per IP. Low ceiling because this is a marketing-site
// form — real humans don't fill it five times in an hour, bots do.
const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many messages from this IP. Please email support@hellm.io directly.' },
});

// POST /api/contact: public form submission. The message is stored first, so
// platform owners can read it in the console even if the notification email to
// CONTACT_INBOX_EMAIL (default support@hellm.io) fails.
router.post('/', contactLimiter, async (req, res) => {
  const { name, email, company, topic, message, website } = req.body || {};

  // Honeypot: a hidden form field bots happily fill and humans never see.
  // If it's set, silently 200 — don't tell the bot it failed.
  if (website) {
    return res.json({ success: true });
  }

  // Validation
  if (!name || !email || !topic || !message) {
    return res.status(400).json({ error: 'name, email, topic and message are all required' });
  }
  if (typeof name !== 'string' || typeof email !== 'string' ||
      typeof topic !== 'string' || typeof message !== 'string' ||
      (company !== undefined && typeof company !== 'string')) {
    return res.status(400).json({ error: 'Invalid input' });
  }

  // Length caps — keep payloads sane
  if (name.length > 200)     return res.status(400).json({ error: 'Name too long' });
  if (email.length > 254)    return res.status(400).json({ error: 'Email too long' });
  if (company && company.length > 200) return res.status(400).json({ error: 'Company too long' });
  if (topic.length > 80)     return res.status(400).json({ error: 'Topic too long' });
  if (message.length > 5000) return res.status(400).json({ error: 'Message too long' });
  if (message.trim().length < 10) {
    return res.status(400).json({ error: 'Message is too short — please tell us a bit more' });
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return res.status(400).json({ error: 'Invalid email format' });
  }

  // Whitelist topics to keep the subject line tidy and reject spam variations
  const validTopics = ['Sales / demo', 'Support', 'Partnership', 'Press / media', 'General'];
  if (!validTopics.includes(topic)) {
    return res.status(400).json({ error: 'Invalid topic' });
  }

  const entry = {
    name:    name.trim(),
    email:   email.toLowerCase().trim(),
    company: company ? company.trim() : null,
    topic,
    message: message.trim(),
  };

  try {
    await db.query(
      `INSERT INTO contact_messages (name, email, company, topic, message) VALUES ($1, $2, $3, $4, $5)`,
      [entry.name, entry.email, entry.company, entry.topic, entry.message]
    );
  } catch (err) {
    console.error('[contact] store failed:', err.message);
    return res.status(500).json({ error: 'Failed to send your message. Please email support@hellm.io directly.' });
  }

  // Stored, so a failed notification only delays the reply; it does not lose
  // the message.
  try {
    await sendContactMessage(entry);
  } catch (err) {
    console.error('[contact] notification email failed:', err.message);
  }
  res.json({ success: true });
});

module.exports = router;
