// heLLM Guard popup (v2). Two views: sign-in and the signed-in dashboard.
// Every value placed in the page goes through textContent (CLAUDE.md rule 9).
import { API_BASE as DEFAULT_API_BASE, CONSOLE_URL, platformFromUrl } from '../lib/config.js';
import { getApiBase, getEnrolmentKey } from '../lib/managed.js';
import { carryBlockedReason } from '../lib/carry.js';
import { SOURCE_LABELS } from '../lib/adapters/index.js';
import { KEYS } from '../lib/storage.js';
import { buildLoginRequest, applyLoginResponse, signOut } from '../lib/session.js';
import { matchLlm, accessFor } from '../lib/llm-access.js';
import { todayCount } from '../lib/activity.js';

let API_BASE = DEFAULT_API_BASE;
const ENABLED_KEY = 'hellm_enabled';
const NOTICE_KEY = 'hellm_temp_notice_dismissed';
const $ = (id) => document.getElementById(id);

// ── Small helpers ─────────────────────────────────────────────────────────────

function ago(ms) {
  if (!ms) return 'never';
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr ago`;
  return `${Math.round(h / 24)} d ago`;
}

function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2200);
}

function setRing(el, state) {
  el.className = el.className.replace(/\bis-\w+\b/g, '').trim() + ' is-' + state;
}

async function getToken() {
  const data = await chrome.storage.local.get(KEYS.TOKEN);
  return data[KEYS.TOKEN] || null;
}

const isAuthFailure = (status) => status === 401 || status === 403;

// A 401/403 means the session is over: drop the token (the background does the
// same for its own calls) and remember why, so the sign-in view can say so.
async function clearSession(status, context) {
  await chrome.storage.local.remove([KEYS.TOKEN, KEYS.USER_NAME, KEYS.USER_ORG]);
  if (status) await chrome.storage.local.set({ [KEYS.AUTH_ERROR]: { status, context, at: Date.now() } });
}

// An expired enrolled session renews through the background, never via login.
async function recoverEnrolled() {
  const stored = await chrome.storage.local.get(KEYS.AUTH_KIND);
  if (stored[KEYS.AUTH_KIND] !== 'enrolled') return false;
  const r = await chrome.runtime.sendMessage({ type: 'ENROL_NOW', force: true }).catch(() => null);
  return !!r && r.status === 'enrolled';
}

// { user } | { authFailed, status } | { unreachable }. Only an auth failure ends
// the session: an outage must not sign the employee out.
async function validateToken(token) {
  try {
    const res = await fetch(API_BASE + '/auth/me', { headers: { Authorization: 'Bearer ' + token } });
    if (isAuthFailure(res.status)) return { authFailed: true, status: res.status };
    if (!res.ok) return { unreachable: true };
    return { user: (await res.json()).user };
  } catch {
    return { unreachable: true };
  }
}

async function authedFetch(path, opts = {}) {
  const token = await getToken();
  if (!token) { await showSignedOut('expired'); return null; }
  const res = await fetch(API_BASE + path, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + token } });
  if (isAuthFailure(res.status) && await recoverEnrolled()) return authedFetch(path, opts);
  if (isAuthFailure(res.status)) {
    await clearSession(res.status, path);
    await showSignedOut(res.status === 403 ? 'revoked' : 'expired');
    return null;
  }
  return res;
}

function showView(which) {
  $('view-signin').hidden = which !== 'signin';
  $('view-main').hidden = which !== 'main';
  $('hdr-actions').hidden = which !== 'main';
  $('hdr-pill').hidden = which !== 'signin';
}

// ── Signed out ────────────────────────────────────────────────────────────────

const SIGNED_OUT = {
  fresh:       { title: 'Sign in', sub: "Sign in with your work account to apply your organisation's rules.", pill: 'Paused', ring: 'paused' },
  welcome:     { title: 'Welcome back', sub: null, pill: 'Paused', ring: 'paused' },
  expired:     { title: 'Session expired', sub: "Your organisation's rules are not applied in this browser until you sign in again.", pill: 'Paused', ring: 'paused' },
  revoked:     { title: 'Signed out', sub: 'Your access was revoked or your account is inactive. Contact your administrator.', pill: 'Paused', ring: 'paused' },
  unreachable: { title: 'Cannot reach heLLM', sub: 'Protection continues with the last synced policy. Try again shortly.', pill: 'Offline', ring: 'paused' },
  device:      { title: 'Personal protection on', sub: "Built-in rules are protecting this browser. Sign in to use your organisation's rules.", pill: 'Personal', ring: 'ok' },
};

let signinKind = 'fresh';

async function showSignedOut(kind) {
  signinKind = kind;
  const s = SIGNED_OUT[kind];
  showView('signin');
  $('si-form').hidden = false;
  $('si-success').hidden = true;
  $('si-help').hidden = false;
  $('login-password').value = '';
  $('login-error').textContent = '';
  $('si-title').textContent = s.title;
  $('si-sub').textContent = s.sub ?? '';
  $('hdr-pill-text').textContent = s.pill;
  $('hdr-pill').classList.toggle('ok', s.ring === 'ok');
  setRing($('si-ring'), s.ring);
  const stored = await chrome.storage.local.get(KEYS.USER_ORG);
  $('hdr-sub').textContent = kind === 'device' ? 'Personal workspace' : (stored[KEYS.USER_ORG] || 'Not signed in');
  updateSigninButton();
}

function updateSigninButton(busy = false) {
  const has = $('login-password').value.length > 0;
  $('login-btn').disabled = busy || !has;
  $('login-btn').textContent = busy ? 'Signing in…' : 'Sign in';
  $('si-helper').textContent = busy ? 'Checking your details…'
    : has ? "Your organisation's rules apply as soon as you sign in."
    : 'Enter your password to continue.';
}

async function prefillEmail() {
  const stored = await chrome.storage.local.get([KEYS.USER_EMAIL, 'hellm_email_source', KEYS.AUTH_ERROR]);
  let email = stored[KEYS.USER_EMAIL] || null;
  let source = stored.hellm_email_source || null;
  if (!email) {
    try {
      const info = await chrome.identity.getProfileUserInfo({ accountStatus: 'ANY' });
      if (info && info.email) {
        email = info.email;
        source = 'auto';
        await chrome.storage.local.set({ [KEYS.USER_EMAIL]: email, hellm_user_id: info.id, hellm_email_source: 'auto' });
      }
    } catch { /* identity unavailable */ }
  }
  if (!email) { $('login-email').focus(); return; }
  $('login-email').value = email;
  $('email-status').textContent = source === 'auto' ? 'Taken from your Chrome profile' : '';
  if (signinKind === 'fresh') {
    signinKind = 'welcome';
    $('si-title').textContent = SIGNED_OUT.welcome.title;
    $('si-sub').textContent = email;
  }
  $('login-password').focus();
}

function setupSignin() {
  const passEl = $('login-password');
  passEl.addEventListener('input', () => updateSigninButton());
  $('pw-eye').addEventListener('click', () => {
    const show = passEl.type === 'password';
    passEl.type = show ? 'text' : 'password';
    $('pw-eye').setAttribute('aria-pressed', String(show));
    $('pw-eye').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  });
  $('forgot-link').addEventListener('click', (e) => {
    e.preventDefault();
    chrome.tabs.create({ url: CONSOLE_URL + '/forgot-password' });
  });

  $('si-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('login-email').value.trim();
    const password = passEl.value;
    if (!email || !password) { $('login-error').textContent = 'Enter your email and password.'; return; }
    const ring = $('si-ring');
    const before = SIGNED_OUT[signinKind].ring;
    $('login-error').textContent = '';
    updateSigninButton(true);
    setRing(ring, 'busy');
    try {
      // The login also claims this install's device: the request carries the
      // device_id and the current token as proof of possession (lib/session.js).
      const spec = await buildLoginRequest({ email, password });
      const res = await fetch(API_BASE + '/auth/login', { method: 'POST', headers: spec.headers, body: JSON.stringify(spec.body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error === 'Invalid credentials' ? 'That email and password do not match.' : (data.error || 'Sign-in failed.'));

      // Password token replaces the device token; a refused claim rotates the
      // device id so this browser becomes a fresh anonymous device later.
      await applyLoginResponse(data, { email });
      const check = await validateToken(data.token);
      if (check.authFailed) {
        await clearSession(check.status, '/auth/me');
        throw new Error('Signed in, but the server rejected the session. Contact your administrator.');
      }
      await chrome.runtime.sendMessage({ type: 'REFETCH_POLICY' }).catch(() => null);
      await showSigninSuccess(check.user || null);
    } catch (err) {
      setRing(ring, before);
      $('login-error').textContent = err.message;
      updateSigninButton(false);
    }
  });
}

async function showSigninSuccess(user) {
  setRing($('si-ring'), 'done');
  $('si-title').textContent = 'You are protected';
  $('si-sub').textContent = user?.org_name ? `Signed in to ${user.org_name}.` : 'Signed in.';
  $('hdr-pill-text').textContent = 'Protected';
  $('hdr-pill').classList.add('ok');
  const stored = await chrome.storage.local.get([KEYS.RULES, KEYS.LLMS]);
  const rules = stored[KEYS.RULES] || [];
  const llms = stored[KEYS.LLMS] || [];
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const here = matchLlm(tab?.url, llms);
  const list = $('si-checks');
  list.replaceChildren(...[
    `Policy loaded: ${rules.filter((r) => r.action !== 'silent_log').length} rules`,
    `${llms.length} AI platform${llms.length === 1 ? '' : 's'} monitored`,
    here ? `This ${here.name} tab is protected` : 'Every AI tool tab is protected',
  ].map((t) => { const li = document.createElement('li'); li.textContent = t; return li; }));
  $('si-form').hidden = true;
  $('si-help').hidden = true;
  $('si-success').hidden = false;
  $('si-open').onclick = () => initMain(user);
  $('si-open').focus();
}

// ── Signed in ─────────────────────────────────────────────────────────────────

let current = { user: null, tab: null, enabled: true, isAdmin: false };

async function initMain(user) {
  showView('main');
  const isAdmin = !!user?.can_access_console;
  const isEnrolled = user?.auth_kind === 'enrolled';
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  let enabled = true;
  if (isAdmin) enabled = (await chrome.storage.sync.get({ [ENABLED_KEY]: true }))[ENABLED_KEY];
  else await chrome.storage.sync.set({ [ENABLED_KEY]: true });
  current = { user, tab: tab || null, enabled, isAdmin };

  // Header and menu
  $('hdr-sub').textContent = user?.org_name || 'Your workspace';
  $('console-btn').hidden = !isAdmin;
  $('menu-console').hidden = !isAdmin;
  $('menu-toggle').hidden = !isAdmin;
  $('menu-password').hidden = isEnrolled;
  $('more-btn').hidden = isEnrolled && !isAdmin;

  // Account
  if (user) {
    $('user-avatar').textContent = initials(user.name || user.email);
    $('user-name').textContent = user.name || user.email;
    $('user-email-display').textContent = user.name ? user.email : (user.org_name || '');
    await chrome.storage.local.set({ [KEYS.USER_EMAIL]: user.email, [KEYS.USER_NAME]: user.name || null, ...(user.org_name ? { [KEYS.USER_ORG]: user.org_name } : {}) });
  }
  // A managed session has no password to change and cannot sign out.
  $('signout-btn').hidden = isEnrolled;
  $('user-managed').hidden = !isEnrolled;

  // Temporary password notice, dismissible for this browser session.
  const dismissed = (await chrome.storage.session?.get(NOTICE_KEY).catch(() => ({})))?.[NOTICE_KEY];
  $('notice-temp').hidden = !(user?.password_needs_reset && !isEnrolled && !dismissed);

  showPanel('main');
  await renderStatus();
  setupCarry();
}

function initials(s) {
  const parts = String(s || '?').split('@')[0].split(/[\s._-]+/).filter(Boolean);
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] || '?').slice(0, 2)).toUpperCase();
}

async function renderStatus() {
  const stored = await chrome.storage.local.get([KEYS.RULES, KEYS.LLMS, KEYS.LAST_SYNC, KEYS.ACTIVITY]);
  const rules = stored[KEYS.RULES] || [];
  const llms = stored[KEYS.LLMS] || [];
  const here = matchLlm(current.tab?.url, llms);
  const access = here ? accessFor(here) : null;

  // Hero
  const ring = $('main-ring');
  const kicker = $('hero-kicker');
  let state, kick, kickCls, title;
  if (!current.enabled) { state = 'off'; kick = 'Paused'; kickCls = 'off'; title = 'Protection is off in this browser'; }
  else if (!here) { state = 'ok'; kick = 'Protected'; kickCls = ''; title = 'Watching your AI tools'; }
  else if (access === 'block') { state = 'blocked'; kick = 'Blocked'; kickCls = 'block'; title = `${here.name} is blocked by policy`; }
  else if (access === 'warn') { state = 'warn'; kick = 'Caution'; kickCls = 'warn'; title = `${here.name} is on the caution list`; }
  else { state = 'ok'; kick = 'Protected'; kickCls = ''; title = `${here.name} is covered`; }
  setRing(ring, state);
  kicker.textContent = kick;
  kicker.className = 'kicker' + (kickCls ? ' ' + kickCls : '');
  $('hero-title').textContent = title;
  $('sync-text').textContent = stored[KEYS.LAST_SYNC] ? `Synced ${ago(stored[KEYS.LAST_SYNC])}` : 'Not synced yet';

  // Rule mix
  const count = (a) => rules.filter((r) => r.action === a).length;
  $('mix-block').textContent = count('hard_block');
  $('mix-warn').textContent = count('warn');
  $('mix-redact').textContent = count('redact');
  // Silent-log rules are left out of every count the employee sees.
  const visible = rules.filter((r) => r.action !== 'silent_log').length;
  $('mix-total').textContent = `${visible} rule${visible === 1 ? '' : 's'} · ${llms.length} platform${llms.length === 1 ? '' : 's'} monitored`;
  const activity = stored[KEYS.ACTIVITY] || null;
  const today = todayCount(activity);
  $('mix-today').textContent = `${today} today`;
  $('mix-today').className = today ? 'faint' : 'ok-text';

  // Latest activity (never silent-log matches; see lib/activity.js)
  const last = activity?.last;
  $('activity').hidden = !last;
  if (last) {
    const verb = { hard_block: 'blocked', warn: 'warned', redact: 'redacted' }[last.action] || 'matched';
    $('act-dot').className = 'dot ' + ({ hard_block: 'block', warn: 'warn', redact: 'redact' }[last.action] || 'log');
    $('act-term').textContent = last.keyword === 'file_upload' ? 'file upload' : last.keyword;
    $('act-text').textContent = `${verb} ${ago(last.at)}${today ? ` · ${today} today` : ''}`;
    $('act-link').hidden = !current.isAdmin;
    $('act-link').onclick = (e) => { e.preventDefault(); chrome.tabs.create({ url: CONSOLE_URL + '/violations' }); };
  }

  // Admin switch label
  $('menu-toggle').textContent = current.enabled ? 'Pause protection in this browser' : 'Resume protection in this browser';
}

// The status hero and account row step aside while a task panel is open, so
// the panel fits Chrome's 600 px popup.
function showPanel(which) {
  $('panel-main').hidden = which !== 'main';
  $('panel-pw').hidden = which !== 'password';
  $('panel-carry').hidden = which !== 'carry';
  $('hero').hidden = which === 'carry';
  $('acct').hidden = which === 'carry';
}

// ── Sync ──────────────────────────────────────────────────────────────────────

function setupSync() {
  $('sync-btn').addEventListener('click', async () => {
    if ($('sync-btn').disabled) return;
    $('sync-btn').disabled = true;
    $('sync-icon').classList.add('spinning');
    $('sync-btn-text').textContent = 'Working';
    $('sync-text').textContent = 'Syncing policy';
    const r = await chrome.runtime.sendMessage({ type: 'REFETCH_POLICY' }).catch(() => null);
    $('sync-icon').classList.remove('spinning');
    $('sync-btn-text').textContent = 'Sync now';
    $('sync-btn').disabled = false;
    if (!(await getToken())) { await showSignedOut('expired'); return; }
    await renderStatus();
    if (!r?.ok) $('sync-text').textContent = 'Sync failed, using last policy';
  });
}

// ── Carry ─────────────────────────────────────────────────────────────────────

const CARRY_STEPS = ['Capture chat', 'Check rules', 'Open target'];

async function setupCarry() {
  const tab = current.tab;
  const source = platformFromUrl(tab?.url);
  const targets = Object.keys(SOURCE_LABELS).filter((p) => p !== source);
  const stored = await chrome.storage.local.get(KEYS.CARRY);
  const blocked = carryBlockedReason(stored[KEYS.CARRY]);
  const note = $('carry-note');
  const unavailable = !source ? `Open a chat in ${Object.values(SOURCE_LABELS).join(', ')} to carry it.` : blocked;
  note.hidden = !unavailable;
  note.textContent = unavailable || '';
  $('carry-progress').hidden = true;

  const wrap = $('carry-targets');
  wrap.hidden = false;
  wrap.style.setProperty('--n', String(targets.length));
  $('carry-choose').disabled = !!unavailable;
  $('carry-choose').hidden = false;
  wrap.replaceChildren(...targets.map((target) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn';
    btn.disabled = !!unavailable;
    const tile = document.createElement('span');
    tile.className = 'tile';
    tile.textContent = SOURCE_LABELS[target][0];
    const name = document.createElement('span');
    name.textContent = SOURCE_LABELS[target];
    btn.append(tile, name);
    btn.addEventListener('click', () => runCarry([target]));
    return btn;
  }));
}

function renderCarrySteps(active, failedAt = -1) {
  $('carry-steps').replaceChildren(...CARRY_STEPS.map((label, i) => {
    const li = document.createElement('li');
    li.textContent = i === 2 ? `Open ${current.carryTarget}` : label;
    if (i === failedAt) li.className = 'failed';
    else if (i < active || active === CARRY_STEPS.length) li.className = 'done';
    else if (i === active) li.className = 'active';
    return li;
  }));
  const pct = failedAt >= 0 ? Math.round((failedAt / CARRY_STEPS.length) * 100) : Math.round((Math.min(active, 3) / 3) * 100);
  $('carry-bar').style.width = `${Math.max(pct, 8)}%`;
  $('carry-bar').classList.toggle('fail', failedAt >= 0);
  $('carry-prog-pct').textContent = `${pct}%`;
}

const listNames = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

// options: { selectedIndices?, refineHint? } from the Carry panel; none means
// the whole conversation.
async function runCarry(targets, options = {}) {
  const names = targets.map((t) => SOURCE_LABELS[t]);
  current.carryTarget = names.length === 1 ? names[0] : `${names.length} tools`;
  showPanel('main');
  $('carry-targets').hidden = true;
  $('carry-choose').hidden = true;
  $('carry-note').hidden = true;
  $('carry-progress').hidden = false;
  $('carry-prog-actions').hidden = true;
  $('carry-prog-title').textContent = `Carrying to ${listNames(names)}`;
  $('carry-prog-note').textContent = '';
  renderCarrySteps(0);
  setTimeout(() => { if ($('carry-prog-actions').hidden) renderCarrySteps(1); }, 600);

  const r = await chrome.runtime.sendMessage({
    type: 'TRANSFER_REQUEST', capture: true, target_platforms: targets, source_tab_id: current.tab.id, options,
  }).catch((e) => ({ ok: false, error: e.message }));
  const results = r?.results ?? [];
  const opened = results.filter((x) => x.ok);
  const failed = results.filter((x) => !x.ok);

  $('carry-prog-actions').hidden = false;
  if (r?.ok) {
    renderCarrySteps(CARRY_STEPS.length);
    const where = listNames(opened.map((x) => SOURCE_LABELS[x.target_platform]));
    const redacted = opened.some((x) => x.policy_action === 'redact');
    let note = redacted ? `Matches were redacted in the copy. Review it in ${where}, then send it yourself.` : `Pasted into ${where}. Review it, then send it yourself.`;
    if (failed.length) note += ` Not sent to ${listNames(failed.map((x) => SOURCE_LABELS[x.target_platform]))}: ${failed[0].error}`;
    $('carry-prog-note').textContent = note;
    const first = opened[0];
    $('carry-open').hidden = !first?.target_tab_id;
    $('carry-open').textContent = `Open ${SOURCE_LABELS[first?.target_platform] ?? ''}`;
    $('carry-open').onclick = () => chrome.tabs.update(first.target_tab_id, { active: true });
  } else {
    const blocked = failed.some((x) => x.blocked);
    renderCarrySteps(1, blocked ? 1 : 0);
    $('carry-prog-note').textContent = failed[0]?.error || r?.error || 'Carry failed.';
    $('carry-open').hidden = true;
  }
  $('carry-done').onclick = () => setupCarry();
}

// ── Carry panel: choose messages and tools ────────────────────────────────────
// The chat is read straight from the tab, locally; nothing reaches the server
// until Carry is pressed, and the rules check runs on the selection only.

const pc = { turns: [], selected: new Set(), targets: new Set(), source: null };

function preview(text) {
  return String(text || '').replace(/\s+/g, ' ').trim().slice(0, 140) || '(empty)';
}

function activePick() {
  const all = pc.turns.map((_, i) => i);
  const sel = pc.selected;
  const only = (role) => all.length > 0 && all.every((i) => (pc.turns[i].role === role) === sel.has(i)) && sel.size > 0;
  if (sel.size === all.length && all.length) return 'all';
  if (sel.size === 0) return 'none';
  if (only('user')) return 'user';
  if (only('assistant')) return 'assistant';
  return null;
}

function renderCarryPanel() {
  const pick = activePick();
  document.querySelectorAll('#pc-chips .chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.pick === pick)));
  $('pc-count').textContent = `${pc.selected.size} of ${pc.turns.length} selected`;
  [...$('pc-turns').children].forEach((li, i) => {
    li.classList.toggle('off', !pc.selected.has(i));
    li.querySelector('input').checked = pc.selected.has(i);
  });
  [...$('pc-targets').children].forEach((b) => b.setAttribute('aria-pressed', String(pc.targets.has(b.dataset.target))));
  $('pc-go').disabled = pc.selected.size === 0 || pc.targets.size === 0;
  $('pc-go').textContent = pc.targets.size > 1 ? `Carry to ${pc.targets.size}` : 'Carry';
}

async function openCarryPanel() {
  const tab = current.tab;
  pc.source = platformFromUrl(tab?.url);
  const aiName = SOURCE_LABELS[pc.source] || 'AI';
  showPanel('carry');
  $('pc-title').textContent = `Carry from ${aiName}`;
  $('pc-count').textContent = '';
  $('pc-loading').hidden = false;
  $('pc-error').textContent = '';
  $('pc-body').hidden = true;
  $('pc-chip-ai').textContent = `Only ${aiName}`;

  const reply = await chrome.tabs.sendMessage(tab.id, { type: 'CAPTURE_FROM_TAB' }).catch(() => null);
  $('pc-loading').hidden = true;
  if (!reply?.ok || !reply.messages?.length) {
    $('pc-error').textContent = reply?.ok ? 'This chat has no messages yet.' : 'Could not read this chat. Reload the page and try again.';
    return;
  }

  pc.turns = reply.messages;
  pc.selected = new Set(pc.turns.map((_, i) => i));
  const targets = Object.keys(SOURCE_LABELS).filter((p) => p !== pc.source);
  pc.targets = new Set(targets.slice(0, 1));

  $('pc-turns').replaceChildren(...pc.turns.map((t, i) => {
    const li = document.createElement('li');
    li.className = 'turn';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.id = `pc-turn-${i}`;
    box.addEventListener('change', () => { box.checked ? pc.selected.add(i) : pc.selected.delete(i); renderCarryPanel(); });
    const who = document.createElement('span');
    who.className = 'who' + (t.role === 'assistant' ? ' ai' : '');
    who.textContent = t.role === 'assistant' ? aiName : 'You';
    const label = document.createElement('label');
    label.htmlFor = box.id;
    label.textContent = preview(t.content);
    label.title = preview(t.content);
    const view = document.createElement('button');
    view.type = 'button';
    view.className = 'ibtn ibtn-sm';
    view.setAttribute('aria-label', `View message ${i + 1} in the chat`);
    view.innerHTML = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/></svg>';
    view.addEventListener('click', () => chrome.tabs.sendMessage(tab.id, { type: 'SCROLL_TO_MESSAGE', index: i }).catch(() => {}));
    li.append(box, who, label, view);
    return li;
  }));

  const tWrap = $('pc-targets');
  tWrap.style.setProperty('--n', String(targets.length));
  tWrap.replaceChildren(...targets.map((target) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.dataset.target = target;
    const tile = document.createElement('span');
    tile.className = 'tile';
    tile.textContent = SOURCE_LABELS[target][0];
    const name = document.createElement('span');
    name.textContent = SOURCE_LABELS[target];
    b.append(tile, name);
    b.addEventListener('click', () => { pc.targets.has(target) ? pc.targets.delete(target) : pc.targets.add(target); renderCarryPanel(); });
    return b;
  }));

  $('pc-note').value = '';
  $('pc-body').hidden = false;
  renderCarryPanel();
}

function setupCarryPanel() {
  $('carry-choose').addEventListener('click', openCarryPanel);
  $('pc-back').addEventListener('click', () => showPanel('main'));
  $('pc-cancel').addEventListener('click', () => showPanel('main'));
  $('pc-chips').addEventListener('click', (e) => {
    const pick = e.target.closest('.chip')?.dataset.pick;
    if (!pick) return;
    const idx = pc.turns.map((_, i) => i);
    pc.selected = new Set(pick === 'all' ? idx : pick === 'none' ? [] : idx.filter((i) => pc.turns[i].role === pick));
    renderCarryPanel();
  });
  $('pc-go').addEventListener('click', () => {
    const all = pc.selected.size === pc.turns.length;
    const hint = $('pc-note').value.trim();
    runCarry([...pc.targets], {
      ...(all ? {} : { selectedIndices: [...pc.selected].sort((a, b) => a - b) }),
      ...(hint ? { refineHint: hint } : {}),
    });
  });
}

// ── Menu, password, sign out, admin switch ────────────────────────────────────

function setupMenu() {
  const btn = $('more-btn');
  const menu = $('more-menu');
  const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', () => { const open = menu.hidden; menu.hidden = !open; btn.setAttribute('aria-expanded', String(open)); });
  document.addEventListener('mousedown', (e) => { if (!menu.hidden && !menu.contains(e.target) && !btn.contains(e.target)) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { close(); btn.focus(); } });

  $('menu-password').addEventListener('click', () => { close(); openPassword(); });
  $('menu-console').addEventListener('click', () => { close(); chrome.tabs.create({ url: CONSOLE_URL }); });
  $('console-btn').addEventListener('click', () => chrome.tabs.create({ url: CONSOLE_URL }));
  $('menu-toggle').addEventListener('click', async () => {
    close();
    current.enabled = !current.enabled;
    await chrome.storage.sync.set({ [ENABLED_KEY]: current.enabled });
    if (current.tab?.id) chrome.tabs.sendMessage(current.tab.id, { type: 'SET_ENABLED', enabled: current.enabled }).catch(() => {});
    await renderStatus();
    showToast(current.enabled ? 'Protection resumed' : 'Protection paused in this browser');
  });

  $('notice-set').addEventListener('click', (e) => { e.preventDefault(); openPassword(); });
  $('notice-dismiss').addEventListener('click', async () => {
    $('notice-temp').hidden = true;
    await chrome.storage.session?.set({ [NOTICE_KEY]: true }).catch(() => {});
  });

  $('signout-btn').addEventListener('click', async () => {
    // Clears the session and rotates the device id; the background registers the
    // browser as a new anonymous device on its next sync.
    await signOut();
    chrome.runtime.sendMessage({ type: 'REFETCH_POLICY' }).catch(() => {});
    $('login-email').value = '';
    await showSignedOut('fresh');
    await prefillEmail();
  });
}

function openPassword() {
  ['pw-current', 'pw-new', 'pw-confirm'].forEach((id) => { $(id).value = ''; });
  $('pw-error').textContent = '';
  showPanel('password');
  $('pw-current').focus();
}

function setupPassword() {
  $('pw-cancel').addEventListener('click', () => showPanel('main'));
  $('panel-pw').addEventListener('submit', async (e) => {
    e.preventDefault();
    const cur = $('pw-current').value;
    const nw = $('pw-new').value;
    const conf = $('pw-confirm').value;
    const err = $('pw-error');
    err.textContent = '';
    if (!cur) { err.textContent = 'Enter your current password.'; return; }
    if (nw.length < 8) { err.textContent = 'The new password needs at least 8 characters.'; return; }
    if (nw !== conf) { err.textContent = 'The new passwords do not match.'; return; }
    const save = $('pw-save');
    save.disabled = true;
    save.textContent = 'Saving…';
    try {
      const res = await authedFetch('/auth/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_password: cur, new_password: nw }),
      });
      if (!res) return; // session ended; the sign-in view is showing
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not change the password.');
      $('notice-temp').hidden = true;
      showPanel('main');
      showToast('Password updated');
    } catch (ex) {
      err.textContent = ex.message;
    } finally {
      save.disabled = false;
      save.textContent = 'Save password';
    }
  });
}

// ── Init ──────────────────────────────────────────────────────────────────────

(async function init() {
  setupSignin();
  setupMenu();
  setupPassword();
  setupSync();
  setupCarryPanel();

  API_BASE = await getApiBase();

  let token = await getToken();
  // Managed profile with no session yet: enrol now rather than show sign-in.
  if (!token && await getEnrolmentKey()) {
    await chrome.runtime.sendMessage({ type: 'ENROL_NOW' }).catch(() => {});
    token = await getToken();
  }
  const kind = (await chrome.storage.local.get(KEYS.AUTH_KIND))[KEYS.AUTH_KIND];
  const isDevice = !!token && kind === 'device';
  let check = null;
  if (token && !isDevice) {
    check = await validateToken(token);
    if (check.authFailed && await recoverEnrolled()) {
      token = await getToken();
      check = await validateToken(token);
    }
    if (check.user) { await initMain(check.user); return; }
    if (check.authFailed) await clearSession(check.status, '/auth/me');
    // Unreachable: keep the token so the background keeps enforcing
    // last-known-good, and say so on the sign-in view.
  }

  const authError = (await chrome.storage.local.get(KEYS.AUTH_ERROR))[KEYS.AUTH_ERROR];
  const signedOutKind = isDevice ? 'device'
    : check?.unreachable ? 'unreachable'
    : authError?.status === 403 ? 'revoked'
    : authError ? 'expired'
    : 'fresh';
  await showSignedOut(signedOutKind);
  await prefillEmail();
})();
