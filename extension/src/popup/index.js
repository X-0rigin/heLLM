import { API_BASE as DEFAULT_API_BASE, CONSOLE_URL } from '../lib/config.js';
import { getApiBase, getEnrolmentKey } from '../lib/managed.js';
import { platformFromUrl } from '../lib/config.js';
import { carryBlockedReason } from '../lib/carry.js';
import { SOURCE_LABELS } from '../lib/adapters/index.js';
import { KEYS } from '../lib/storage.js';
import { buildLoginRequest, applyLoginResponse, signOut } from '../lib/session.js';

var API_BASE    = DEFAULT_API_BASE;
var STORAGE_KEY = 'hellm_enabled';
var TOKEN_KEY   = KEYS.TOKEN;

var LLM_MAP = {
  'claude.ai':             { name: 'Claude',     favicon: 'https://claude.ai/favicon.ico' },
  'chatgpt.com':           { name: 'ChatGPT',    favicon: 'https://chatgpt.com/favicon.ico' },
  'gemini.google.com':     { name: 'Gemini',     favicon: 'https://www.gstatic.com/images/branding/product/1x/googleg_32dp.png' },
  'copilot.microsoft.com': { name: 'Copilot',    favicon: 'https://copilot.microsoft.com/favicon.ico' },
  'chat.deepseek.com':     { name: 'DeepSeek',   favicon: 'https://chat.deepseek.com/favicon.ico' },
  'perplexity.ai':         { name: 'Perplexity', favicon: 'https://perplexity.ai/favicon.ico' },
};

function detectLLM(url) {
  if (!url) return null;
  for (var domain in LLM_MAP) {
    if (url.includes(domain)) return { domain: domain, name: LLM_MAP[domain].name, favicon: LLM_MAP[domain].favicon };
  }
  return null;
}

function applyStatus(card, label, desc, cls, labelText, descText) {
  card.className    = 'status-card ' + cls;
  label.textContent = labelText;
  desc.textContent  = descText;
}

function updateStatusCard(enabled, llm, llmStatus) {
  var card  = document.getElementById('status-card');
  var label = document.getElementById('status-label');
  var desc  = document.getElementById('status-desc');

  if (!enabled) {
    applyStatus(card, label, desc, 'disabled', 'Disabled', 'Protection is turned off');
    return;
  }
  if (!llm) {
    applyStatus(card, label, desc, 'protected', 'Protected', 'Monitoring for LLM activity');
    return;
  }
  if (llmStatus === 'blocked') {
    applyStatus(card, label, desc, 'blocked',   'Blocked',   llm.name + ' is blocked by policy');
  } else if (llmStatus === 'warn') {
    applyStatus(card, label, desc, 'warning',   'Warning',   llm.name + ' requires caution');
  } else {
    applyStatus(card, label, desc, 'protected', 'Protected', llm.name + ' is monitored');
  }
}

function showToast(msg) {
  var el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(function () { el.classList.remove('show'); }, 2000);
}

// ── Auth helpers ──────────────────────────────────────────────────────────────

function showView(id) {
  document.getElementById('login-view').style.display  = id === 'login' ? '' : 'none';
  document.getElementById('main-view').style.display   = id === 'main'  ? '' : 'none';
  var signupSection = document.getElementById('signup-section');
  if (signupSection) signupSection.style.display = id === 'login' ? '' : 'none';
}

async function getToken() {
  var data = await chrome.storage.local.get(TOKEN_KEY);
  return data[TOKEN_KEY] || null;
}

function isAuthFailure(status) {
  return status === 401 || status === 403;
}

// A 401/403 anywhere means the session is over: drop the token (background.js does
// the same for its own calls) and remember why, so the login screen can say so.
async function clearSession(status, context) {
  await chrome.storage.local.remove([TOKEN_KEY, 'hellm_user_name', 'hellm_user_org']);
  if (status) {
    await chrome.storage.local.set({ hellm_auth_error: { status: status, context: context, at: Date.now() } });
  }
}

