// heLLM content script — multi-LLM support
import { ruleMatches, replaceMatches } from '../lib/matching.js';
import { safeRedirect } from '../lib/llm-access.js';

// ── Extension context guard ───────────────────────────────────────────────────
function isExtensionValid() {
  try { return !!(chrome?.runtime?.id); } catch (e) { return false; }
}

function showRefreshBanner() {
  if (document.querySelector('.hellm-refresh-banner')) return;
  const banner = document.createElement('div');
  banner.className = 'hellm-refresh-banner';
  banner.style.cssText = [
    'position:fixed', 'top:0', 'left:0', 'right:0',
    'z-index:2147483647', 'background:#fffbeb',
    'color:#92400e', 'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
    'font-size:13px', 'padding:10px 16px',
    'display:flex', 'align-items:center', 'justify-content:center', 'gap:12px',
    'border-bottom:1px solid #fcd34d', 'box-shadow:0 1px 4px rgba(0,0,0,0.08)',
  ].join(';');
  banner.innerHTML =
    '<span>🔄 <strong>heLLM Guard</strong> was updated. Please refresh this page to re-enable protection.</span>' +
    '<button style="padding:4px 12px;border-radius:6px;border:1px solid #d97706;' +
    'background:#fff;color:#92400e;font-size:12px;font-weight:600;cursor:pointer;"' +
    ' onclick="window.location.reload()">Refresh Now</button>';
  (document.body || document.documentElement)?.prepend(banner);
}

if (!isExtensionValid()) {
  console.warn('[heLLM] Extension context invalid — stopping');
} else {

console.log(`[heLLM content] Script loaded on: ${location.href}`);
// Supports: claude.ai, chatgpt.com, gemini.google.com,
//           copilot.microsoft.com, chat.deepseek.com, perplexity.ai

const STORAGE_KEY = 'hellm_enabled';
const STYLE_ID = 'hellm-style';
const POLICY_REFRESH_MS = 60_000;

// ── PII patterns for redaction ────────────────────────────────────────────────
const PII_PATTERNS = [
  { name: 'SSN',            re: /\b\d{3}-?\d{2}-?\d{4}\b/g },
  { name: 'Credit Card',    re: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g },
  { name: 'Email',          re: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi },
  { name: 'Phone',          re: /\b(\+?91[\s-]?)?[6-9]\d{9}\b|(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g },
  { name: 'Aadhaar Number', re: /\b[2-9][0-9]{3}\s?[0-9]{4}\s?[0-9]{4}\b/g },
];

// ── Per-LLM DOM selectors ─────────────────────────────────────────────────────
const LLM_CONFIGS = {
  'claude.ai': {
    inputSelectors:  ['[contenteditable="true"][data-placeholder]', '[contenteditable="true"]'],
    submitSelectors: ['button[aria-label="Send message"]', 'button[type="submit"]'],
  },
  'chatgpt.com': {
    inputSelectors:  ['#prompt-textarea', '[contenteditable="true"]'],
    submitSelectors: ['button[data-testid="send-button"]', 'button[aria-label="Send prompt"]']
  },
  'gemini.google.com': {
    inputSelectors:  [
      'div.ql-editor.textarea[contenteditable="true"]',
      'rich-textarea div[contenteditable="true"]',
      'div.ql-editor[contenteditable="true"]',
      'div[contenteditable="true"]',
    ],
    submitSelectors: [
      'button.send-button[aria-label="Send message"]',
      'button[aria-label="Send message"]',
      'button[aria-label*="Send"]',
      'button[data-testid*="send"]',
      'button.send-button',
    ]
  },
  'copilot.microsoft.com': {
    inputSelectors:  ['[data-testid="composer-input"]', 'textarea', '[contenteditable="true"]'],
    submitSelectors: ['button[aria-label="Submit message"]', 'button[type="submit"]']
  },
  'chat.deepseek.com': {
    inputSelectors:  ['#chat-input', 'textarea', '[contenteditable="true"]'],
    submitSelectors: ['button[aria-label="send"]', '[class*="send"]', 'button[type="submit"]']
  },
  'perplexity.ai': {
    inputSelectors:  ['textarea[placeholder]', 'textarea', '[contenteditable="true"]'],
    submitSelectors: ['button[aria-label="Submit"]', 'button[type="submit"]']
  }
};

function getConfig() {
  const host = location.hostname;
  return LLM_CONFIGS[host] ||
    LLM_CONFIGS[Object.keys(LLM_CONFIGS).find(k => host.endsWith(k))] ||
    null;
}

// ── State ─────────────────────────────────────────────────────────────────────
let enabled = true;
let policy = null;
let observer = null;
let menuWatcher = null;
let submitIntercepted = false;
let warnBannerEl = null;
let blockOverlayShown = false;
const config = getConfig();

// ── Style injection ───────────────────────────────────────────────────────────
function injectStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  // Use documentElement as fallback when head not yet parsed (document_start)
  (document.head || document.documentElement).appendChild(s);
  s.textContent = `
    .hellm-hidden { display: none !important; }
    #hellm-warn {
      position: fixed; top: 20px; left: 50%; transform: translateX(-50%);
      z-index: 2147483647; background: #ffffff;
      border: 1px solid #e5e7eb; color: #111827;
      padding: 18px 22px; border-radius: 12px;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif; font-size: 14px;
      box-shadow: 0 8px 32px rgba(0,0,0,0.12), 0 2px 8px rgba(0,0,0,0.06);
      max-width: 420px; text-align: center; line-height: 1.5;
      border-top: 3px solid #dc2626;
    }
    #hellm-warn strong { color: #111827; display: block; margin-bottom: 4px; font-size: 15px; font-weight: 700; }
    #hellm-warn em { color: #dc2626; font-style: normal; font-weight: 600; }
    #hellm-warn .hellm-btn-row { margin-top: 14px; display: flex; gap: 8px; justify-content: center; }
    #hellm-warn button {
      padding: 7px 20px; border-radius: 7px; font-size: 13px; font-weight: 500;
      cursor: pointer; border: 1px solid #e5e7eb;
      background: #f9fafb; color: #374151; transition: all 0.15s;
      font-family: 'Inter', -apple-system, sans-serif;
    }
    #hellm-warn button:hover { background: #f3f4f6; border-color: #d1d5db; }
    #hellm-warn button.primary { background: #dc2626; color: #fff; border-color: #dc2626; font-weight: 600; }
    #hellm-warn button.primary:hover { background: #b91c1c; border-color: #b91c1c; }
    #hellm-overlay {
      position: fixed; inset: 0;
      z-index: 2147483646; background: rgba(15,17,23,0.45);
      backdrop-filter: blur(2px);
    }
    #hellm-warn-modal {
      position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
      z-index: 2147483647; background: #ffffff;
      border-radius: 14px; border-top: 3px solid #d97706;
      box-shadow: 0 8px 32px rgba(0,0,0,0.14), 0 2px 8px rgba(0,0,0,0.06);
      padding: 24px; width: 400px;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
    }
    #hellm-warn-modal .hellm-warn-header {
      display: flex; align-items: center; gap: 10px; margin-bottom: 10px;
    }
    #hellm-warn-modal .hellm-warn-icon { font-size: 20px; }
    #hellm-warn-modal .hellm-warn-title {
      font-size: 16px; font-weight: 700; color: #111827; margin: 0;
    }
    #hellm-warn-modal .hellm-warn-body {
      font-size: 13px; color: #6b7280; margin-bottom: 20px; line-height: 1.6;
    }
    #hellm-warn-modal .hellm-warn-keyword { color: #d97706; font-weight: 700; }
    #hellm-warn-modal .hellm-warn-buttons {
      display: flex; gap: 10px;
    }
    #hellm-warn-modal .hellm-btn-proceed {
      flex: 1; padding: 10px 20px; border-radius: 8px; border: none;
      background: #d97706; color: #ffffff; font-size: 13px; font-weight: 600;
      cursor: pointer; transition: background 0.15s;
      font-family: 'Inter', -apple-system, sans-serif;
    }
    #hellm-warn-modal .hellm-btn-proceed:hover { background: #b45309; }
    #hellm-warn-modal .hellm-btn-cancel {
      flex: 1; padding: 10px 20px; border-radius: 8px;
      border: 1px solid #e5e7eb; background: #f9fafb;
      color: #374151; font-size: 13px; cursor: pointer; transition: background 0.15s;
      font-family: 'Inter', -apple-system, sans-serif;
    }
    #hellm-warn-modal .hellm-btn-cancel:hover { background: #f3f4f6; }
    #hellm-upload-warn {
      position: fixed; top: 20px; left: 50%; transform: translateX(-50%);
      z-index: 999999; background: #ffffff;
      border: 1px solid #e5e7eb; border-top: 3px solid #dc2626; color: #111827;
      padding: 14px 20px; border-radius: 12px;
      font-family: 'Inter', -apple-system, sans-serif; font-size: 13px;
      box-shadow: 0 8px 32px rgba(0,0,0,0.10), 0 2px 8px rgba(0,0,0,0.06);
      max-width: 440px; text-align: center; line-height: 1.5;
      pointer-events: none;
    }
    #hellm-upload-warn strong { color: #dc2626; display: block; margin-bottom: 4px; font-size: 14px; font-weight: 700; }
    #hellm-redact-notice {
      position: fixed; bottom: 20px; right: 20px;
      z-index: 999999; background: #ffffff;
      border: 1px solid #e5e7eb; border-left: 3px solid #0d9488; color: #374151;
      padding: 10px 16px; border-radius: 10px;
      font-family: 'Inter', -apple-system, sans-serif; font-size: 13px;
      box-shadow: 0 4px 16px rgba(0,0,0,0.08);
      pointer-events: none;
    }
  `;
}

// ── Policy ────────────────────────────────────────────────────────────────────
function refreshPolicy() {
  if (!chrome?.storage?.local) return;
  try {
    chrome.storage.local.get(['hellm_rules', 'hellm_llms'], ({ hellm_rules, hellm_llms }) => {
      if (chrome.runtime.lastError) {
        console.warn('[heLLM] refreshPolicy error:', chrome.runtime.lastError.message);
        return;
      }
      policy = { rules: hellm_rules || [], llms: hellm_llms || [] };
      console.log(`[heLLM content] Policy received: ${policy.rules.length} rules.`);
      syncUploadGuard();
    });
  } catch (e) {
    console.warn('[heLLM] refreshPolicy failed:', e);
  }
}

// New rules apply as soon as the background stores them, without a reload.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.hellm_rules || changes.hellm_llms)) refreshPolicy();
});

