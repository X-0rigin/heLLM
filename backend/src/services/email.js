const { Resend } = require('resend');

const apiKey = process.env.RESEND_API_KEY;
const resend = apiKey ? new Resend(apiKey) : null;
const FROM = process.env.RESEND_FROM_EMAIL || 'onboarding@hellm.io';

// Console address used in links. Production unless overridden for local testing.
const CONSOLE_URL = (process.env.CONSOLE_URL || 'https://app.hellm.io').replace(/\/$/, '');

// The one escaper for every value placed into email HTML (CLAUDE.md rule 9).
function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function requireResend() {
  if (!resend) throw new Error('Email service not configured (RESEND_API_KEY missing)');
  return resend;
}

async function sendInviteEmail({ email, name, tempPassword, orgName }) {
  const firstName = esc(name ? name.split(' ')[0] : '');

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <title>Welcome to heLLM</title>
    </head>
    <body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
                 background:#f8fafc;margin:0;padding:40px 20px;">
      <div style="max-width:560px;margin:0 auto;background:#fff;
                  border-radius:12px;padding:40px;
                  box-shadow:0 4px 20px rgba(0,0,0,0.06);">

        <div style="font-family:Georgia,serif;font-size:32px;
                    font-weight:700;color:#0a0d12;margin-bottom:8px;">
          ST<span style="color:#16a34a;">Y</span>X
        </div>
        <div style="color:#6b7280;font-size:13px;
                    letter-spacing:0.08em;text-transform:uppercase;
                    margin-bottom:32px;">
          by heLLM
        </div>

        <h1 style="font-size:24px;color:#0a0d12;margin-bottom:16px;">
          Welcome${firstName ? ' ' + firstName : ''}
        </h1>

        <p style="color:#374151;line-height:1.6;margin-bottom:24px;">
          ${orgName ? '<strong>' + esc(orgName) + '</strong>' : 'Your organisation'}
          has added you to heLLM &mdash; an enterprise security tool that
          protects you when using AI tools like ChatGPT, Claude and Gemini.
        </p>

        <div style="background:#f0fdf4;border-left:3px solid #16a34a;
                    padding:16px 20px;border-radius:6px;margin-bottom:24px;">
          <div style="color:#15803d;font-weight:600;font-size:14px;
                      margin-bottom:4px;">
            Your login credentials
          </div>
          <div style="font-family:Menlo,Monaco,monospace;font-size:13px;
                      color:#0a0d12;line-height:1.8;">
            Email: ${esc(email)}<br>
            Password: <strong>${esc(tempPassword)}</strong>
          </div>
        </div>

        <h3 style="font-size:16px;color:#0a0d12;margin-bottom:12px;">
          Setup &mdash; 3 simple steps
        </h3>

        <ol style="color:#374151;line-height:1.8;padding-left:20px;
                   margin-bottom:24px;">
          <li>
            Install heLLM Guard from the
            <a href="https://chrome.google.com/webstore"
               style="color:#16a34a;">Chrome Web Store</a>
          </li>
          <li>Click the heLLM Guard icon in your toolbar</li>
          <li>Log in with the credentials above</li>
        </ol>

        <div style="text-align:center;margin:32px 0;">
          <a href="https://chrome.google.com/webstore"
             style="display:inline-block;background:#16a34a;
                    color:white;padding:14px 32px;border-radius:8px;
                    text-decoration:none;font-weight:600;">
            Install heLLM Guard &rarr;
          </a>
        </div>

        <div style="border-top:1px solid #e5e7eb;padding-top:24px;
                    margin-top:32px;color:#6b7280;font-size:13px;
                    line-height:1.6;">
          <p style="margin:0 0 8px;">
            <strong>Important:</strong> Change your password on
            first login via the extension.
          </p>
          <p style="margin:0;">
            Questions? Reply to this email or contact
            <a href="mailto:support@hellm.io"
               style="color:#16a34a;">support@hellm.io</a>
          </p>
        </div>

        <div style="text-align:center;margin-top:32px;
                    color:#9ca3af;font-size:12px;">
          &copy; 2026 heLLM &middot;
          <a href="https://hellm.io/privacy"
             style="color:#9ca3af;">Privacy Policy</a>
        </div>
      </div>
    </body>
    </html>
  `;

  return requireResend().emails.send({
    from: FROM,
    to: email,
    subject: `Welcome to heLLM${orgName ? ' — ' + orgName : ''}`,
    html,
  });
}

async function sendPasswordResetEmail({ email, name, resetToken }) {
  const resetUrl = `${CONSOLE_URL}/reset-password?token=${encodeURIComponent(resetToken)}`;
  const firstName = esc(name ? name.split(' ')[0] : '');

  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="UTF-8"><title>Reset Password</title></head>
    <body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
                 background:#f8fafc;margin:0;padding:40px 20px;">
      <div style="max-width:560px;margin:0 auto;background:#fff;
                  border-radius:12px;padding:40px;
                  box-shadow:0 4px 20px rgba(0,0,0,0.06);">

        <div style="font-family:Georgia,serif;font-size:32px;
                    font-weight:700;color:#0a0d12;margin-bottom:32px;">
          ST<span style="color:#16a34a;">Y</span>X
        </div>

        <h1 style="font-size:24px;color:#0a0d12;margin-bottom:16px;">
          Password reset request
        </h1>

        <p style="color:#374151;line-height:1.6;margin-bottom:24px;">
          Hi${firstName ? ' ' + firstName : ''},<br><br>
          We received a request to reset your heLLM password.
          Click the button below to set a new password.
          This link will expire in 1 hour.
        </p>

        <div style="text-align:center;margin:32px 0;">
          <a href="${resetUrl}"
             style="display:inline-block;background:#16a34a;
                    color:white;padding:14px 32px;border-radius:8px;
                    text-decoration:none;font-weight:600;">
            Reset Password &rarr;
          </a>
        </div>

        <p style="color:#6b7280;font-size:13px;
                  line-height:1.6;margin-top:24px;">
          If you didn&rsquo;t request this, you can safely ignore this email.
          Your password will remain unchanged.
        </p>

        <p style="color:#9ca3af;font-size:12px;margin-top:32px;
                  word-break:break-all;">
          Or copy this link: ${resetUrl}
        </p>
      </div>
    </body>
    </html>
  `;

  return requireResend().emails.send({
    from: FROM,
    to: email,
    subject: 'Reset your heLLM password',
    html,
  });
}

