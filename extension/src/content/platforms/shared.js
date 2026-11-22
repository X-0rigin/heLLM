// DOM strategy shared by the three platform handlers (ported from Bearer).
// Selector arrays live in the per-platform files; everything here is
// selector-agnostic: first-hit querying, doc-order sorting, paste-event
// injection, best-effort file attach, readiness wait.
//
// Injection NEVER submits. The user reviews the composer and sends manually.

export function querySelectorAllFirstHit(selectors) {
  for (const sel of selectors) {
    const matches = document.querySelectorAll(sel);
    if (matches.length > 0) return Array.from(matches);
  }
  return [];
}

export function querySelectorFirstHit(selectors) {
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el) return el;
  }
  return null;
}

export function normalizeText(s) {
  return s
    .replace(/ /g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function sortByDocOrder(items) {
  return items.slice().sort((a, b) => {
    if (a.node === b.node) return 0;
    const pos = a.node.compareDocumentPosition(b.node);
    if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
    if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
    return 0;
  });
}

function nodeText(node) {
  return normalizeText(node.innerText || node.textContent || '');
}

// Same query → sort → drop-empty chain for capture() and scrollToMessage(), so
// index i in the captured array is ordered[i] here.
function orderedTurns({ userSelectors, assistantSelectors }) {
  const userNodes = querySelectorAllFirstHit(userSelectors);
  const assistantNodes = querySelectorAllFirstHit(assistantSelectors);
  const tagged = [
    ...userNodes.map((node) => ({ node, role: 'user' })),
    ...assistantNodes.map((node) => ({ node, role: 'assistant' })),
  ];
  return {
    userCount: userNodes.length,
    assistantCount: assistantNodes.length,
    ordered: sortByDocOrder(tagged)
      .map(({ node, role }) => ({ node, role, content: nodeText(node) }))
      .filter((t) => t.content.length > 0),
  };
}

export function captureTurns(selectors, tag) {
  const { userCount, assistantCount, ordered } = orderedTurns(selectors);
  if (userCount === 0 && assistantCount === 0) {
    console.warn(tag, 'no messages found — selectors may be stale');
    throw new Error('No messages found check selectors');
  }
  const messages = ordered.map(({ role, content }) => ({ role, content }));
  console.log(tag, `captured ${messages.length} messages (${userCount} user, ${assistantCount} assistant)`);
  return messages;
}

export function scrollToTurn(selectors, index, tag) {
  const { ordered } = orderedTurns(selectors);
  const target = ordered[index]?.node;
  if (!target) {
    console.warn(tag, `scrollToMessage: no node at index ${index} (have ${ordered.length})`);
    return false;
  }
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  flashHighlight(target);
  return true;
}

// Brief outline pulse so the user can spot the message after the scroll.
// Inline styles only (no stylesheet injected into the host page).
export function flashHighlight(el) {
  const prev = { outline: el.style.outline, offset: el.style.outlineOffset, transition: el.style.transition, radius: el.style.borderRadius };
  el.style.transition = 'outline 0.3s ease, outline-offset 0.3s ease';
  el.style.outline = '2px solid rgb(111, 180, 138)';
  el.style.outlineOffset = '4px';
  el.style.borderRadius = el.style.borderRadius || '6px';
  setTimeout(() => {
    el.style.outline = prev.outline || '';
    el.style.outlineOffset = prev.offset || '';
    setTimeout(() => {
      el.style.transition = prev.transition || '';
      el.style.borderRadius = prev.radius || '';
    }, 400);
  }, 1500);
}

function selectAll(element) {
  const range = document.createRange();
  range.selectNodeContents(element);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

// React/Lexical/ProseMirror editors listen for `paste` and read clipboardData;
// a synthetic paste is the safest way in without breaking the editor model.
// If the DOM did not pick the text up, fall back to direct mutation + input.
// Plain <textarea>/<input> composers (ChatGPT's newer layout) are React
// controlled: set the value through the native setter so React sees the change,
// then announce it with an input event.
function setNativeValue(element, text) {
  const proto = element.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, text);
  element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
}

export function injectViaPaste(element, text) {
  if (element.tagName === 'TEXTAREA' || element.tagName === 'INPUT') {
    element.focus();
    setNativeValue(element, text);
    return;
  }
  element.focus();
  selectAll(element);

  const dt = new DataTransfer();
  dt.setData('text/plain', text);
  element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));

  const head = text.slice(0, 80).replace(/\s+/g, ' ').trim();
  const got = (element.innerText || element.textContent || '').replace(/\s+/g, ' ').trim();
  if (head && !got.includes(head)) {
    injectViaInputEvent(element, text);
  }
}

// Quill (Gemini) keeps its own model: direct mutation works only when followed
// by an `input` event so its MutationObserver reconciles.
export function injectViaInputEvent(element, text) {
  if (element.tagName === 'TEXTAREA' || element.tagName === 'INPUT') { element.focus(); setNativeValue(element, text); return; }
  element.focus();
  element.innerText = text;
  element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
}