// Switching to this tab (for example back from the console after editing a
// rule) asks the background for a fresh policy. Throttled.
const FOCUS_SYNC_MIN_MS = 15_000;
let lastFocusSync = 0;
function syncOnFocus() {
  if (document.visibilityState !== 'visible' || !isExtensionValid()) return;
  if (Date.now() - lastFocusSync < FOCUS_SYNC_MIN_MS) return;
  lastFocusSync = Date.now();
  try { chrome.runtime.sendMessage({ type: 'REFETCH_POLICY' }, () => void chrome.runtime.lastError); } catch {}
}
document.addEventListener('visibilitychange', syncOnFocus);
window.addEventListener('focus', syncOnFocus);

// Tells the page-world picker guard (content/picker-guard.js) whether to block.
function syncUploadGuard() {
  const root = document.documentElement;
  if (!root) return;
  if (enabled && isFileUploadBlocked()) root.dataset.hellmUploadBlocked = '1';
  else delete root.dataset.hellmUploadBlocked;
}

// ── File-upload menu hiding ───────────────────────────────────────────────────


// Selectors for toolbar buttons that open upload menus (paperclip / plus icons)
const UPLOAD_BTN_SELECTORS = [
  'button[aria-label*="Attach" i]',
  'button[aria-label*="Upload" i]',
  'button[aria-label*="Add files" i]',
  'button[aria-label*="Add photos" i]',
  'button[data-testid*="attach" i]',
  'button[data-testid*="file" i]',
].join(',');

// Gemini-specific upload buttons (hidden file inputs + menu trigger)
const GEMINI_UPLOAD_SELECTORS = [
  'button[aria-label="Open upload file menu"]',
  'button[data-test-id*="upload"]',
];

const FORCE_HIDE_STYLE = 'display:none !important;visibility:hidden !important;pointer-events:none !important;';

function forceHideEl(el) {
  el.setAttribute('style', FORCE_HIDE_STYLE);
  el.classList.add('hellm-hidden');
}

