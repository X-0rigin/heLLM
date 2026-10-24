// Service worker — handles API calls on behalf of content scripts to avoid CORS issues.
console.log('[heLLM background] Service worker started.');

const API_BASE    = __API_BASE__;
const CONSOLE_URL = __CONSOLE_URL__;

// ── Chrome identity — auto-detect employee email ─────────────────────────────

async function autoSetUserEmail() {
  const stored = await chrome.storage.local.get('hellm_user_email');
  if (stored.hellm_user_email) return stored.hellm_user_email;

  try {
    const info = await chrome.identity.getProfileUserInfo({ accountStatus: 'ANY' });
    if (info && info.email) {
      await chrome.storage.local.set({
        hellm_user_email:  info.email,
        hellm_user_id:     info.id,
        hellm_email_source: 'auto',
      });
      console.log('[heLLM background] Auto-detected email:', info.email);
      return info.email;
    }
  } catch (e) {
    console.warn('[heLLM background] identity.getProfileUserInfo failed:', e.message);
  }
  return null;
}

// ── Auth helper ──────────────────────────────────────────────────────────────
async function getAuthHeaders() {
  const { hellm_token } = await chrome.storage.local.get('hellm_token');
  if (!hellm_token) return {};
  return { Authorization: 'Bearer ' + hellm_token };
}

// Any 401 or 403 from the backend means this token no longer identifies a user the
// server will serve (expired, revoked, deactivated, insufficient role). Drop it so
// policy sync and violation reporting stop until the employee signs in again, and
// leave a marker so the popup can say why it is showing the login screen.
// The cached policy is NOT cleared: enforcement stays on last-known-good (rule 7).
function isAuthFailure(status) {
  return status === 401 || status === 403;
}

async function handleAuthFailure(status, context) {
  console.warn(`[heLLM background] ${context} returned ${status} — signing out.`);
  await chrome.storage.local.remove(['hellm_token', 'hellm_user_name', 'hellm_user_org']);
  await chrome.storage.local.set({ hellm_auth_error: { status, context, at: Date.now() } });
}

// ── Fetch and store policy ────────────────────────────────────────────────────
async function fetchAndStorePolicy() {
  try {
    const headers = await getAuthHeaders();

    // No token → not authenticated. Do NOT wipe the last-known-good policy;
    // the popup login flow sets a token and the next sync refreshes it.
    if (!headers.Authorization) {
      console.warn('[heLLM background] No auth token — skipping policy sync (keeping last-known-good).');
      return;
    }

    // Org/identity are derived from the token server-side; no email param needed.
    const response = await fetch(`${API_BASE}/policy`, { headers });

    if (isAuthFailure(response.status)) {
      await handleAuthFailure(response.status, 'Policy sync');
      return;
    }

    // Any other non-2xx is a FAILED sync. Keep the last-known-good policy rather
    // than overwriting enforcement with an empty/error payload (a security-gating
    // response must never silently degrade to "allow everything").
    if (!response.ok) {
      console.warn('[heLLM background] Policy sync failed:', response.status, '— keeping last-known-good.');
      return;
    }

    const data = await response.json();

    await chrome.storage.local.set({
      hellm_rules:     data.rules || [],
      hellm_llms:      data.llms  || [],
      hellm_last_sync: Date.now()
    });

    console.log('[heLLM background] Policy synced — rules:', data.rules?.length);
  } catch (e) {
    console.error('[heLLM background] Policy fetch error:', e);
  }
}