// Logged-out state. Explains a server-side sign-out when one was recorded.
async function showLoggedOut() {
  showView('login');
  document.getElementById('login-password').value = '';
  document.getElementById('login-error').textContent = '';

  var stored = await chrome.storage.local.get('hellm_auth_error');
  var authError = stored.hellm_auth_error || null;
  var titleEl = document.getElementById('login-title');
  var subEl   = document.getElementById('login-subtitle');
  if (authError && authError.status === 403) {
    titleEl.textContent = 'Signed out';
    subEl.textContent   = 'Your access was revoked or your account is inactive. Contact your administrator.';
  } else if (authError) {
    titleEl.textContent = 'Session expired';
    subEl.textContent   = 'Sign in again to keep protection in sync.';
  } else {
    titleEl.textContent = 'Sign in';
    subEl.textContent   = 'Enter your credentials to continue';
  }
}

// Authenticated request from the popup. On 401/403 it ends the session, switches to
// the logged-out view and returns null; callers stop rendering the main view.
async function authedFetch(path, opts) {
  var token = await getToken();
  if (!token) {
    // background.js may have ended the session while the popup was open
    await showLoggedOut();
    return null;
  }
  var options = Object.assign({}, opts || {});
  options.headers = Object.assign({}, options.headers || {}, { Authorization: 'Bearer ' + token });
  var res = await fetch(API_BASE + path, options);
  if (isAuthFailure(res.status) && await recoverEnrolled()) {
    return authedFetch(path, opts);
  }
  if (isAuthFailure(res.status)) {
    await clearSession(res.status, path);
    await showLoggedOut();
    return null;
  }
  return res;
}

// Resolves to { user } on success, { authFailed: true, status } on 401/403, and
// { unreachable: true } when the API cannot be reached or errors. Only the auth
// failure ends the session: an outage must not log the employee out.
// An expired enrolled session renews through the background, never via login.
async function recoverEnrolled() {
  var stored = await chrome.storage.local.get(KEYS.AUTH_KIND);
  if (stored[KEYS.AUTH_KIND] !== 'enrolled') return false;
  var r = await chrome.runtime.sendMessage({ type: 'ENROL_NOW', force: true }).catch(function () { return null; });
  return !!r && r.status === 'enrolled';
}

async function validateToken(token) {
  try {
    var res = await fetch(API_BASE + '/auth/me', {
      headers: { Authorization: 'Bearer ' + token }
    });
    if (isAuthFailure(res.status)) return { authFailed: true, status: res.status };
    if (!res.ok) return { unreachable: true };
    var data = await res.json();
    return { user: data.user };
  } catch (e) {
    return { unreachable: true };
  }
}

// ── Login form ────────────────────────────────────────────────────────────────

function setupLogin() {
  var emailEl = document.getElementById('login-email');
  var passEl  = document.getElementById('login-password');
  var btn     = document.getElementById('login-btn');
  var errEl   = document.getElementById('login-error');

  async function doLogin() {
    var email    = emailEl.value.trim();
    var password = passEl.value;
    if (!email || !password) { errEl.textContent = 'Enter email and password'; return; }

    btn.disabled = true;
    btn.textContent = 'Signing in\u2026';
    errEl.textContent = '';

    try {
      // The login also claims this install's device: the request carries the
      // device_id and the current token as proof of possession (lib/session.js).
      var reqSpec = await buildLoginRequest({ email: email, password: password });
      var res = await fetch(API_BASE + '/auth/login', {
        method: 'POST',
        headers: reqSpec.headers,
        body: JSON.stringify(reqSpec.body)
      });
      var data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Login failed');

      // Password token replaces the device token; a refused claim rotates the
      // device id so this browser becomes a fresh anonymous device later.
      await applyLoginResponse(data, { email: email });
      chrome.runtime.sendMessage({ type: 'REFETCH_POLICY' });

      var check = await validateToken(data.token);
      if (check.authFailed) {
        await clearSession(check.status, '/auth/me');
        throw new Error('Signed in, but the server rejected the session. Contact your administrator.');
      }
      initMain(check.user || null);
    } catch (e) {
      errEl.textContent = e.message;
      btn.disabled = false;
      btn.textContent = 'Sign In';
    }
  }

  btn.addEventListener('click', doLogin);
  passEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') doLogin(); });
  emailEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') passEl.focus(); });

  // Forgot password link
  document.getElementById('forgot-link').addEventListener('click', function (e) {
    e.preventDefault();
    chrome.tabs.create({ url: CONSOLE_URL + '/forgot-password' });
  });
}