function hideUploadItems() {
  if (!isFileUploadBlocked()) return;

  const UPLOAD_TEXTS = [
    'add photos', 'add files or photos',
    'add files', 'take a screenshot',
    'upload', 'attach',
  ];

  // Strategy 1: All menuitems globally — works for Claude ([role="menu"]) and
  // any LLM that renders menus outside standard containers.
  document.querySelectorAll('[role="menuitem"], [role="menuitemradio"]').forEach(el => {
    const truncate = el.querySelector('.truncate');
    const text = (truncate || el).textContent.trim().toLowerCase();
    if (text.length > 40) return;

    if (UPLOAD_TEXTS.some(t => text.includes(t))) {
      el.setAttribute('style', 'display:none !important;visibility:hidden !important;');

      // Hide the parent group entirely
      const group = el.closest('[role="group"]');
      if (group) group.setAttribute('style', 'display:none !important;');

      // Log screenshot attempts as violations
      if (text.includes('take a screenshot')) {
        reportFileViolation('Screenshot capture attempted via menu');
      }

      console.log('[heLLM] Hidden upload item:', text);
    }
  });

  // Strategy 2: Radix UI menus (ChatGPT) — target via data attributes
  document.querySelectorAll(
    '[data-radix-menu-content] [role="menuitem"],' +
    '[data-radix-popper-content-wrapper] [role="menuitem"]'
  ).forEach(el => {
    const text = (el.querySelector('.truncate') || el).textContent.trim().toLowerCase();
    if (!UPLOAD_TEXTS.some(t => text.includes(t))) return;

    el.setAttribute('style', 'display:none !important;');
    const group = el.closest('[role="group"]');
    if (group) group.setAttribute('style', 'display:none !important;');
    console.log('[heLLM] Hidden Radix item:', text);
  });

  // Strategy 3: Toolbar attach/upload trigger buttons
  document.querySelectorAll(UPLOAD_BTN_SELECTORS).forEach(btn => {
    console.log('[heLLM] hiding upload button:', btn.getAttribute('aria-label') || btn.dataset.testid);
    forceHideEl(btn);
  });

  // Strategy 4: Gemini-specific upload buttons
  GEMINI_UPLOAD_SELECTORS.forEach(sel => {
    document.querySelectorAll(sel).forEach(el => {
      console.log('[heLLM] hiding Gemini upload button:', sel);
      forceHideEl(el);
    });
  });
}

function showUploadItems() {
  document.querySelectorAll('.hellm-hidden').forEach(el => {
    el.classList.remove('hellm-hidden');
    el.removeAttribute('style');
  });
}

// ── File upload blocking ──────────────────────────────────────────────────────

function isFileUploadBlocked() {
  const rules = policy?.rules || [];
  const fileRule = rules.find(r => r.rule_type === 'file' || r.type === 'file_upload');
  return !!(fileRule && fileRule.action === 'hard_block');
}

let uploadBlockBannerTimer = null;

function showUploadBlockBanner() {
  if (!document.getElementById('hellm-upload-warn')) {
    const div = document.createElement('div');
    div.id = 'hellm-upload-warn';
    div.innerHTML = '<strong>\uD83D\uDEAB File upload blocked by heLLM Guard</strong>' +
      'Your organisation\'s policy prevents sharing files with AI tools.';
    document.body.appendChild(div);
  }
  clearTimeout(uploadBlockBannerTimer);
  uploadBlockBannerTimer = setTimeout(() => {
    document.getElementById('hellm-upload-warn')?.remove();
    uploadBlockBannerTimer = null;
  }, 4000);
}

function reportFileViolation(description) {
  console.log(`[heLLM content] File upload blocked: ${description}`);
  chrome.storage.local.get(['hellm_user_email', 'hellm_user_name'], ({ hellm_user_email, hellm_user_name }) => {
    chrome.runtime.sendMessage({
      type: 'REPORT_VIOLATION',
      payload: {
        keyword: 'file_upload',
        action: 'hard_block',
        rule_type: 'file',
        url: location.href,
        snippet: description,
        timestamp: new Date().toISOString(),
        user_email: hellm_user_email || null,
        user_name:  hellm_user_name  || null,
      }
    });
  });
}

function disableFileInputs() {
  if (!isFileUploadBlocked()) return;
  document.querySelectorAll('input[type="file"]').forEach(input => {
    if (!input.disabled) {
      input.disabled = true;
      input.style.display = 'none';
    }
  });
}

let uploadBlockersAttached = false;

function attachUploadBlockers() {
  if (uploadBlockersAttached) return;

  document.addEventListener('dragover', (e) => {
    if (!enabled || !isFileUploadBlocked()) return;
    e.preventDefault();
    e.stopPropagation();
    showUploadBlockBanner();
  }, true);

  document.addEventListener('drop', (e) => {
    if (!enabled || !isFileUploadBlocked()) return;
    e.preventDefault();
    e.stopPropagation();
    showUploadBlockBanner();
    reportFileViolation('File drag-and-drop attempted');
  }, true);

  document.addEventListener('paste', (e) => {
    if (!enabled || !isFileUploadBlocked()) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.kind === 'file') {
        e.preventDefault();
        e.stopPropagation();
        showUploadBlockBanner();
        reportFileViolation('File paste attempted');
        return;
      }
    }
  }, true);

  // The page-world guard blocked a programmatic picker (e.g. Claude's "+" menu).
  let lastPickerReport = 0;
  document.addEventListener('hellm:upload-blocked', (e) => {
    showUploadBlockBanner();
    if (Date.now() - lastPickerReport > 2000) {
      lastPickerReport = Date.now();
      reportFileViolation(`File upload attempted (${e.detail || 'file picker'})`);
    }
  });

  // A direct click on a visible file input, or on a <label> that opens one.
  document.addEventListener('click', (e) => {
    if (!enabled || !isFileUploadBlocked()) return;
    const t = e.target;
    const input = t?.closest?.('input[type="file"]');
    const label = t?.closest?.('label');
    const labelled = label?.control?.type === 'file' ? label.control : null;
    if (!input && !labelled) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    showUploadBlockBanner();
    reportFileViolation('File picker opened');
  }, true);

  // Last line for inputs in the page: discard files that still got selected.
  window.addEventListener('change', (e) => {
    if (!enabled || !isFileUploadBlocked()) return;
    const t = e.target;
    if (t?.tagName !== 'INPUT' || t.type !== 'file' || !t.files?.length) return;
    e.stopImmediatePropagation();
    t.value = '';
    showUploadBlockBanner();
    reportFileViolation('File selected for upload');
  }, true);

  // Re-run hiding after clicks — uses rAF + timeouts to catch slowly-rendered menus
  document.addEventListener('click', () => {
    if (!enabled || !isFileUploadBlocked()) return;
    requestAnimationFrame(() => {
      hideUploadTriggers();
      hideUploadItems();
      requestAnimationFrame(() => {
        hideUploadTriggers();
        hideUploadItems();
        setTimeout(hideUploadItems, 100);
        setTimeout(hideUploadItems, 300);
        setTimeout(hideUploadItems, 600);
        setTimeout(hideUploadItems, 1000);
      });
    });
  }, true);

  uploadBlockersAttached = true;
}

