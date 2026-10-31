// Service worker — handles API calls on behalf of content scripts to avoid CORS issues.
console.log('[heLLM background] Service worker started.');

import { CONSOLE_URL, TARGET_URLS, READY_TIMEOUT_MS, INJECT_TIMEOUT_MS, SAFE_PASTE_LIMIT_CHARS, platformFromUrl } from '../lib/config.js';
import { MSG } from '../lib/messages.js';
import { KEYS } from '../lib/storage.js';
import { ensureRegistered, RegisterError } from '../lib/device.js';
import { authedFetch, createContext, createTransfer, BackendError } from '../lib/api.js';
import { buildEnvelope } from '../lib/envelope.js';
import { filterBySelected } from '../lib/filter.js';
import { getAdapter, SOURCE_LABELS } from '../lib/adapters/index.js';
import { estimateTokens, getBudgetStatus, TARGET_CONTEXT } from '../lib/token-budget.js';
import { checkTransfer, scanText as scanWithRules } from '../lib/transfer-policy.js';
import { carryBlockedReason } from '../lib/carry.js';
import { ensureEnrolled } from '../lib/enrol.js';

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

// ── Session bootstrap ────────────────────────────────────────────────────────
// First run with no hellm_token: register this install as an anonymous device
// and keep the device token (docs/SCHEMA-MAPPING.md §3.2 flow 1). An existing
// token (device or password) is kept. lib/api.authedFetch renews device tokens
// on 401 and ends the session on anything terminal, recording the reason for
// the popup. The cached policy is never cleared: enforcement stays on
// last-known-good (ground rule 7).
async function bootRegister(reason) {
  try {
    await ensureRegistered();
    console.log(`[heLLM background] session ready (${reason})`);
  } catch (err) {
    // login_required: this device is claimed by an org user who must sign in.
    // device_blocked / 403: terminal until the id rotates (sign-out does that).
    // 503/429: transient; the next sync retries.
    console.warn(`[heLLM background] device registration skipped at ${reason}: ${err.message}`);
  }
}

// A managed browser enrols; anything else keeps the device flow.
const ENROL_RETRY_ALARM = 'hellm_enrol_retry';

async function runEnrolment(opts) {
  const r = await ensureEnrolled(opts);
  if (r.status === 'retry') chrome.alarms.create(ENROL_RETRY_ALARM, { delayInMinutes: r.delayMinutes });
  else if (r.status === 'enrolled') chrome.alarms.clear(ENROL_RETRY_ALARM);
  if (r.status !== 'no_key') console.log(`[heLLM background] enrolment: ${r.status}${r.code ? ` (${r.code})` : ''}`);
  return r;
}

async function bootSession(reason) {
  const r = await runEnrolment({ reset: true });
  if (r.status === 'no_key') await bootRegister(reason);
}

// A key pushed or rotated while the browser is running.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'managed') {
    bootSession('policy change').then(() => fetchAndStorePolicy()).catch(console.warn);
  }
});

// ── Fetch and store policy ────────────────────────────────────────────────────
async function fetchAndStorePolicy() {
  try {
    const data = await authedFetch('/policy');
    await chrome.storage.local.set({
      [KEYS.RULES]:     data.rules || [],
      [KEYS.LLMS]:      data.llms  || [],
      // Carry enablement travels with the policy; absent → the transfer
      // dispatcher fails closed.
      [KEYS.CARRY]:     data.carry ?? { enabled: false, source: 'disabled' },
      [KEYS.LAST_SYNC]: Date.now(),
    });
    console.log('[heLLM background] Policy synced — rules:', data.rules?.length);
  } catch (e) {
    // Any failure is a FAILED sync: keep the last-known-good policy rather than
    // overwriting enforcement with an empty payload. A dead session has already
    // been ended by authedFetch/ensureRegistered.
    if (e instanceof BackendError || e instanceof RegisterError) {
      console.warn('[heLLM background] Policy sync failed:', e.message, '— keeping last-known-good.');
    } else {
      console.error('[heLLM background] Policy fetch error:', e);
    }
  }
}