async function sendWelcomeEmail({ email, name, company }) {
  const firstName = esc(name ? name.split(' ')[0] : '');

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <title>Welcome to heLLM</title>
    </head>
    <body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
                 background:#f8fafc;margin:0;padding:40px 20px;">
      <div style="max-width:560px;margin:0 auto;background:#fff;
                  border-radius:12px;padding:40px;
                  box-shadow:0 4px 20px rgba(0,0,0,0.06);">

        <div style="font-family:Georgia,serif;font-size:32px;
                    font-weight:700;color:#0a0d12;margin-bottom:8px;">
          ST<span style="color:#16a34a;">Y</span>X
        </div>
        <div style="color:#6b7280;font-size:13px;
                    letter-spacing:0.08em;text-transform:uppercase;
                    margin-bottom:32px;">
          by heLLM
        </div>

        <h1 style="font-size:24px;color:#0a0d12;margin-bottom:16px;">
          Welcome${firstName ? ' ' + firstName : ''}
        </h1>

        <p style="color:#374151;line-height:1.6;margin-bottom:24px;">
          Your heLLM account for <strong>${esc(company)}</strong> is ready.
        </p>

        <h3 style="font-size:16px;color:#0a0d12;margin-bottom:12px;">
          Get started in 3 steps
        </h3>

        <ol style="color:#374151;line-height:1.8;padding-left:20px;
                   margin-bottom:24px;">
          <li>
            <strong>Set up your security rules</strong> in the
            heLLM Console at <a href="https://app.hellm.io"
            style="color:#16a34a;">app.hellm.io</a>
          </li>
          <li>
            <strong>Install heLLM Guard</strong> from the
            <a href="https://chromewebstore.google.com/detail/styx-guard-%E2%80%94-enterprise-a/bbgkljcnehfmdfihfpahfinmpennkilc"
            style="color:#16a34a;">Chrome Web Store</a>
          </li>
          <li>
            <strong>Invite your team members</strong> from
            Console &rarr; Users
          </li>
        </ol>

        <div style="text-align:center;margin:32px 0;">
          <a href="https://app.hellm.io"
             style="display:inline-block;background:#16a34a;
                    color:white;padding:14px 32px;border-radius:8px;
                    text-decoration:none;font-weight:600;">
            Open heLLM Console &rarr;
          </a>
        </div>

        <div style="background:#f0fdf4;border-left:3px solid #16a34a;
                    padding:16px 20px;border-radius:6px;margin-bottom:24px;">
          <div style="color:#15803d;font-weight:600;font-size:14px;
                      margin-bottom:4px;">
            What&rsquo;s included
          </div>
          <ul style="color:#374151;font-size:13px;margin:8px 0 0;
                     padding-left:20px;line-height:1.6;">
            <li>Up to 25 users</li>
            <li>All AI platforms supported</li>
            <li>All enforcement modes</li>
            <li>Full Console access</li>
            <li>Direct founder support</li>
          </ul>
        </div>

        <div style="border-top:1px solid #e5e7eb;padding-top:24px;
                    margin-top:32px;color:#6b7280;font-size:13px;
                    line-height:1.6;">
          Questions? Just reply to this email or contact
          <a href="mailto:support@hellm.io"
             style="color:#16a34a;">support@hellm.io</a>
        </div>

        <div style="text-align:center;margin-top:32px;
                    color:#9ca3af;font-size:12px;">
          &copy; 2026 heLLM &middot;
          <a href="https://hellm.io/privacy"
             style="color:#9ca3af;">Privacy Policy</a>
        </div>
      </div>
    </body>
    </html>
  `;

  return requireResend().emails.send({
    from: FROM,
    to: email,
    subject: 'Welcome to heLLM',
    html,
  });
}

// Inbound contact-form message. Goes to support@hellm.io (or whatever
// CONTACT_INBOX_EMAIL is set to). Reply-To is the sender's address so the
// support team can hit "Reply" and respond directly to them.
async function sendContactMessage({ name, email, company, topic, message }) {
  const inbox = process.env.CONTACT_INBOX_EMAIL || 'support@hellm.io';


  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="UTF-8"><title>New contact form message</title></head>
    <body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
                 background:#f8fafc;margin:0;padding:32px 20px;">
      <div style="max-width:560px;margin:0 auto;background:#fff;
                  border-radius:12px;padding:32px;
                  box-shadow:0 4px 20px rgba(0,0,0,0.06);">

        <div style="font-family:Georgia,serif;font-size:22px;font-weight:700;
                    color:#0a0d12;margin-bottom:6px;">
          ST<span style="color:#16a34a;">Y</span>X
        </div>
        <div style="color:#6b7280;font-size:12px;letter-spacing:0.08em;
                    text-transform:uppercase;margin-bottom:24px;">
          New contact form message
        </div>

        <table style="width:100%;border-collapse:collapse;font-size:14px;
                      color:#0a0d12;margin-bottom:20px;">
          <tr>
            <td style="padding:8px 0;width:90px;color:#6b7280;font-size:12px;
                       text-transform:uppercase;letter-spacing:0.06em;
                       vertical-align:top;">From</td>
            <td style="padding:8px 0;"><strong>${esc(name)}</strong> &lt;${esc(email)}&gt;</td>
          </tr>
          ${company ? `<tr>
            <td style="padding:8px 0;width:90px;color:#6b7280;font-size:12px;
                       text-transform:uppercase;letter-spacing:0.06em;
                       vertical-align:top;">Company</td>
            <td style="padding:8px 0;">${esc(company)}</td>
          </tr>` : ''}
          <tr>
            <td style="padding:8px 0;width:90px;color:#6b7280;font-size:12px;
                       text-transform:uppercase;letter-spacing:0.06em;
                       vertical-align:top;">Topic</td>
            <td style="padding:8px 0;">${esc(topic)}</td>
          </tr>
        </table>

        <div style="border-top:1px solid #e5e7eb;padding-top:20px;
                    color:#374151;line-height:1.6;white-space:pre-wrap;
                    font-size:14px;">${esc(message)}</div>

        <div style="border-top:1px solid #e5e7eb;padding-top:16px;
                    margin-top:24px;color:#9ca3af;font-size:12px;">
          Hit reply to respond directly to ${esc(name)}.
        </div>
      </div>
    </body>
    </html>
  `;

  return requireResend().emails.send({
    from: FROM,
    to: inbox,
    replyTo: email,
    subject: `[Contact · ${topic}] ${name}${company ? ' · ' + company : ''}`,
    html,
  });
}