// ── Block overlay (full-page hard block) ──────────────────────────────────────
// Platform on "Warn": a notice on every visit. Rules keep running underneath.
// Built with textContent only; the platform name comes from org policy.
function showWarnNotice(llmName) {
  const mount = () => {
    if (document.getElementById('hellm-warn-notice')) return;
    const bar = document.createElement('div');
    bar.id = 'hellm-warn-notice';
    bar.setAttribute('role', 'status');
    bar.style.cssText = [
      'position:fixed', 'top:0', 'left:0', 'right:0', 'z-index:2147483646',
      'background:#FBF1DA', 'color:#7A4F00', 'border-bottom:1px solid #E1A72E',
      'font:500 13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
      'padding:10px 16px', 'display:flex', 'align-items:center', 'justify-content:center', 'gap:12px',
    ].join(';');
    const text = document.createElement('span');
    const strong = document.createElement('strong');
    strong.textContent = llmName || 'This AI tool';
    text.append(strong, ' is on your organisation\'s caution list. Your company\'s data rules still apply here.');
    const ok = document.createElement('button');
    ok.type = 'button';
    ok.textContent = 'Got it';
    ok.style.cssText = 'padding:4px 12px;border-radius:6px;border:1px solid #E1A72E;background:#fff;color:#7A4F00;font-weight:600;font-size:12px;font-family:inherit;cursor:pointer';
    ok.addEventListener('click', () => bar.remove());
    bar.append(text, ok);
    document.body.prepend(bar);
  };
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount, { once: true });
}

function showBlockOverlay(llmName, redirectUrl) {
  if (blockOverlayShown) return;
  blockOverlayShown = true;

  const style = document.createElement('style');
  style.textContent = `
    .hellm-overlay {
      position: fixed; top: 0; left: 0;
      width: 100vw; height: 100vh;
      background: rgba(10,15,30,0.98);
      z-index: 2147483647;
      display: flex; align-items: center; justify-content: center;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    .hellm-card {
      text-align: center; max-width: 420px; padding: 40px 32px;
    }
    .hellm-logo {
      display: block;
      height: 40px;
      width: auto;
      margin: 0 auto 20px;
      filter: brightness(0) invert(1);
    }
    .hellm-block-icon { font-size: 38px; display: block; margin-bottom: 14px; }
    .hellm-block-title {
      font-size: 22px; font-weight: 700; color: #ef4444; margin-bottom: 10px;
    }
    .hellm-block-body {
      font-size: 14px; color: #94a3b8; line-height: 1.6; margin-bottom: 16px;
    }
    .hellm-block-llm {
      display: inline-block; padding: 4px 16px;
      background: rgba(239,68,68,0.1);
      border: 1px solid rgba(239,68,68,0.3);
      border-radius: 20px; font-size: 13px; font-weight: 600;
      color: #ef4444; margin-bottom: 20px;
    }
    .hellm-block-redirect { font-size: 13px; color: #64748b; }
    .hellm-block-countdown { color: #00e5ff; font-weight: 700; }
    .hellm-block-contact {
      font-size: 12px; color: #475569; margin-top: 16px; padding-top: 16px;
      border-top: 1px solid rgba(255,255,255,0.06);
    }
  `;
  (document.head || document.documentElement).appendChild(style);

  const overlay = document.createElement('div');
  overlay.className = 'hellm-overlay';

  const card = document.createElement('div');
  card.className = 'hellm-card';
  const logoUrl = chrome.runtime.getURL('hellm-logo.png');
  card.innerHTML = '<img class="hellm-logo" src="' + logoUrl + '" alt="heLLM" />' +
    '<span class="hellm-block-icon">\uD83D\uDEAB</span>' +
    '<h1 class="hellm-block-title">Access Blocked</h1>' +
    '<p class="hellm-block-body">This LLM has been blocked by your organisation\'s security policy.</p>';

  if (redirectUrl) {
    const msg = document.createElement('p');
    msg.className = 'hellm-block-redirect';
    const cd = document.createElement('span');
    cd.className = 'hellm-block-countdown';
    cd.textContent = '3';
    msg.append('Redirecting to approved LLM in ', cd, 's\u2026');
    card.appendChild(msg);
  } else {
    const contact = document.createElement('p');
    contact.className = 'hellm-block-contact';
    contact.textContent = 'Contact your administrator for access.';
    card.appendChild(contact);
  }

  overlay.appendChild(card);

  function mount() {
    (document.body || document.documentElement).appendChild(overlay);
    if (redirectUrl) {
      let count = 3;
      const cdEl = card.querySelector('.hellm-block-countdown');
      const iv = setInterval(() => {
        count--;
        if (cdEl) cdEl.textContent = count;
        if (count <= 0) { clearInterval(iv); location.href = redirectUrl; }
      }, 1000);
    }
  }

  if (document.body) {
    mount();
  } else {
    document.addEventListener('DOMContentLoaded', mount);
  }
}

// ── Banners ───────────────────────────────────────────────────────────────────
function removeWarnBanner() {
  warnBannerEl?.remove();
  warnBannerEl = null;
  document.getElementById('hellm-overlay')?.remove();
}

const FRIENDLY_KEYWORD_MAP = {
  'password': 'Password', 'confidential': 'Confidential', 'secret': 'Secret',
  'api key': 'API Key', 'private key': 'Private Key', 'drop table': 'SQL Injection',
  'file_upload': 'File Upload', 'credit card': 'Credit Card',
};

// Rule label/keyword are admin-authored policy strings pushed from the server. They
// must never reach innerHTML unescaped — otherwise a rule named e.g.
// `<img src=x onerror=...>` becomes stored XSS executing in every employee's AI tab.
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function getFriendlyName(rule) {
  if (rule.label) return rule.label;
  const kw = rule.keyword;
  const lower = kw.toLowerCase();
  if (FRIENDLY_KEYWORD_MAP[lower]) return FRIENDLY_KEYWORD_MAP[lower];
  if (kw.includes('\\d{3}-\\d{2}'))            return 'SSN';
  if (kw.includes('[2-9]{1}[0-9]{3}'))         return 'Aadhaar Number';
  if (kw.includes('[6-9]\\d{9}') || kw.includes('\\d{3}\\)?')) return 'Phone Number';
  if (kw.includes('\\d{4}') && kw.split('\\d{4}').length > 2)  return 'Credit Card';
  if (isRegexPattern(kw)) return 'Sensitive Data';
  return kw;
}

