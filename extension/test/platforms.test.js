// Platform handlers against DOM fixtures (jsdom). jsdom has no DataTransfer,
// ClipboardEvent or DragEvent, so minimal stand-ins are installed; the tests
// assert the events the handlers dispatch, not the host editor's reaction.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const fixture = (name) => readFileSync(path.join(import.meta.dirname, 'fixtures', `${name}.html`), 'utf8');

function installDom(name, url) {
  const dom = new JSDOM(fixture(name), { url, pretendToBeVisual: true });
  const w = dom.window;
  class DataTransfer {
    constructor() { this._files = []; this._data = {}; this.items = { add: (f) => this._files.push(f) }; }
    setData(t, v) { this._data[t] = v; }
    getData(t) { return this._data[t]; }
    get files() { return this._files; }
  }
  class ClipboardEvent extends w.Event { constructor(type, init = {}) { super(type, init); this.clipboardData = init.clipboardData ?? null; } }
  class DragEvent extends w.Event { constructor(type, init = {}) { super(type, init); this.dataTransfer = init.dataTransfer ?? null; } }
  Object.assign(globalThis, {
    window: w, document: w.document, Node: w.Node, Event: w.Event, InputEvent: w.InputEvent,
    MutationObserver: w.MutationObserver, File: w.File, DataTransfer, ClipboardEvent, DragEvent,
  });
  w.HTMLElement.prototype.scrollIntoView = function () { this.__scrolled = true; };
  return dom;
}

const { HANDLERS } = await import('../src/content/platforms/index.js');

const CASES = {
  claude:  { url: 'https://claude.ai/chat/1', title: 'Quarterly plan', first: 'Draft a plan for Q3. Keep it short.', input: 'div[contenteditable="true"][role="textbox"]' },
  chatgpt: { url: 'https://chatgpt.com/c/1', title: 'Budget notes', first: 'What is our burn rate?', input: '#prompt-textarea' },
  gemini:  { url: 'https://gemini.google.com/app/1', title: 'Trip ideas', first: 'Suggest a weekend trip.', input: '.ql-editor' },
};

for (const [name, c] of Object.entries(CASES)) {
  test(`${name}: capture returns turns in document order with roles and normalised text`, () => {
    installDom(name, c.url);
    const messages = HANDLERS[name].capture();
    assert.equal(messages.length, 4);
    assert.deepEqual(messages.map((m) => m.role), ['user', 'assistant', 'user', 'assistant']);
    assert.equal(messages[0].content, c.first);
    assert.ok(!messages.some((m) => m.content.includes(' ')), 'nbsp normalised');
    assert.equal(HANDLERS[name].extractChatTitle(), c.title);
  });

  test(`${name}: capture throws when selectors find nothing`, () => {
    const dom = installDom(name, c.url);
    dom.window.document.body.innerHTML = '<main><p>nothing here</p></main>';
    assert.throws(() => HANDLERS[name].capture(), /No messages found/);
  });

  test(`${name}: scrollToMessage targets the nth captured turn`, () => {
    installDom(name, c.url);
    assert.equal(HANDLERS[name].scrollToMessage(2), true);
    assert.equal(HANDLERS[name].scrollToMessage(99), false);
  });

  test(`${name}: inject never submits and fills the composer through events`, async () => {
    installDom(name, c.url);
    const composer = document.querySelector(c.input);
    const seen = [];
    for (const ev of ['paste', 'input', 'submit', 'keydown']) composer.addEventListener(ev, (e) => seen.push({ type: e.type, text: e.clipboardData?.getData?.('text/plain') ?? e.data }));
    const form = composer.closest('form');
    if (form) form.addEventListener('submit', () => seen.push({ type: 'form-submit' }));

    await HANDLERS[name].inject('Hello from the other side');
    const types = seen.map((s) => s.type);
    assert.ok(!types.includes('submit') && !types.includes('form-submit') && !types.includes('keydown'), 'no submit');
    if (name === 'gemini') {
      assert.deepEqual(types, ['input']);
      assert.equal(composer.innerText, 'Hello from the other side');
    } else {
      assert.equal(types[0], 'paste');
      assert.equal(seen[0].text, 'Hello from the other side');
      // jsdom does not apply the paste, so the fallback input path fires too
      assert.ok(types.includes('input'));
    }
    await assert.rejects(HANDLERS[name].inject(''), /Inject empty text/);
  });

  test(`${name}: injectFile attaches via the file input or a drop, then injects the framing text`, async () => {
    installDom(name, c.url);
    const composer = document.querySelector(c.input);
    const fileInput = document.querySelector('input[type="file"]');
    let changed = 0, drops = 0, framing = null;
    if (fileInput) fileInput.addEventListener('change', () => changed++);
    document.body.addEventListener('drop', (e) => { drops++; assert.equal(e.dataTransfer.files[0].name, 'ctx.txt'); });
    composer.addEventListener('paste', (e) => { const t = e.clipboardData?.getData?.('text/plain'); if (t) framing = t; });
    composer.addEventListener('input', (e) => { if (e.data) framing = e.data; });

    await HANDLERS[name].injectFile({ content: 'transcript body', filename: 'ctx.txt', framingText: 'Attached is prior context.' });
    assert.ok(changed > 0 || drops > 0, 'file reached the page by input change or drop');
    assert.equal(framing, 'Attached is prior context.');
  });
}