// ── Report violation ──────────────────────────────────────────────────────────
async function reportViolation(payload) {
  const stored = await chrome.storage.local.get([KEYS.USER_EMAIL, KEYS.USER_NAME]);

  const body = {
    keyword:           payload.keyword,
    action:            payload.action,
    rule_type:         payload.rule_type         || 'keyword',
    url:               payload.url               || null,
    snippet:           payload.snippet           || null,
    original_snippet:  payload.original_snippet  || null,
    redacted_snippet:  payload.redacted_snippet  || null,
    timestamp:         payload.timestamp         || null,
    user_email:        payload.user_email        || stored[KEYS.USER_EMAIL] || null,
    user_name:         payload.user_name         || stored[KEYS.USER_NAME]  || null,
  };

  console.log('[heLLM background] Reporting violation:', body.keyword, '| user:', body.user_email || 'anonymous');

  try {
    // The reporter and org come from the token server-side. With no session,
    // authedFetch registers the device first (personal workspace) rather than
    // firing blind or dropping the event.
    await authedFetch('/violations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (e) {
    console.warn('[heLLM background] Violation report failed:', e.message);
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
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // ── Transfer flow (ported from Bearer; no UI yet, see TRANSFER_REQUEST) ──
  if (msg.type === MSG.CAPTURE_REQUEST) {
    handleCaptureRequest(sender, msg).then(sendResponse);
    return true;
  }
  if (msg.type === MSG.TRANSFER_REQUEST) {
    handleTransferRequest(msg, sender)
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'internal_error' }));
    return true;
  }
  if (msg.type === MSG.CONTENT_READY) {
    sendResponse({ ok: true });
    handleContentReady(sender);
    return false;
  }
  if (msg.type === MSG.FOCUS_TAB) {
    handleFocusTab(msg).then(sendResponse);
    return true;
  }
  if (msg.type === MSG.ESTIMATE_BUDGETS) {
    sendResponse(handleEstimateBudgets(msg));
    return false;
  }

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

  if (msg.type === 'ENROL_NOW') {
    runEnrolment({ force: !!msg.force })
      .then(async (r) => { if (r.status === 'enrolled') await fetchAndStorePolicy(); sendResponse(r); })
      .catch((err) => sendResponse({ status: 'retry', error: err.message }));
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

// Scanner shared with the transfer policy check (lib/transfer-policy.js).
const scanText = scanWithRules;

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
  await bootSession('onInstalled');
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
  await bootSession('onStartup');
  fetchAndStorePolicy().catch(console.warn);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ENROL_RETRY_ALARM) {
    runEnrolment().then(() => fetchAndStorePolicy()).catch(console.warn);
    return;
  }
  if (alarm.name === 'hellm_policy_sync') {
    console.log('[heLLM background] Alarm fired — refreshing policy.');
    fetchAndStorePolicy().catch(console.warn);
  }
});

// Fetch immediately on service worker activation
fetchAndStorePolicy().catch(console.warn);

// ═════════════════════════════════════════════════════════════════════════════
// Conversation transfer (ported from Bearer's background)
//
// No UI ships yet. Until the FAB is ported, drive it from a page's DevTools
// console with the extension's content-script context selected:
//
//   chrome.runtime.sendMessage({ type: 'TRANSFER_REQUEST', capture: true,
//                                target_platforms: ['chatgpt'] }, console.log)
//
// or, from the service-worker console:
//
//   await hellmTransfer.run({ target_platforms: ['chatgpt'] })   // active tab
//
// Pipeline, once per request:
//   capture (content script) → envelope → POST /api/contexts
//   → filterBySelected(options.selectedIndices)
// then per target:
//   → adapter.render(filtered, { refineHint })
//   → DLP check against the org's rules (hard_block refuses; redact rewrites)
//   → mode = rendered.length > SAFE_PASTE_LIMIT_CHARS[target] ? file : paste
//   → tabs.create + pending entry + timeout
//   → CONTENT_READY from the new tab → INJECT_REQUEST → finalize
// Results reach the source tab as TRANSFER_RESULT and are written to
// POST /api/transfers. Inject never submits.
// ═════════════════════════════════════════════════════════════════════════════

const TTAG = '[heLLM background][transfer]';

// target tab.id → pending transfer. Every exit path goes through
// finalizeTransfer so the map never leaks entries.
const pendingTransfers = new Map();
// session_id → { targets:Set, settled:Set } for multi-target requests.
const broadcastSessions = new Map();

async function safeSendToTab(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch (err) {
    return { ok: false, error: `content_script_unreachable: ${err.message}` };
  }
}

// A service worker's runtime.sendMessage does not reach content scripts;
// results go back to the source tab with tabs.sendMessage, plus a runtime
// broadcast for extension pages.
async function deliverToSourceAndBroadcast(sourceTabId, payload) {
  if (typeof sourceTabId === 'number') {
    chrome.tabs.sendMessage(sourceTabId, payload).catch(() => {});
  }
  try { await chrome.runtime.sendMessage(payload); } catch {}
}