function showBlockedBanner(rules) {
  removeWarnBanner();
  const names = rules.map(r => `"${escapeHtml(getFriendlyName(r))}"`).join(', ');
  const div = document.createElement('div');
  div.id = 'hellm-warn';
  div.innerHTML = `
    <strong>heLLM — Message Blocked</strong>
    Prohibited content detected: <em>${names}</em>
    <div class="hellm-btn-row"><button id="hellm-cancel">Dismiss</button></div>
  `;
  document.body.appendChild(div);
  warnBannerEl = div;
  div.querySelector('#hellm-cancel').addEventListener('click', removeWarnBanner);
}

function showWarnBanner(rules, onProceed) {
  removeWarnBanner();

  const overlay = document.createElement('div');
  overlay.id = 'hellm-overlay';
  document.body.appendChild(overlay);

  const modal = document.createElement('div');
  modal.id = 'hellm-warn-modal';
  const keywordHtml = rules.map(r => `<span class="hellm-warn-keyword">"${escapeHtml(getFriendlyName(r))}"</span>`).join(', ');
  modal.innerHTML = `
    <div class="hellm-warn-header">
      <span class="hellm-warn-icon">⚠</span>
      <p class="hellm-warn-title">Sensitive Content Detected</p>
    </div>
    <div class="hellm-warn-body">Keyword detected: ${keywordHtml}</div>
    <div class="hellm-warn-buttons">
      <button class="hellm-btn-proceed">Proceed anyway</button>
      <button class="hellm-btn-cancel">Cancel</button>
    </div>
  `;
  document.body.appendChild(modal);
  warnBannerEl = modal;

  modal.querySelector('.hellm-btn-proceed').addEventListener('click', () => { removeWarnBanner(); onProceed(); });
  modal.querySelector('.hellm-btn-cancel').addEventListener('click', removeWarnBanner);
  overlay.addEventListener('click', removeWarnBanner);
}

// ── Redaction helpers ─────────────────────────────────────────────────────────
function matchesPattern(text, rule) {
  return ruleMatches(text, rule);
}

function redactMatches(text, rules) {
  let redacted = text;
  for (const rule of rules) {
    redacted = replaceMatches(redacted, rule, m => '\u2588'.repeat(m.length));
  }
  // Also apply built-in PII patterns
  for (const { re } of PII_PATTERNS) {
    re.lastIndex = 0;
    redacted = redacted.replace(re, m => '\u2588'.repeat(m.length));
  }
  return redacted;
}

function getInputElement() {
  if (!config) return null;
  for (const sel of config.inputSelectors) {
    const el = document.querySelector(sel);
    if (el) return el;
  }
  return null;
}

function setInputText(el, text) {
  if (!el) return false;
  try {
    console.log('[heLLM] before redact:', el.innerText);
    if (el.isContentEditable) {
      el.focus();

      // Approach 1: execCommand via Selection API
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(el);
      selection.removeAllRanges();
      selection.addRange(range);
      document.execCommand('insertText', false, text);

      const current = (el.innerText || el.textContent || '').trim();
      if (current === text.trim()) {
        console.log('[heLLM] setInputText success via execCommand');
        console.log('[heLLM] after redact:', el.innerText);
        return true;
      }

      // Approach 2: textContent on innermost container + synthetic events
      const inner = el.querySelector('p') || el.querySelector('div') || el;
      inner.textContent = text;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, data: text }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      console.log('[heLLM] setInputText via textContent');

      // Approach 3: walk all text nodes and replace directly
      if ((el.innerText || el.textContent || '').trim() !== text.trim()) {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const textNodes = [];
        let node;
        while ((node = walker.nextNode())) textNodes.push(node);
        if (textNodes.length > 0) {
          textNodes[0].nodeValue = text;
          for (let i = 1; i < textNodes.length; i++) textNodes[i].nodeValue = '';
        } else {
          el.textContent = text;
        }
        el.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, data: text }));
        console.log('[heLLM] setInputText via text node walk');
      }

      console.log('[heLLM] after redact:', el.innerText);
      return true;
    } else {
      el.value = text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      console.log('[heLLM] after redact:', el.value);
      return true;
    }
  } catch (e) {
    console.error('[heLLM] setInputText failed:', e);
    return false;
  }
}

let redactNoticeTimer = null;

function showRedactNotice(rules) {
  const names = rules?.length ? rules.map(r => getFriendlyName(r)).join(', ') : '';
  const label = names ? `\uD83D\uDEE1 Redacted: ${names} \u2014 message sent safely` : '\uD83D\uDEE1 Sensitive data redacted \u2014 message sent safely';
  let el = document.getElementById('hellm-redact-notice');
  if (!el) {
    el = document.createElement('div');
    el.id = 'hellm-redact-notice';
    document.body.appendChild(el);
  }
  el.textContent = label;
  clearTimeout(redactNoticeTimer);
  redactNoticeTimer = setTimeout(() => {
    document.getElementById('hellm-redact-notice')?.remove();
    redactNoticeTimer = null;
  }, 3000);
}

// ── Keyword scanning ──────────────────────────────────────────────────────────
const ACTION_PRIORITY = { hard_block: 4, warn: 3, redact: 2, silent_log: 1 };

// When multiple rules match the same keyword, keep only the highest-priority action.
function resolveAction(matchingRules) {
  return matchingRules.sort(
    (a, b) => (ACTION_PRIORITY[b.action] || 0) - (ACTION_PRIORITY[a.action] || 0)
  )[0];
}

function scanText(text) {
  if (!policy?.rules?.length) return { hard: [], warn: [], silent: [], redact: [] };

  // Group matching rules by keyword so duplicates resolve to highest priority.
  const byKeyword = new Map();
  for (const rule of policy.rules) {
    console.log('[heLLM] checking rule:', rule.keyword, 'against:', text.slice(0, 50));
    if (!matchesPattern(text, rule)) continue;
    const key = rule.keyword?.toLowerCase() ?? rule.id;
    if (!byKeyword.has(key)) byKeyword.set(key, []);
    byKeyword.get(key).push(rule);
  }

  const hard = [], warn = [], silent = [], redact = [];
  for (const group of byKeyword.values()) {
    const rule = resolveAction(group);
    if      (rule.action === 'hard_block') hard.push(rule);
    else if (rule.action === 'warn')       warn.push(rule);
    else if (rule.action === 'redact')     redact.push(rule);
    else                                   silent.push(rule);
  }
  return { hard, warn, silent, redact };
}