// ── Report violation ──────────────────────────────────────────────────────────
async function reportViolation(payload) {
  const [headers, stored] = await Promise.all([
    getAuthHeaders(),
    chrome.storage.local.get(['hellm_user_email', 'hellm_user_name']),
  ]);

  const body = {
    keyword:           payload.keyword,
    action:            payload.action,
    rule_type:         payload.rule_type         || 'keyword',
    url:               payload.url               || null,
    snippet:           payload.snippet           || null,
    original_snippet:  payload.original_snippet  || null,
    redacted_snippet:  payload.redacted_snippet  || null,
    timestamp:         payload.timestamp         || null,
    user_email:        payload.user_email        || stored.hellm_user_email || null,
    user_name:         payload.user_name         || stored.hellm_user_name  || null,
  };

  // /api/violations now requires auth and derives the reporter + org from the token.
  // Without a token the POST would 401 and the audit event would be lost silently,
  // so skip and let the popup prompt re-authentication instead of firing blind.
  if (!headers.Authorization) {
    console.warn('[heLLM background] No auth token — violation not reported (login required).');
    return;
  }

  console.log('[heLLM background] Reporting violation:', body.keyword,
    '| user:', body.user_email || 'anonymous');

  try {
    const res = await fetch(`${API_BASE}/violations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(body),
    });
    if (isAuthFailure(res.status)) {
      await handleAuthFailure(res.status, 'Violation report');
    } else if (!res.ok) {
      console.warn('[heLLM background] Violation report failed:', res.status);
    }
  } catch (e) {
    console.error('[heLLM background] Violation report error:', e);
  }
}

// ── Desktop notifications ─────────────────────────────────────────────────────

const LLM_NAMES = {
  'claude.ai': 'Claude', 'chatgpt.com': 'ChatGPT',
  'gemini.google.com': 'Gemini', 'copilot.microsoft.com': 'Copilot',
  'chat.deepseek.com': 'DeepSeek', 'perplexity.ai': 'Perplexity',
};

function llmFromUrl(url) {
  if (!url) return 'an AI tool';
  for (const [domain, name] of Object.entries(LLM_NAMES)) {
    if (url.includes(domain)) return name;
  }
  return 'an AI tool';
}

async function showViolationNotification(payload) {
  const action  = payload.action || 'silent_log';
  if (action === 'silent_log') return;

  // Check user preference
  const { hellm_notifications_enabled } = await chrome.storage.local.get('hellm_notifications_enabled');
  if (hellm_notifications_enabled === false) return;

  const keyword = payload.keyword || 'sensitive content';
  const site    = llmFromUrl(payload.url);
  let title, message;

  switch (action) {
    case 'hard_block':
      title   = '\uD83D\uDEAB heLLM blocked sensitive content';
      message = `Blocked "${keyword}" on ${site}.\nMessage was prevented from sending.`;
      break;
    case 'warn':
      title   = '\u26A0\uFE0F heLLM warning';
      message = `"${keyword}" detected on ${site}.\nReview before sending.`;
      break;
    case 'redact':
      title   = '\u2588\u2588\u2588\u2588 heLLM redacted content';
      message = `Sensitive data was redacted before sending to ${site}.`;
      break;
    default:
      return;
  }

  chrome.notifications.create('hellm-' + Date.now(), {
    type:    'basic',
    iconUrl: 'icons/icon-128.png',
    title,
    message,
    priority: action === 'hard_block' ? 2 : 1,
    requireInteraction: false,
    silent: false,
  });
}

// Click notification → open violations page in console
chrome.notifications.onClicked.addListener((notifId) => {
  chrome.tabs.create({ url: CONSOLE_URL + '/violations' });
  chrome.notifications.clear(notifId);
});

// ── Find LLM matching a URL ───────────────────────────────────────────────────
function matchLlm(url, llms) {
  if (!url || !Array.isArray(llms)) return null;
  return llms.find(l => url.includes(l.domain)) || null;
}

// ── Message router ────────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'GET_POLICY') {
    console.log('[heLLM background] GET_POLICY requested.');
    chrome.storage.local.get(['hellm_rules', 'hellm_llms'], (data) => {
      console.log('[heLLM background] GET_POLICY → ok, rules:', data.hellm_rules?.length);
      sendResponse(data);
    });
    return true;
  }

  if (msg.type === 'REPORT_VIOLATION') {
    console.log('[heLLM background] REPORT_VIOLATION:', msg.payload?.keyword, msg.payload?.action);
    showViolationNotification(msg.payload).catch(console.warn);
    reportViolation(msg.payload)
      .then(() => sendResponse({ ok: true }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === 'GET_LLM_STATUS') {
    console.log('[heLLM background] GET_LLM_STATUS for:', msg.url);
    chrome.storage.local.get(['hellm_llms'], ({ hellm_llms }) => {
      const llm = matchLlm(msg.url, hellm_llms || []);
      console.log('[heLLM background] GET_LLM_STATUS →', llm ? `${llm.name} (${llm.status})` : 'no match');
      sendResponse({ ok: true, llm: llm || null });
    });
    return true;
  }

  if (msg.type === 'REFETCH_POLICY') {
    console.log('[heLLM background] REFETCH_POLICY requested.');
    fetchAndStorePolicy()
      .then(() => sendResponse({ ok: true }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});

// ── Tab navigation — enforce LLM block/redirect policy ───────────────────────
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !tab.url) return;

  const { hellm_enabled: enabled } = await chrome.storage.sync.get({ hellm_enabled: true });
  if (!enabled) return;

  const { hellm_llms } = await chrome.storage.local.get(['hellm_llms']);
  const llm = matchLlm(tab.url, hellm_llms || []);
  if (!llm || llm.status !== 'blocked') return;

  console.log(`[heLLM background] Tab ${tabId} navigated to blocked LLM: ${llm.name}. Action: ${llm.action_on_block}`);

  if (llm.action_on_block === 'redirect' && llm.redirect_to) {
    console.log(`[heLLM background] Redirecting tab ${tabId} to: ${llm.redirect_to}`);
    chrome.tabs.update(tabId, { url: llm.redirect_to });
  } else {
    const logoUrl = chrome.runtime.getURL('hellm-logo.png');
    chrome.scripting.executeScript({
      target: { tabId },
      func: (llmName, logoUrl) => {
        if (document.getElementById('hellm-block-overlay')) return;
        const overlay = document.createElement('div');
        overlay.id = 'hellm-block-overlay';
        overlay.style.cssText = [
          'position:fixed', 'inset:0', 'z-index:2147483647',
          'background:#0f1117', 'display:flex', 'flex-direction:column',
          'align-items:center', 'justify-content:center',
          'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
          'color:#f9fafb', 'text-align:center', 'padding:40px',
        ].join(';');
        overlay.innerHTML = `
          <img src="${logoUrl}" alt="heLLM" style="width:56px;height:21px;border-radius:9px;background:#fff;padding:9px;margin-bottom:24px;" onerror="this.style.display='none'"/>
          <div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#6b7280;font-weight:600;margin-bottom:10px;">heLLM Guard</div>
          <div id="hellm-block-title" style="font-size:28px;font-weight:700;margin-bottom:12px;color:#f9fafb;"></div>
          <div style="font-size:14px;color:#6b7280;max-width:380px;line-height:1.6;margin-bottom:32px;">
            Access to this AI tool has been restricted by your organisation's security policy.
          </div>
          <div style="display:flex;gap:12px;">
            <button onclick="history.back()" style="padding:10px 24px;border-radius:8px;border:1px solid #374151;background:transparent;color:#9ca3af;font-size:13px;font-weight:500;cursor:pointer;">Go Back</button>
          </div>
        `;
        // llmName comes from server policy data — assign as TEXT, never HTML,
        // so a crafted LLM name cannot become stored XSS in the employee's page.
        overlay.querySelector('#hellm-block-title').textContent = llmName + ' is blocked';
        document.documentElement.appendChild(overlay);
      },
      args: [llm.name, logoUrl],
    }).catch(err => console.warn('[heLLM background] executeScript failed:', err.message));
  }
});

// ── Context menu — right-click scan ──────────────────────────────────────────

function isRegexPattern(keyword) {
  return /[\\^$.|?*+()[\]{}]/.test(keyword);
}

function scanText(text, rules) {
  const matches = [];
  for (const rule of rules) {
    try {
      const pattern = isRegexPattern(rule.keyword)
        ? new RegExp(rule.keyword, 'gi')
        : new RegExp(rule.keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');

      const found = text.match(pattern);
      if (found && found.length > 0) {
        matches.push({
          rule:     { keyword: rule.keyword, action: rule.action, label: rule.label || rule.keyword },
          count:    found.length,
          examples: found.slice(0, 3),
        });
      }
    } catch (e) {
      console.warn('[heLLM] Regex error for rule:', rule.keyword, e.message);
    }
  }
  return matches;
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'hellm-scan') return;
  const selectedText = info.selectionText;
  if (!selectedText) return;

  const { hellm_rules } = await chrome.storage.local.get('hellm_rules');
  const matches = scanText(selectedText, hellm_rules || []);

  chrome.tabs.sendMessage(tab.id, {
    type:    'SHOW_SCAN_RESULTS',
    payload: { text: selectedText, matches },
  }).catch(err => console.warn('[heLLM] sendMessage failed:', err.message));
});

// ── Periodic sync via alarms ──────────────────────────────────────────────────
chrome.runtime.onInstalled.addListener(async () => {
  console.log('[heLLM background] Extension installed.');
  await autoSetUserEmail();
  fetchAndStorePolicy().catch(console.warn);
  chrome.alarms.create('hellm_policy_sync', { periodInMinutes: 1 });
  chrome.contextMenus.create({
    id:       'hellm-scan',
    title:    'Scan with heLLM Guard',
    contexts: ['selection'],
  });
});

chrome.runtime.onStartup.addListener(async () => {
  console.log('[heLLM background] Extension startup.');
  await autoSetUserEmail();
  fetchAndStorePolicy().catch(console.warn);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'hellm_policy_sync') {
    console.log('[heLLM background] Alarm fired — refreshing policy.');
    fetchAndStorePolicy().catch(console.warn);
  }
});

// Fetch immediately on service worker activation
fetchAndStorePolicy().catch(console.warn);