// ── Password change ──────────────────────────────────────────────────────────

function setupPasswordChange() {
  var section  = document.getElementById('pw-change-section');
  var curEl    = document.getElementById('pw-current');
  var newEl    = document.getElementById('pw-new');
  var confEl   = document.getElementById('pw-confirm');
  var errEl    = document.getElementById('pw-error');
  var saveBtn  = document.getElementById('pw-save');
  var cancelBtn = document.getElementById('pw-cancel');
  var openBtn  = document.getElementById('change-pw-btn');

  openBtn.addEventListener('click', function () {
    section.style.display = '';
    curEl.value = '';
    newEl.value = '';
    confEl.value = '';
    errEl.textContent = '';
    curEl.focus();
  });

  cancelBtn.addEventListener('click', function () {
    section.style.display = 'none';
  });

  saveBtn.addEventListener('click', async function () {
    errEl.textContent = '';
    var cur  = curEl.value;
    var nw   = newEl.value;
    var conf = confEl.value;

    if (!cur) { errEl.textContent = 'Enter current password'; return; }
    if (nw.length < 8) { errEl.textContent = 'New password must be at least 8 characters'; return; }
    if (nw !== conf) { errEl.textContent = 'Passwords do not match'; return; }

    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving\u2026';

    try {
      var res = await authedFetch('/auth/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_password: cur, new_password: nw }),
      });
      if (!res) return; // session ended; logged-out view is already showing
      var data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update password');

      section.style.display = 'none';
      document.getElementById('reset-banner').style.display = 'none';
      showToast('Password updated successfully');
    } catch (e) {
      errEl.textContent = e.message;
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save';
    }
  });
}

// ── Sign out ─────────────────────────────────────────────────────────────────

function setupSignOut() {
  document.getElementById('signout-btn').addEventListener('click', async function () {
    // Clears the session and rotates the device id (flow 4); the background
    // registers the browser as a new anonymous device on its next sync.
    await signOut();
    chrome.runtime.sendMessage({ type: 'REFETCH_POLICY' });
    await showLoggedOut();
    document.getElementById('login-email').value = '';
  });
}

// ── Main view ─────────────────────────────────────────────────────────────────

// ── Carry ─────────────────────────────────────────────────────────────────────
// One button per other platform when the active tab is a supported chat.
async function setupCarry(tab) {
  var section = document.getElementById('carry-section');
  var targetsEl = document.getElementById('carry-targets');
  var statusEl = document.getElementById('carry-status');
  var source = platformFromUrl(tab && tab.url);
  if (!source) { section.style.display = 'none'; return; }
  section.style.display = '';
  targetsEl.replaceChildren();
  statusEl.textContent = '';

  var stored = await chrome.storage.local.get(KEYS.CARRY);
  var blocked = carryBlockedReason(stored[KEYS.CARRY]);
  if (blocked) { statusEl.textContent = blocked; return; }

  Object.keys(SOURCE_LABELS).filter(function (p) { return p !== source; }).forEach(function (target) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'carry-btn';
    btn.textContent = SOURCE_LABELS[target];
    btn.addEventListener('click', async function () {
      targetsEl.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
      statusEl.textContent = 'Capturing the conversation…';
      var r = await chrome.runtime.sendMessage({
        type: 'TRANSFER_REQUEST', capture: true, target_platforms: [target], source_tab_id: tab.id,
      }).catch(function (e) { return { ok: false, error: e.message }; });
      if (r && r.ok) {
        statusEl.textContent = 'Opening ' + SOURCE_LABELS[target] + '. Review the pasted context, then send it yourself.';
      } else {
        statusEl.textContent = (r && (r.results && r.results[0] && r.results[0].error || r.error)) || 'Carry failed.';
        targetsEl.querySelectorAll('button').forEach(function (b) { b.disabled = false; });
      }
    });
    targetsEl.appendChild(btn);
  });
}