// Best-effort file attach, three mechanisms in order:
//   1. hidden <input type="file"> + DataTransfer.files + change event
//   2. synthetic drag-drop at several candidate targets (we do not know which
//      element each platform binds its drop listener to)
//   3. clipboard paste carrying the File
// Returns true when any dispatch succeeded; JS cannot tell whether the
// platform accepted the file. The user sees a chip, or nothing.
export function attachFile(composer, file, fileInputSelectors, tag) {
  const fileInput = querySelectorFirstHit(fileInputSelectors);
  if (fileInput) {
    try {
      const dt = new DataTransfer();
      dt.items.add(file);
      fileInput.files = dt.files;
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    } catch (err) {
      console.warn(tag, 'attachFile: input.files threw:', err?.message);
    }
  }

  const dt = new DataTransfer();
  dt.items.add(file);
  const targets = [
    composer,
    composer.closest('form'),
    composer.closest('rich-textarea'),
    composer.closest('chat-window'),
    composer.parentElement,
    document.querySelector('main'),
    document.body,
  ].filter(Boolean);

  let dropsDispatched = 0;
  for (const target of targets) {
    try {
      const opts = { bubbles: true, cancelable: true, dataTransfer: dt };
      target.dispatchEvent(new DragEvent('dragenter', opts));
      target.dispatchEvent(new DragEvent('dragover', opts));
      target.dispatchEvent(new DragEvent('drop', opts));
      dropsDispatched++;
    } catch {}
  }

  try {
    const cdt = new DataTransfer();
    cdt.items.add(file);
    composer.focus();
    composer.dispatchEvent(new ClipboardEvent('paste', { clipboardData: cdt, bubbles: true, cancelable: true }));
  } catch {}

  console.log(tag, `attachFile: ${dropsDispatched} drops + clipboard paste dispatched`);
  return dropsDispatched > 0;
}

// Fires `callback` once the composer exists. Safe at document_start: waits for
// <body> before observing. A 10s safety timer fires anyway; the background
// owns the outer transfer timeout.
export function waitForInputReady(inputSelectors, callback) {
  if (!document.body) {
    document.addEventListener('DOMContentLoaded', () => waitForInputReady(inputSelectors, callback), { once: true });
    return;
  }
  if (querySelectorFirstHit(inputSelectors)) {
    callback();
    return;
  }
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    observer.disconnect();
    clearTimeout(timer);
    callback();
  };
  const observer = new MutationObserver(() => {
    if (querySelectorFirstHit(inputSelectors)) finish();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  const timer = setTimeout(finish, 10_000);
}

// Best-effort chat title from document.title (strip the product suffix), else
// an <h1>.
export function extractTitle(productName, h1Selector) {
  const raw = (document.title || '').trim();
  const product = new RegExp(`^${productName}$`, 'i');
  if (raw && !product.test(raw)) {
    const cleaned = raw.replace(new RegExp(`\\s*[|\\-—]\\s*${productName}\\s*$`, 'i'), '').trim();
    if (cleaned) return cleaned;
  }
  if (h1Selector) {
    const text = document.querySelector(h1Selector)?.textContent?.trim();
    if (text) return text;
  }
  return null;
}

// Builds a handler object from a platform's selectors and injection style.
export function makeHandler({
  name,
  tag,
  userSelectors,
  assistantSelectors,
  inputSelectors,
  fileInputSelectors,
  injectText = injectViaPaste,
  beforeInjectFile = null,
  productName,
  titleH1 = null,
}) {
  const selectors = { userSelectors, assistantSelectors };

  // A freshly opened tab may render its composer late (single-page apps
  // hydrate after load), so wait for it rather than failing on the first look.
  function waitForComposer(waitMs) {
    const found = querySelectorFirstHit(inputSelectors);
    if (found) return Promise.resolve(found);
    return new Promise((resolve, reject) => {
      const observer = new MutationObserver(() => {
        const el = querySelectorFirstHit(inputSelectors);
        if (el) { observer.disconnect(); clearTimeout(timer); resolve(el); }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      const timer = setTimeout(() => { observer.disconnect(); reject(new Error('Input not found check selectors')); }, waitMs);
    });
  }

  return {
    name,
    capture: () => captureTurns(selectors, tag),
    scrollToMessage: (index) => scrollToTurn(selectors, index, tag),
    extractChatTitle: () => extractTitle(productName, titleH1),
    waitForInputReady: (cb) => waitForInputReady(inputSelectors, cb),

    async inject(text, { waitMs = 8000 } = {}) {
      if (typeof text !== 'string' || text.length === 0) throw new Error('Inject empty text');
      injectText(await waitForComposer(waitMs), text);
      console.log(tag, `injected ${text.length} chars`);
    },

    async injectFile({ content, filename, framingText }, { waitMs = 8000 } = {}) {
      if (typeof content !== 'string' || content.length === 0) throw new Error('Inject empty text');
      if (beforeInjectFile) beforeInjectFile();
      const composer = await waitForComposer(waitMs);
      const file = new File([content], filename || 'hellm-transfer.txt', { type: 'text/plain' });
      if (!attachFile(composer, file, fileInputSelectors, tag)) throw new Error('File attach failed');
      // Let the upload chip render before touching the composer: the focus
      // grab can otherwise race the platform's own focus management.
      await new Promise((r) => setTimeout(r, 150));
      if (framingText && framingText.length > 0) injectText(composer, framingText);
      console.log(tag, `injected file=${file.name} (${file.size} bytes) + framing=${framingText?.length ?? 0} chars`);
    },
  };
}