async function recordTransfer(fields) {
  try {
    await createTransfer(fields);
  } catch (err) {
    console.error(TTAG, 'createTransfer failed:', err.message);
  }
}

async function finalizeTransfer(tabId, result) {
  const pending = pendingTransfers.get(tabId);
  if (!pending) return;
  clearTimeout(pending.timeout_id);
  pendingTransfers.delete(tabId);

  await recordTransfer({
    context_id: pending.context_id,
    source_platform: pending.source_platform,
    target_platform: pending.target_platform,
    status: result.ok ? 'success' : 'failed',
    error_message: result.ok ? undefined : result.error || 'unknown_error',
  });

  await deliverToSourceAndBroadcast(pending.source_tab_id, {
    type: MSG.TRANSFER_RESULT,
    ok: result.ok,
    error: result.ok ? undefined : result.error,
    target_platform: pending.target_platform,
    target_tab_id: tabId,
    context_id: pending.context_id,
    mode: pending.mode,
    session_id: pending.session_id ?? null,
  });

  await settleBroadcast(pending.session_id, pending.target_platform, pending.source_tab_id, pending.context_id);
}

async function settleBroadcast(sessionId, target, sourceTabId, contextId) {
  if (!sessionId) return;
  const session = broadcastSessions.get(sessionId);
  if (!session) return;
  session.settled.add(target);
  if (session.settled.size >= session.targets.size) {
    broadcastSessions.delete(sessionId);
    await deliverToSourceAndBroadcast(sourceTabId, { type: MSG.BROADCAST_COMPLETE, session_id: sessionId, context_id: contextId });
  }
}

// ── CAPTURE ─────────────────────────────────────────────────────────────────
async function captureTab(tab) {
  if (!tab?.id || !tab.url) return { ok: false, error: 'no_source_tab' };
  const platform = platformFromUrl(tab.url);
  if (!platform) return { ok: false, error: 'Platform is not supported' };

  const reply = await safeSendToTab(tab.id, { type: MSG.CAPTURE_FROM_TAB });
  if (!reply || reply.ok !== true) return { ok: false, error: reply?.error || 'Capture failed' };
  const messages = reply.messages ?? [];
  if (messages.length === 0) return { ok: false, error: 'No messages captured' };

  const envelope = buildEnvelope({ source_platform: platform, source_url: tab.url, messages, title: reply.title ?? null });
  try {
    const saved = await createContext({ source_platform: platform, raw_content: envelope });
    return { ok: true, platform, context: saved, envelope, message_count: messages.length, source_tab_id: tab.id };
  } catch (err) {
    console.error(TTAG, 'createContext failed:', err.message);
    return { ok: false, error: err.message || 'backend_request_failed' };
  }
}

async function handleCaptureRequest(sender, msg = {}) {
  const tab = sender?.tab ?? (msg.source_tab_id ? await chrome.tabs.get(msg.source_tab_id).catch(() => null) : null);
  const r = await captureTab(tab);
  return { type: MSG.CAPTURE_RESULT, ...r };
}

// ── ESTIMATE_BUDGETS ────────────────────────────────────────────────────────
function handleEstimateBudgets({ envelope, selectedIndices, refineHint }) {
  if (!envelope || !envelope.source_platform) return { ok: false, error: 'missing_envelope' };
  let filtered;
  try { filtered = filterBySelected(envelope, selectedIndices); } catch (err) { return { ok: false, error: `filter_failed: ${err.message}` }; }
  const budgets = {};
  for (const target of Object.keys(TARGET_CONTEXT)) {
    if (target === envelope.source_platform) continue;
    try {
      const rendered = getAdapter(target)(filtered, { refineHint: refineHint || '' });
      const tokens = estimateTokens(rendered);
      budgets[target] = { tokens, status: getBudgetStatus(tokens, target), rendered_chars: rendered.length, mode: rendered.length > (SAFE_PASTE_LIMIT_CHARS[target] ?? Infinity) ? 'file' : 'paste' };
    } catch (err) {
      console.warn(TTAG, `budget render failed for ${target}: ${err.message}`);
    }
  }
  return { ok: true, budgets };
}