function reportViolations(rules, text, action, originalText, redactedText) {
  if (!isExtensionValid()) {
    console.warn('[heLLM] Cannot report — context invalid');
    showRefreshBanner();
    return;
  }
  // The background adds the user's email and name; sending directly keeps a
  // report from being lost if the page moves on (a submit, an SPA route change)
  // before an extra storage round-trip returns.
  {
    for (const rule of rules) {
      try {
        chrome.runtime.sendMessage({
          type: 'REPORT_VIOLATION',
          payload: {
            rule_id: rule.id,
            rule_type: rule.rule_type,
            keyword: rule.keyword,
            action,
            url: location.href,
            snippet: text.slice(0, 200),
            original_snippet: originalText?.slice(0, 500),
            redacted_snippet: redactedText?.slice(0, 500),
            timestamp: new Date().toISOString(),
            user_email: null,
            user_name:  null,
          }
        }, () => {
          if (chrome.runtime.lastError) {
            const msg = chrome.runtime.lastError.message || '';
            console.warn('[heLLM] sendMessage error:', msg);
            if (msg.includes('Extension context invalidated') || msg.includes('context invalid')) {
              showRefreshBanner();
            }
          }
        });
      } catch (e) {
        console.warn('[heLLM] reportViolations error:', e);
      }
    }
  }
}

// ── Input helpers ─────────────────────────────────────────────────────────────
function getInputText() {
  if (!config) return '';
  for (const sel of config.inputSelectors) {
    const el = document.querySelector(sel);
    if (el) return (el.value || el.innerText || '').trim();
  }
  return '';
}

// ── Submit interception ───────────────────────────────────────────────────────
function handleSubmitAttempt(proceed) {
  if (!enabled || !policy) return proceed?.();
  const text = getInputText();
  const { hard, warn, silent, redact } = scanText(text);

  if (silent.length) reportViolations(silent, text, 'silent_log');

  console.log(`[heLLM content] Checking text: "${text.slice(0, 80)}…"`);

  if (hard.length) {
    console.log(`[heLLM content] Hard block triggered. Keywords: ${hard.map(r => r.keyword).join(', ')}`);
    reportViolations(hard, text, 'hard_block');
    showBlockedBanner(hard);
    return;
  }

  if (warn.length) {
    console.log(`[heLLM content] Warn triggered. Keywords: ${warn.map(r => r.keyword).join(', ')}`);
    reportViolations(warn, text, 'warn');
    showWarnBanner(warn, () => proceed?.());
    return;
  }

  if (redact.length) {
    console.log(`[heLLM content] Redact triggered. Rules: ${redact.map(r => r.keyword).join(', ')}`);
    const redactedText = redactMatches(text, redact);
    const el = getInputElement();

    if (el) {
      console.log('[heLLM] before redact:', el.innerText || el.textContent);

      // Clear the input completely then re-type the redacted text
      el.focus();
      if (el.isContentEditable) {
        el.innerHTML = '';
      } else {
        el.value = '';
      }
      el.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true }));

      // Brief pause so the framework registers the empty state, then insert redacted text
      setTimeout(() => {
        el.focus();
        document.execCommand('insertText', false, redactedText);

        // If execCommand didn't work, fall back to textContent
        const after = (el.innerText || el.textContent || '').trim();
        if (after !== redactedText.trim()) {
          el.textContent = redactedText;
          el.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, data: redactedText }));
        }

        console.log('[heLLM] after redact:', el.innerText || el.textContent);
        showRedactNotice(redact);
        reportViolations(redact, redactedText, 'redact', text, redactedText);

        // Programmatically click the send button
        setTimeout(() => {
          const sendSel = config?.submitSelectors?.join(',');
          const sendBtn = sendSel ? document.querySelector(sendSel) : null;
          if (sendBtn) {
            console.log('[heLLM] clicking send button after redaction');
            sendBtn.click();
          } else {
            proceed?.();
          }
        }, 100);
      }, 50);
    } else {
      showRedactNotice(redact);
      reportViolations(redact, redactedText, 'redact', text, redactedText);
      proceed?.();
    }
    return;
  }

  if (silent.length) {
    console.log(`[heLLM content] Silent log triggered. Keywords: ${silent.map(r => r.keyword).join(', ')}`);
  }

  console.log('[heLLM content] No blocking rules matched — proceeding.');
  proceed?.();
}

function attachSubmitListener() {
  if (submitIntercepted || !config) return;

  document.addEventListener('click', (e) => {
    if (!e.isTrusted || !enabled) return; // ignore programmatic clicks to prevent recursive interception
    const matchedSel = config.submitSelectors.find(s => e.target.closest(s));
    if (!matchedSel) return;
    const btn = e.target.closest(matchedSel);
    e.stopImmediatePropagation();
    e.preventDefault();
    handleSubmitAttempt(() => btn.click());
  }, true);

  document.addEventListener('keydown', (e) => {
    if (!e.isTrusted || !enabled || e.key !== 'Enter' || e.shiftKey) return; // ignore programmatic keypresses
    const active = document.activeElement;
    if (!active) return;
    const isInput = active.isContentEditable ||
      active.tagName === 'TEXTAREA' ||
      config.inputSelectors.some(s => { try { return active.matches(s); } catch { return false; } });
    if (!isInput) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    handleSubmitAttempt(() => {
      active.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter', code: 'Enter', bubbles: true, cancelable: true
      }));
    });
  }, true);

  submitIntercepted = true;
}

