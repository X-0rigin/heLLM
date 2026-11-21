import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const CODE = readFileSync(path.join(import.meta.dirname, '..', 'src', 'content', 'picker-guard.js'), 'utf8');

function page() {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only', url: 'https://claude.ai/new' });
  const w = dom.window;
  const opened = [];
  w.HTMLInputElement.prototype.click = function () { opened.push(this.type); };
  w.HTMLInputElement.prototype.showPicker = function () { opened.push(`showPicker:${this.type}`); };
  w.showOpenFilePicker = async () => { opened.push('showOpenFilePicker'); return []; };
  const events = [];
  w.document.addEventListener('hellm:upload-blocked', (e) => events.push(e.detail));
  w.eval(CODE);
  return { w, opened, events };
}

test('blocks programmatic file pickers only while the flag is set, including detached inputs', async () => {
  const { w, opened, events } = page();
  const detached = w.document.createElement('input');
  detached.type = 'file';

  detached.click();
  assert.deepEqual(opened, ['file'], 'not blocked without the flag');

  w.document.documentElement.dataset.hellmUploadBlocked = '1';
  detached.click();
  detached.showPicker();
  await assert.rejects(w.showOpenFilePicker(), (e) => e.name === 'AbortError');
  assert.deepEqual(opened, ['file'], 'nothing opened while blocked');
  assert.deepEqual(events, ['file picker', 'file picker', 'showOpenFilePicker']);

  const text = w.document.createElement('input');
  text.type = 'text';
  text.click();
  assert.deepEqual(opened, ['file', 'text'], 'other inputs are untouched');

  delete w.document.documentElement.dataset.hellmUploadBlocked;
  detached.click();
  assert.deepEqual(opened, ['file', 'text', 'file']);
});

test('loading twice does not double-wrap', () => {
  const { w, opened } = page();
  w.eval(CODE);
  const i = w.document.createElement('input');
  i.type = 'file';
  i.click();
  assert.deepEqual(opened, ['file']);
});
