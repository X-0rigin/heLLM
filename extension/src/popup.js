var STORAGE_KEY = 'hellm_enabled';
var TOKEN_KEY   = 'hellm_token';
var API_BASE    = __API_BASE__;
var CONSOLE_URL = __CONSOLE_URL__;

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

async function validateToken(token) {
  try {
    var res = await fetch(API_BASE + '/auth/me', {
      headers: { Authorization: 'Bearer ' + token }
    });
    if (!res.ok) return null;
    var data = await res.json();
    return data.user;
  } catch (e) {
    return null;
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
      var res = await fetch(API_BASE + '/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email, password: password, source: 'extension' })
      });
      var data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Login failed');

      await chrome.storage.local.set({ hellm_token: data.token, hellm_user_email: email });
      chrome.runtime.sendMessage({ type: 'REFETCH_POLICY' });

      var user = await validateToken(data.token);
      initMain(user);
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
      var token = await getToken();
      var res = await fetch(API_BASE + '/auth/me', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token,
        },
        body: JSON.stringify({ current_password: cur, new_password: nw }),
      });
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
    await chrome.storage.local.remove([TOKEN_KEY, 'hellm_user_email', 'hellm_user_name', 'hellm_user_org']);
    showView('login');
    document.getElementById('login-email').value = '';
    document.getElementById('login-password').value = '';
    document.getElementById('login-error').textContent = '';
    document.getElementById('login-title').textContent = 'Sign in';
    document.getElementById('login-subtitle').textContent = 'Enter your credentials to continue';
  });
}

// ── Main view ─────────────────────────────────────────────────────────────────

async function initMain(user) {
  showView('main');

  var isAdmin = user && user.can_access_console;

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
    if (user.password_needs_reset) {
      document.getElementById('reset-banner').style.display = '';
      document.getElementById('reset-banner-change').addEventListener('click', function (e) {
        e.preventDefault();
        document.getElementById('change-pw-btn').click();
      });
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
  var token = await getToken();
  var authHeaders = token ? { Authorization: 'Bearer ' + token } : {};

  try {
    var res = await fetch(API_BASE + '/llms', { headers: authHeaders });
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

  // Fetch policy → rule count
  try {
    var stored = await chrome.storage.local.get('hellm_user_email');
    var policyUrl = stored.hellm_user_email
      ? API_BASE + '/policy?email=' + encodeURIComponent(stored.hellm_user_email)
      : API_BASE + '/policy';
    var res2 = await fetch(policyUrl, { headers: authHeaders });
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

  // Toggle listener (admin only)
  if (isAdmin) {
    toggle.addEventListener('change', function () {
      var en = toggle.checked;
      chrome.storage.sync.set({ hellm_enabled: en });
      updateStatusCard(en, llm, llmStatus);
      if (tab && tab.id) {
        chrome.tabs.sendMessage(tab.id, { type: 'SET_ENABLED', enabled: en }).catch(function () {});
      }
    });
  }

  // Open console button (admin only)
  document.getElementById('console-btn').addEventListener('click', function () {
    chrome.tabs.create({ url: CONSOLE_URL });
  });
}

// ── Init ──────────────────────────────────────────────────────────────────────

;(async function () {
  setupLogin();
  setupPasswordChange();
  setupSignOut();

  var token = await getToken();
  if (token) {
    var user = await validateToken(token);
    if (user) { initMain(user); return; }
    // Token invalid or expired — clear it
    await chrome.storage.local.remove(TOKEN_KEY);
  }

  showView('login');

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
    document.getElementById('login-title').textContent = 'Welcome back';
    document.getElementById('login-subtitle').textContent = email;
    document.getElementById('login-password').focus();
    if (source === 'auto') {
      document.getElementById('email-status').textContent = '\u2713 Auto-detected from Google';
    }
  }
})();