// ── MutationObserver ──────────────────────────────────────────────────────────
function startObserver() {
  if (!document.body) {
    document.addEventListener('DOMContentLoaded', startObserver);
    return;
  }
  if (observer) return;
  try {
    observer = new MutationObserver(() => {
      if (!enabled) return;
      hideUploadTriggers();
      hideUploadItems();
      disableFileInputs();
      // ChatGPT/Gemini render menus asynchronously — re-check after short delays
      setTimeout(hideUploadItems, 100);
      setTimeout(hideUploadItems, 300);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    console.log('[heLLM] Observer started');
  } catch (e) {
    console.warn('[heLLM] Observer error:', e);
  }
  if (enabled) {
    hideUploadTriggers();
    hideUploadItems();
    disableFileInputs();
  }
}

function stopObserver() {
  observer?.disconnect();
  observer = null;
  showUploadItems();
}

// ── Hide upload trigger buttons (the + / paperclip buttons that open the menu) ─
// Hiding the trigger is more reliable than hiding items after the menu renders.
function hideUploadTriggers() {
  if (!isFileUploadBlocked()) return;
  const TRIGGER_SELECTORS = [
    'button[aria-label="Attach files"]',
    'button[aria-label*="attach" i]',
    'button[aria-label*="upload" i]',
    'button[aria-label*="Add files" i]',
    'button[data-testid*="attach"]',
    'button[aria-label="Open upload file menu"]',
    'label[data-testid*="upload"]',
  ];
  TRIGGER_SELECTORS.forEach(sel => {
    document.querySelectorAll(sel).forEach(el => {
      el.setAttribute('style', 'display:none !important;');
      console.log('[heLLM] Hidden trigger:', sel);
    });
  });
}

// ── Menu-specific watcher — detects Radix UI portals + standard menus ─────────
function startMenuWatcher() {
  if (menuWatcher || !document.body) return;
  menuWatcher = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== 1) continue;
        const isMenu =
          node.getAttribute?.('role') === 'menu' ||
          node.getAttribute?.('role') === 'menuitem' ||
          node.getAttribute?.('role') === 'presentation' ||
          node.hasAttribute?.('data-radix-menu-content') ||
          node.hasAttribute?.('data-radix-popper-content-wrapper') ||
          node.querySelector?.('[role="menuitem"]');
        if (isMenu) {
          hideUploadTriggers();
          hideUploadItems();
          setTimeout(hideUploadItems, 50);
          setTimeout(hideUploadItems, 150);
          setTimeout(hideUploadItems, 300);
          return;
        }
      }
    }
  });
  menuWatcher.observe(document.body, { childList: true, subtree: true });
  console.log('[heLLM] Menu watcher started');
}

function stopMenuWatcher() {
  menuWatcher?.disconnect();
  menuWatcher = null;
}

// ── Enable / disable ──────────────────────────────────────────────────────────
function applyEnabled(val) {
  enabled = val;
  syncUploadGuard();
  if (val) {
    console.log('[heLLM] loaded on:', window.location.hostname);
    injectStyle();
    startObserver();
    startMenuWatcher();
    attachSubmitListener();
    attachUploadBlockers();
    refreshPolicy();
    scheduleRetryAttach();
  } else {
    stopObserver();
    stopMenuWatcher();
    removeWarnBanner();
  }
}

// ── Retry attach (for slow-loading SPAs like Gemini) ─────────────────────────
function scheduleRetryAttach() {
  let retries = 0;
  const interval = setInterval(() => {
    const el = getInputElement();
    if (el) {
      console.log('[heLLM] input element found:', el.tagName, el.className.slice(0, 60));
      // Re-ensure observer is running (body may not have existed on first call)
      if (!observer) startObserver();
      clearInterval(interval);
      return;
    }
    if (++retries >= 20) {
      console.warn('[heLLM] input element not found after 10s — giving up');
      clearInterval(interval);
    }
  }, 500);
}

// ── Init ──────────────────────────────────────────────────────────────────────

// Early LLM block check — runs immediately at document_start before the page
// renders, so blocked sites show the overlay before any content is visible.
chrome.runtime.sendMessage({ type: 'GET_LLM_STATUS', url: location.href }, (resp) => {
  if (!resp?.ok || !resp.llm) return;
  const { status, name, action_on_block, redirect_to } = resp.llm;
  console.log(`[heLLM content] LLM status: ${name} → ${status}`);
  if (status === 'warn') { showWarnNotice(name); return; }
  if (status !== 'blocked') return;
  const redirect = action_on_block === 'redirect' ? safeRedirect(redirect_to) : null;
  if (redirect) {
    console.log(`[heLLM content] Redirecting to: ${redirect}`);
    location.href = redirect;
  } else {
    console.log(`[heLLM content] Showing block overlay for: ${name}`);
    showBlockOverlay(name, null);
  }
});

chrome.storage.sync.get({ [STORAGE_KEY]: true }, ({ [STORAGE_KEY]: val }) => {
  applyEnabled(val);
});

setInterval(() => { if (enabled) refreshPolicy(); }, POLICY_REFRESH_MS);

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'SET_ENABLED') applyEnabled(msg.enabled);
  if (msg.type === 'SHOW_BLOCK_OVERLAY') showBlockOverlay(msg.llmName, safeRedirect(msg.redirectUrl));
  if (msg.type === 'SHOW_SCAN_RESULTS') showScanResultsModal(msg.payload);
});