// ── TRANSFER_REQUEST ────────────────────────────────────────────────────────
// Accepts either a captured envelope + context_id, or `capture: true` to
// capture the sender's tab (or `source_tab_id`) first.
async function handleTransferRequest(msg, sender) {
  const { target_platforms, options = {} } = msg;
  if (!Array.isArray(target_platforms) || target_platforms.length === 0) {
    return { ok: false, error: 'missing_target_platforms' };
  }

  // Admin-controlled Carry access (GET /api/policy → carry). The backend
  // enforces the same rule on /api/contexts and /api/transfers; refusing here
  // saves a round-trip and gives the user the reason.
  const { [KEYS.CARRY]: carry } = await chrome.storage.local.get(KEYS.CARRY);
  const blocked = carryBlockedReason(carry);
  if (blocked) return { ok: false, error: blocked, code: 'carry_disabled' };

  let { context_id, source_platform, envelope } = msg;
  let source_tab_id = sender?.tab?.id ?? msg.source_tab_id ?? null;

  if (msg.capture || !envelope) {
    const tab = sender?.tab ?? (source_tab_id ? await chrome.tabs.get(source_tab_id).catch(() => null) : null);
    const cap = await captureTab(tab);
    if (!cap.ok) return { ok: false, error: cap.error };
    context_id = cap.context.id;
    source_platform = cap.platform;
    envelope = cap.envelope;
    source_tab_id = cap.source_tab_id;
  }
  if (!context_id || !source_platform || !envelope) return { ok: false, error: 'missing_transfer_payload' };

  for (const t of target_platforms) {
    if (!TARGET_URLS[t]) return { ok: false, error: `unsupported_target: ${t}` };
    if (t === source_platform) return { ok: false, error: 'Same source and target' };
  }

  let prepared;
  try { prepared = filterBySelected(envelope, options.selectedIndices); } catch (err) { return { ok: false, error: `prepare_failed: ${err.message}` }; }
  if ((prepared.conversation ?? []).length === 0) return { ok: false, error: 'No messages after filter' };

  const { [KEYS.RULES]: rules = [] } = await chrome.storage.local.get(KEYS.RULES);
  const sourceUrl = envelope.metadata?.source_url ?? null;

  const isBroadcast = target_platforms.length > 1;
  const session_id = isBroadcast ? crypto.randomUUID() : null;
  if (session_id) broadcastSessions.set(session_id, { targets: new Set(target_platforms), settled: new Set() });

  const launches = await Promise.all(target_platforms.map((target) =>
    launchTransferForTarget({ target, prepared, options, context_id, source_platform, source_tab_id, session_id, isBroadcast, rules, sourceUrl })));

  const anyOk = launches.some((l) => l.ok);
  if (!anyOk && session_id) broadcastSessions.delete(session_id);

  for (const l of launches) {
    if (l.ok) continue;
    await recordTransfer({ context_id, source_platform, target_platform: l.target_platform, status: l.blocked ? 'blocked' : 'failed', error_message: l.error || 'Launch failed' });
    await deliverToSourceAndBroadcast(source_tab_id, {
      type: MSG.TRANSFER_RESULT, ok: false, error: l.error || 'Launch failed', blocked: !!l.blocked,
      target_platform: l.target_platform, target_tab_id: null, context_id, session_id: session_id ?? null,
    });
    await settleBroadcast(session_id, l.target_platform, source_tab_id, context_id);
  }

  return {
    ok: anyOk,
    transfer_started: anyOk,
    context_id,
    session_id,
    target_tab_ids: launches.filter((l) => l.ok).map((l) => l.target_tab_id),
    results: launches,
  };
}

// DLP check on the rendered transcript. hard_block refuses (and reports);
// redact rewrites; warn/silent_log report and allow.
async function applyTransferPolicy(rendered, { rules, sourceUrl, source_platform, target }) {
  const verdict = checkTransfer(rendered, rules);
  if (verdict.matches.length === 0) return { text: rendered };
  const top = verdict.matches.find((m) => m.rule.action === verdict.action) ?? verdict.matches[0];
  reportViolation({
    keyword: top.rule.keyword,
    action: verdict.decision === 'block' ? 'hard_block' : verdict.action,
    rule_type: top.rule.rule_type || 'keyword',
    url: sourceUrl,
    snippet: `[transfer ${source_platform} → ${target}] ${top.examples.join(', ')}`.slice(0, 1000),
    original_snippet: verdict.action === 'redact' ? top.examples.join(', ') : null,
    redacted_snippet: verdict.action === 'redact' ? '[REDACTED]' : null,
  }).catch(() => {});
  if (verdict.decision === 'block') {
    const labels = verdict.matches.filter((m) => m.rule.action === 'hard_block').map((m) => m.rule.label || m.rule.keyword);
    return { blocked: true, error: `Blocked by your organisation's policy: ${[...new Set(labels)].join(', ')}` };
  }
  return { text: verdict.text, action: verdict.action };
}