async function initMain(user) {
  showView('main');

  var isAdmin = user && user.can_access_console;
  var isEnrolled = !!user && user.auth_kind === 'enrolled';

  // A managed session has no password to change and cannot sign out.
  document.getElementById('signout-btn').style.display = isEnrolled ? 'none' : '';
  document.getElementById('change-pw-btn').style.display = isEnrolled ? 'none' : '';
  document.getElementById('user-managed').style.display = isEnrolled ? '' : 'none';

  // Populate user info
  if (user) {
    document.getElementById('user-avatar').textContent       = (user.name || user.email || '?')[0].toUpperCase();
    document.getElementById('user-name').textContent         = user.name || user.email;
    document.getElementById('user-email-display').textContent = user.email;
    await chrome.storage.local.set({ hellm_user_email: user.email, hellm_user_name: user.name || null });

    // Org name
    var orgEl = document.getElementById('user-org');
    if (user.org_name) {
      orgEl.textContent = user.org_name;
      await chrome.storage.local.set({ hellm_user_org: user.org_name });
    } else {
      orgEl.style.display = 'none';
    }

    // Show password reset banner if needed
    if (user.password_needs_reset && !isEnrolled) {
      document.getElementById('reset-banner').style.display = '';
      // onclick (not addEventListener): initMain re-runs after sign-out/sign-in in the
      // same popup, and property assignment replaces the handler instead of stacking.
      document.getElementById('reset-banner-change').onclick = function (e) {
        e.preventDefault();
        document.getElementById('change-pw-btn').click();
      };
    }
  }

  // Role-based UI: admin gets toggle + console button
  if (isAdmin) {
    document.getElementById('toggle-wrap').style.display = '';
    document.getElementById('console-btn').style.display = '';
  } else {
    // Non-admin: always protected, no toggle
    document.getElementById('toggle-wrap').style.display = 'none';
    document.getElementById('console-btn').style.display = 'none';
  }

  var toggle   = document.getElementById('toggle');
  var llmPill  = document.getElementById('llm-pill');
  var llmLabel = document.getElementById('llm-label');
  var ruleEl   = document.getElementById('rule-count');
  var llmCountEl = document.getElementById('llm-count');

  // Load stored state — non-admins always enabled
  var enabled = true;
  if (isAdmin) {
    var synced = await chrome.storage.sync.get({ hellm_enabled: true });
    enabled = synced[STORAGE_KEY];
    toggle.checked = enabled;
  } else {
    await chrome.storage.sync.set({ hellm_enabled: true });
  }

  // Detect LLM from active tab
  var tabs   = await chrome.tabs.query({ active: true, currentWindow: true });
  var tab    = tabs[0] || null;
  var tabUrl = tab ? tab.url || '' : '';
  var llm    = detectLLM(tabUrl);
  setupCarry(tab).catch(function () {});

  if (llm) {
    llmLabel.textContent = llm.name;
    var img = document.createElement('img');
    img.className = 'llm-favicon';
    img.src = llm.favicon;
    img.alt = '';
    img.addEventListener('error', function () { img.remove(); });
    llmPill.insertBefore(img, llmLabel);
  } else {
    llmLabel.textContent = 'No LLM detected';
    llmLabel.style.color = '#334155';
  }

  // Fetch LLM status from backend
  var llmStatus = 'allowed';

  try {
    var res = await authedFetch('/llms');
    if (!res) return; // session ended mid-render; logged-out view is showing
    if (res.ok) {
      var data = await res.json();
      var llmList = data.llms || [];
      llmCountEl.textContent = llmList.length;
      if (llm && llmList.length) {
        var match = llmList.find(function (l) {
          return l.domain === llm.domain || llm.domain.includes(l.domain);
        });
        if (match) llmStatus = match.status;
      }
    }
  } catch (_) {}

  // Fetch policy → rule count (identity comes from the token server-side)
  try {
    var res2 = await authedFetch('/policy');
    if (!res2) return;
    if (res2.ok) {
      var data2 = await res2.json();
      ruleEl.textContent = data2.rules ? data2.rules.length : '\u2014';
    }
  } catch (_) {
    ruleEl.textContent = '\u2014';
  }

  // Render status card
  updateStatusCard(enabled, llm, llmStatus);

  // For non-admins, override desc to show admin-managed message
  if (!isAdmin) {
    var descEl = document.getElementById('status-desc');
    if (descEl.textContent === 'Monitoring for LLM activity') {
      descEl.textContent = 'Managed by your admin';
    }
  }

  // Toggle listener (admin only). Property assignment so re-running initMain
  // replaces the handler rather than adding a second one.
  toggle.onchange = isAdmin ? function () {
    var en = toggle.checked;
    chrome.storage.sync.set({ hellm_enabled: en });
    updateStatusCard(en, llm, llmStatus);
    if (tab && tab.id) {
      chrome.tabs.sendMessage(tab.id, { type: 'SET_ENABLED', enabled: en }).catch(function () {});
    }
  } : null;

  // Open console button (admin only)
  document.getElementById('console-btn').onclick = function () {
    chrome.tabs.create({ url: CONSOLE_URL });
  };
}