// ── Right-click scan results modal ───────────────────────────────────────────
function showScanResultsModal(payload) {
  document.getElementById('hellm-scan-modal')?.remove();
  document.getElementById('hellm-scan-backdrop')?.remove();
  document.getElementById('hellm-scan-style')?.remove();

  const { matches } = payload;
  const logoUrl = chrome.runtime.getURL('hellm-logo.png');

  // Scoped styles
  const style = document.createElement('style');
  style.id = 'hellm-scan-style';
  style.textContent = `
    #hellm-scan-backdrop {
      position:fixed;top:0;left:0;right:0;bottom:0;
      background:rgba(0,0,0,0.6);z-index:2147483646;
      animation:hellm-fade-in .15s ease;
    }
    #hellm-scan-modal {
      position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);
      background:#0f1117;border:1px solid rgba(255,255,255,0.08);border-radius:14px;
      box-shadow:0 25px 80px rgba(0,0,0,0.5);z-index:2147483647;
      max-width:440px;width:90%;overflow:hidden;
      font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
      animation:hellm-slide-up .2s ease;
    }
    #hellm-scan-modal .hellm-scan-header {
      padding:16px 20px;display:flex;align-items:center;gap:10px;
      border-bottom:1px solid rgba(255,255,255,0.06);
    }
    #hellm-scan-modal .hellm-scan-logo {
      height:20px;width:auto;filter:brightness(0) invert(1);flex-shrink:0;
    }
    #hellm-scan-modal .hellm-scan-brand {
      font-size:11px;font-weight:600;color:#9ca3af;letter-spacing:1.2px;
      text-transform:uppercase;
    }
    #hellm-scan-modal .hellm-scan-body { padding:20px; }
    #hellm-scan-modal .hellm-scan-status {
      display:flex;align-items:center;gap:12px;margin-bottom:14px;
    }
    #hellm-scan-modal .hellm-scan-dot {
      width:10px;height:10px;border-radius:50%;flex-shrink:0;
    }
    #hellm-scan-modal .hellm-scan-dot.green { background:#16a34a;box-shadow:0 0 8px rgba(22,163,74,0.5); }
    #hellm-scan-modal .hellm-scan-dot.red   { background:#ef4444;box-shadow:0 0 8px rgba(239,68,68,0.5); }
    #hellm-scan-modal .hellm-scan-title {
      font-size:16px;font-weight:700;margin:0;
    }
    #hellm-scan-modal .hellm-scan-title.green { color:#16a34a; }
    #hellm-scan-modal .hellm-scan-title.red   { color:#ef4444; }
    #hellm-scan-modal .hellm-scan-desc {
      font-size:13px;color:#6b7280;line-height:1.5;margin-bottom:16px;
    }
    #hellm-scan-modal .hellm-scan-match {
      background:rgba(239,68,68,0.08);border-left:3px solid #ef4444;
      padding:10px 12px;border-radius:0 6px 6px 0;margin-bottom:6px;
    }
    #hellm-scan-modal .hellm-scan-match-kw {
      font-size:13px;font-weight:600;color:#f9fafb;
    }
    #hellm-scan-modal .hellm-scan-match-meta {
      font-size:11px;color:#6b7280;margin-top:3px;
    }
    #hellm-scan-modal .hellm-scan-action-badge {
      display:inline-block;padding:1px 6px;border-radius:4px;font-size:10px;
      font-weight:600;text-transform:uppercase;letter-spacing:0.5px;
    }
    #hellm-scan-modal .hellm-scan-action-badge.hard_block { background:rgba(239,68,68,0.15);color:#ef4444; }
    #hellm-scan-modal .hellm-scan-action-badge.warn       { background:rgba(217,119,6,0.15);color:#d97706; }
    #hellm-scan-modal .hellm-scan-action-badge.redact     { background:rgba(13,148,136,0.15);color:#0d9488; }
    #hellm-scan-modal .hellm-scan-action-badge.silent_log { background:rgba(107,114,128,0.15);color:#6b7280; }
    #hellm-scan-modal .hellm-scan-footer {
      padding:12px 20px;border-top:1px solid rgba(255,255,255,0.06);
      display:flex;justify-content:flex-end;
    }
    #hellm-scan-modal .hellm-scan-btn {
      padding:8px 20px;border-radius:8px;border:none;font-size:13px;
      font-weight:600;cursor:pointer;transition:opacity .15s;
      font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
    }
    #hellm-scan-modal .hellm-scan-btn:hover { opacity:0.85; }
    #hellm-scan-modal .hellm-scan-btn.green { background:#16a34a;color:#fff; }
    #hellm-scan-modal .hellm-scan-btn.muted {
      background:transparent;border:1px solid rgba(255,255,255,0.1);color:#9ca3af;
    }
    #hellm-scan-modal .hellm-scan-list {
      max-height:200px;overflow-y:auto;margin-bottom:4px;
    }
    #hellm-scan-modal .hellm-scan-list::-webkit-scrollbar { width:4px; }
    #hellm-scan-modal .hellm-scan-list::-webkit-scrollbar-thumb { background:#374151;border-radius:2px; }
    @keyframes hellm-fade-in { from{opacity:0} to{opacity:1} }
    @keyframes hellm-slide-up { from{opacity:0;transform:translate(-50%,-48%)} to{opacity:1;transform:translate(-50%,-50%)} }
  `;
  (document.head || document.documentElement).appendChild(style);

  const backdrop = document.createElement('div');
  backdrop.id = 'hellm-scan-backdrop';

  const modal = document.createElement('div');
  modal.id = 'hellm-scan-modal';

  // Header
  var headerHtml =
    '<div class="hellm-scan-header">' +
      '<img class="hellm-scan-logo" src="' + logoUrl + '" alt="heLLM" onerror="this.style.display=\'none\'" />' +
      '<span class="hellm-scan-brand">Scan Results</span>' +
    '</div>';

  // Body
  var bodyHtml = '';
  if (matches.length === 0) {
    bodyHtml =
      '<div class="hellm-scan-body">' +
        '<div class="hellm-scan-status">' +
          '<div class="hellm-scan-dot green"></div>' +
          '<h3 class="hellm-scan-title green">All Clear</h3>' +
        '</div>' +
        '<p class="hellm-scan-desc">' +
          'No matches found with your active security rules. This text is safe to share with AI tools.' +
        '</p>' +
      '</div>';
  } else {
    var listHtml = '';
    for (var i = 0; i < matches.length; i++) {
      var m = matches[i];
      var actionClass = (m.rule.action || 'silent_log').replace(/[^a-z_]/g, '');
      var actionLabel = m.rule.action === 'hard_block' ? 'Block' :
                        m.rule.action === 'warn' ? 'Warn' :
                        m.rule.action === 'redact' ? 'Redact' : 'Log';
      listHtml +=
        '<div class="hellm-scan-match">' +
          '<div class="hellm-scan-match-kw">' + escapeHtml(m.rule.label || m.rule.keyword) + '</div>' +
          '<div class="hellm-scan-match-meta">' +
            m.count + ' match' + (m.count > 1 ? 'es' : '') +
            ' &nbsp;\u00B7&nbsp; ' +
            '<span class="hellm-scan-action-badge ' + actionClass + '">' + actionLabel + '</span>' +
          '</div>' +
        '</div>';
    }
    bodyHtml =
      '<div class="hellm-scan-body">' +
        '<div class="hellm-scan-status">' +
          '<div class="hellm-scan-dot red"></div>' +
          '<h3 class="hellm-scan-title red">' +
            matches.length + ' Issue' + (matches.length > 1 ? 's' : '') + ' Found' +
          '</h3>' +
        '</div>' +
        '<p class="hellm-scan-desc">' +
          'This text would trigger the following rules if pasted into a supported AI tool:' +
        '</p>' +
        '<div class="hellm-scan-list">' + listHtml + '</div>' +
      '</div>';
  }

  // Footer
  var footerHtml =
    '<div class="hellm-scan-footer">' +
      '<button class="hellm-scan-btn ' + (matches.length === 0 ? 'green' : 'muted') + '" id="hellm-scan-close">Close</button>' +
    '</div>';

  modal.innerHTML = headerHtml + bodyHtml + footerHtml;

  document.body.appendChild(backdrop);
  document.body.appendChild(modal);

  function closeModal() { modal.remove(); backdrop.remove(); style.remove(); }
  document.getElementById('hellm-scan-close').addEventListener('click', closeModal);
  backdrop.addEventListener('click', closeModal);
  document.addEventListener('keydown', function escHandler(e) {
    if (e.key === 'Escape') { closeModal(); document.removeEventListener('keydown', escHandler); }
  });
}

} // end isExtensionValid() else block