const ALERT_VERB = { hard_block: 'Blocked', warn: 'Warned', redact: 'Redacted', silent_log: 'Logged' };

// Violation alert. Deliberately carries no captured text: snippets can hold the
// very secret the rule caught, so the admin opens the console to see it.
async function sendViolationAlert({ to, orgName, violationId, action, ruleLabel, userEmail, userName, llm, at, heldBack = 0 }) {
  const verb = ALERT_VERB[action] || action;
  const link = `${CONSOLE_URL}/violations?id=${encodeURIComponent(violationId)}`;
  const who = userName ? `${userName} (${userEmail})` : (userEmail || 'Unknown user');
  const rows = [
    ['Action', verb],
    ['Rule', ruleLabel || 'Not linked to a rule'],
    ['User', who],
    ['AI tool', llm],
    ['Time', new Date(at).toUTCString()],
  ].map(([k, v]) => `<tr><td style="padding:6px 16px 6px 0;color:#66706B;">${esc(k)}</td><td style="padding:6px 0;color:#15201A;">${esc(v)}</td></tr>`).join('');
  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${esc(verb)} by heLLM</title></head>
  <body style="margin:0;padding:24px;background:#F4F6F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:14px;color:#15201A;">
    <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E6E3;border-radius:12px;padding:24px;">
      <p style="margin:0 0 4px;font-size:12px;color:#66706B;">${esc(orgName || 'heLLM')}</p>
      <h1 style="margin:0 0 16px;font-size:18px;">${esc(verb)}: a message matched a data rule</h1>
      <table style="border-collapse:collapse;font-size:14px;">${rows}</table>
      ${heldBack > 0 ? `<p style="margin:16px 0 0;color:#66706B;">Plus ${esc(heldBack)} more like this since the last alert. Alerts are limited to one every 10 minutes.</p>` : ''}
      <p style="margin:20px 0 0;"><a href="${esc(link)}" style="display:inline-block;background:#15201A;color:#FFFFFF;text-decoration:none;padding:10px 16px;border-radius:8px;">Review in heLLM</a></p>
      <p style="margin:16px 0 0;font-size:12px;color:#8A938E;">The matched text is not included in this email. Change alert settings in heLLM under Settings, Notifications.</p>
    </div>
  </body></html>`;
  return requireResend().emails.send({
    from: FROM,
    to,
    subject: `[heLLM] ${verb}: ${ruleLabel || 'violation'} on ${llm}`,
    html,
  });
}

// A new temporary password set by a workspace admin.
async function sendAdminPasswordResetEmail({ email, name, tempPassword, orgName }) {
  const firstName = esc(name ? name.split(' ')[0] : '');
  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Your heLLM password was reset</title></head>
  <body style="margin:0;padding:24px;background:#F4F6F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:14px;color:#15201A;">
    <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E6E3;border-radius:12px;padding:24px;">
      <p style="margin:0 0 4px;font-size:12px;color:#66706B;">${esc(orgName || 'heLLM')}</p>
      <h1 style="margin:0 0 16px;font-size:18px;">Your password was reset</h1>
      <p style="margin:0 0 12px;">Hi${firstName ? ' ' + firstName : ''}, an administrator of your workspace set a new temporary password for your heLLM account.</p>
      <p style="margin:0 0 4px;color:#66706B;">Email: ${esc(email)}</p>
      <p style="margin:0 0 16px;color:#66706B;">Temporary password: <strong style="color:#15201A;font-family:'JetBrains Mono',ui-monospace,monospace;">${esc(tempPassword)}</strong></p>
      <p style="margin:0 0 16px;">Sign in to the heLLM Guard extension with it. You will be asked to choose a new password.</p>
      <p style="margin:0;font-size:12px;color:#8A938E;">If you did not expect this, contact your workspace administrator.</p>
    </div>
  </body></html>`;
  return requireResend().emails.send({ from: FROM, to: email, subject: 'Your heLLM password was reset', html });
}

module.exports = {
  esc,
  sendAdminPasswordResetEmail,
  sendViolationAlert,
  sendInviteEmail,
  sendPasswordResetEmail,
  sendWelcomeEmail,
  sendContactMessage,
};