async function launchTransferForTarget({ target, prepared, options, context_id, source_platform, source_tab_id, session_id, isBroadcast, rules, sourceUrl }) {
  let rendered;
  try {
    rendered = getAdapter(target)(prepared, { refineHint: options?.refineHint });
  } catch (err) {
    return { ok: false, target_platform: target, error: `Render failed: ${err.message}` };
  }

  const policy = await applyTransferPolicy(rendered, { rules, sourceUrl, source_platform, target });
  if (policy.blocked) return { ok: false, blocked: true, target_platform: target, error: policy.error };
  rendered = policy.text;

  let tab;
  try {
    // In a broadcast only the first tab is active, so the user is not yanked around.
    tab = await chrome.tabs.create({ url: TARGET_URLS[target], active: !isBroadcast });
  } catch (err) {
    return { ok: false, target_platform: target, error: `Cannot open target tab: ${err.message}` };
  }

  const timeout_id = setTimeout(() => {
    console.warn(TTAG, `transfer to ${target} timed out (tab=${tab.id})`);
    finalizeTransfer(tab.id, { ok: false, error: 'Ready timeout' });
  }, READY_TIMEOUT_MS);

  // Mode: above the target's composer cap the transcript goes as a .txt file
  // with a short framing prompt in the composer; otherwise it is pasted.
  const limit = SAFE_PASTE_LIMIT_CHARS[target] ?? Number.POSITIVE_INFINITY;
  const mode = rendered.length > limit ? 'file' : 'paste';
  let framingText = null;
  let filename = null;
  if (mode === 'file') {
    const sourceLabel = SOURCE_LABELS[source_platform] ?? source_platform;
    filename = `hellm-from-${source_platform}-${new Date().toISOString().slice(0, 10)}.txt`;
    framingText = `Attached is prior conversation context from ${sourceLabel}. Please read it and continue the conversation from where it left off.`;
    const hint = options?.refineHint?.trim?.();
    if (hint) framingText += `\n\nAdditional instruction: ${hint}`;
  }

  pendingTransfers.set(tab.id, {
    context_id, source_platform, source_tab_id, target_platform: target,
    content: rendered, mode, filename, framingText, timeout_id, started_at: Date.now(), session_id,
  });
  console.log(TTAG, `started ${source_platform} → ${target} (tab=${tab.id}, ${rendered.length} chars, mode=${mode})`);
  return { ok: true, target_platform: target, target_tab_id: tab.id, mode, policy_action: policy.action ?? null };
}

// ── CONTENT_READY → INJECT_REQUEST ──────────────────────────────────────────
async function handleContentReady(sender) {
  const tabId = sender?.tab?.id;
  if (!tabId) return;
  const pending = pendingTransfers.get(tabId);
  if (!pending) return;

  clearTimeout(pending.timeout_id);
  pending.timeout_id = setTimeout(() => finalizeTransfer(tabId, { ok: false, error: 'Inject timeout' }), INJECT_TIMEOUT_MS);

  let reply;
  try {
    reply = await chrome.tabs.sendMessage(tabId, {
      type: MSG.INJECT_REQUEST,
      content: pending.content, mode: pending.mode, filename: pending.filename, framingText: pending.framingText,
    });
  } catch (err) {
    return finalizeTransfer(tabId, { ok: false, error: `inject_send_failed: ${err.message}` });
  }
  finalizeTransfer(tabId, reply?.ok ? { ok: true } : { ok: false, error: reply?.error || 'Inject failed' });
}

async function handleFocusTab({ tab_id }) {
  if (!tab_id) return { ok: false, error: 'missing_tab_id' };
  try {
    const t = await chrome.tabs.get(tab_id);
    await chrome.tabs.update(tab_id, { active: true });
    if (t?.windowId !== undefined) await chrome.windows.update(t.windowId, { focused: true });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (pendingTransfers.has(tabId)) {
    finalizeTransfer(tabId, { ok: false, error: 'Tab closed before inject' });
  }
});

// Service-worker console helper (temporary, until the FAB is ported).
globalThis.hellmTransfer = {
  async run({ target_platforms, tab_id, options } = {}) {
    let tab = tab_id ? await chrome.tabs.get(tab_id) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
    return handleTransferRequest({ capture: true, target_platforms, options, source_tab_id: tab?.id }, { tab });
  },
  pending: () => Array.from(pendingTransfers.entries()),
};