// ── Init ──────────────────────────────────────────────────────────────────────

;(async function () {
  setupLogin();
  setupPasswordChange();
  setupSignOut();

  API_BASE = await getApiBase();

  var token = await getToken();
  // Managed profile with no session yet: enrol now rather than show a login.
  if (!token && await getEnrolmentKey()) {
    await chrome.runtime.sendMessage({ type: 'ENROL_NOW' }).catch(function () {});
    token = await getToken();
  }
  var kindStore = await chrome.storage.local.get(KEYS.AUTH_KIND);
  var isDevice = token && kindStore[KEYS.AUTH_KIND] === 'device';
  if (token && !isDevice) {
    var check = await validateToken(token);
    if (check.authFailed && await recoverEnrolled()) {
      token = await getToken();
      check = await validateToken(token);
    }
    if (check.user) { initMain(check.user); return; }
    if (check.authFailed) {
      await clearSession(check.status, '/auth/me');
    }
    // Unreachable: keep the token so background.js keeps enforcing last-known-good,
    // and show the login screen with an explanation.
  }

  await showLoggedOut();
  if (isDevice) {
    document.getElementById('login-title').textContent = 'Protected';
    document.getElementById('login-subtitle').textContent =
      'Personal protection is active on this device. Sign in to join your organisation.';
  } else if (token && check && check.unreachable) {
    document.getElementById('login-subtitle').textContent =
      'Cannot reach heLLM right now. Protection continues with the last synced policy.';
  }

  // Pre-fill email — check storage first (background.js may have auto-detected),
  // then fall back to chrome.identity directly
  var stored = await chrome.storage.local.get(['hellm_user_email', 'hellm_email_source']);
  var email  = stored.hellm_user_email || null;
  var source = stored.hellm_email_source || null;

  if (!email) {
    try {
      var info = await chrome.identity.getProfileUserInfo({ accountStatus: 'ANY' });
      if (info && info.email) {
        email  = info.email;
        source = 'auto';
        await chrome.storage.local.set({
          hellm_user_email:   email,
          hellm_user_id:      info.id,
          hellm_email_source: 'auto',
        });
      }
    } catch (_) {}
  }

  if (email) {
    document.getElementById('login-email').value = email;
    var storedErr = await chrome.storage.local.get('hellm_auth_error');
    if (!storedErr.hellm_auth_error && !isDevice && !(token && check && check.unreachable)) {
      document.getElementById('login-title').textContent = 'Welcome back';
      document.getElementById('login-subtitle').textContent = email;
    }
    document.getElementById('login-password').focus();
    if (source === 'auto') {
      document.getElementById('email-status').textContent = '\u2713 Auto-detected from Google';
    }
  }
})();