test('claude: inject fails when the composer never appears', async () => {
  const dom = installDom('claude', CASES.claude.url);
  dom.window.document.querySelector('form').remove();
  await assert.rejects(HANDLERS.claude.inject('x', { waitMs: 50 }), /Input not found/);
});

test('inject waits for a composer that renders after the tab loads', async () => {
  const dom = installDom('claude', CASES.claude.url);
  const form = dom.window.document.querySelector('form');
  const html = form.outerHTML;
  form.remove();
  setTimeout(() => dom.window.document.body.insertAdjacentHTML('beforeend', html), 30);
  const seen = [];
  dom.window.document.addEventListener('paste', (e) => seen.push(e.clipboardData.getData('text/plain')), true);
  await HANDLERS.claude.inject('late composer', { waitMs: 1000 });
  assert.deepEqual(seen, ['late composer']);
});

test('chatgpt: the newer textarea composer is filled through its native value setter', async () => {
  const dom = installDom('chatgpt', CASES.chatgpt.url);
  const d = dom.window.document;
  d.querySelector('#prompt-textarea').remove();
  d.querySelectorAll('[contenteditable]').forEach((e) => e.remove());
  d.body.insertAdjacentHTML('beforeend', '<form><textarea id="mobile-composer-prompt" name="prompt" placeholder="Ask ChatGPT"></textarea></form>');
  const ta = d.querySelector('textarea[name="prompt"]');
  const inputs = [];
  ta.addEventListener('input', (e) => inputs.push(e.data));
  let submitted = false;
  ta.closest('form').addEventListener('submit', () => { submitted = true; });
  await HANDLERS.chatgpt.inject('carry me over');
  assert.equal(ta.value, 'carry me over');
  assert.deepEqual(inputs, ['carry me over']);
  assert.equal(submitted, false, 'never submits');
});

test('chatgpt: file mode refuses on a logged-out page with an actionable message', async () => {
  const dom = installDom('chatgpt', CASES.chatgpt.url);
  dom.window.document.body.insertAdjacentHTML('afterbegin', '<button data-testid="login-button">Log in</button>');
  await assert.rejects(HANDLERS.chatgpt.injectFile({ content: 'x', filename: 'f.txt', framingText: '' }), /requires sign-in/);
});

test('waitForInputReady fires immediately when the composer exists, and later when it appears', async () => {
  installDom('chatgpt', CASES.chatgpt.url);
  let fired = 0;
  HANDLERS.chatgpt.waitForInputReady(() => fired++);
  assert.equal(fired, 1);

  const dom = installDom('claude', CASES.claude.url);
  dom.window.document.querySelector('form').remove();
  HANDLERS.claude.waitForInputReady(() => fired++);
  assert.equal(fired, 1);
  dom.window.document.body.insertAdjacentHTML('beforeend', '<form><div contenteditable="true" role="textbox"></div></form>');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fired, 2);
});
