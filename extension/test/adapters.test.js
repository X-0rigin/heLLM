import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getAdapter, SOURCE_LABELS } from '../src/lib/adapters/index.js';

const envelope = (over = {}) => ({
  version: '1.0',
  source_platform: 'claude',
  captured_at: '2026-10-25T00:00:00.000Z',
  conversation: [
    { role: 'user', content: 'Summarise our plan' },
    { role: 'assistant', content: 'Three steps: a, b, c.' },
  ],
  metadata: { title: null, omitted_count: null, source_url: 'https://claude.ai/chat/1' },
  ...over,
});

test('every target renders user turns as "User:" and assistant turns under the source label', () => {
  for (const target of ['claude', 'chatgpt', 'gemini']) {
    const out = getAdapter(target)(envelope());
    assert.match(out, /^.*Claude.*$/m, target);
    assert.ok(out.includes('User: Summarise our plan'), target);
    assert.ok(out.includes('Claude: Three steps: a, b, c.'), target);
    assert.ok(!out.includes('bearer'), 'brand wording is heLLM');
  }
});

test('platform-specific framing lines', () => {
  const env = envelope({ source_platform: 'chatgpt' });
  assert.ok(getAdapter('claude')(env).startsWith('[Context imported from heLLM — source: ChatGPT]'));
  assert.ok(getAdapter('claude')(env).trimEnd().endsWith('[End imported context. Continue from where this left off.]'));
  assert.ok(getAdapter('chatgpt')(env).startsWith('The following is prior conversation context imported via heLLM (source: ChatGPT).'));
  assert.ok(getAdapter('chatgpt')(env).trimEnd().endsWith('Please continue the conversation seamlessly.'));
  assert.ok(getAdapter('gemini')(env).startsWith('Prior conversation imported via heLLM. Source: ChatGPT.'));
  assert.ok(getAdapter('gemini')(env).trimEnd().endsWith('Continue from here.'));
});

test('omitted_count produces a note; absent or zero does not', () => {
  const withNote = getAdapter('chatgpt')(envelope({ metadata: { omitted_count: 7 } }));
  assert.ok(withNote.includes('Note: 7 earlier messages omitted.'));
  const claudeNote = getAdapter('claude')(envelope({ metadata: { omitted_count: 2 } }));
  assert.ok(claudeNote.includes('(2 earlier messages omitted)'));
  assert.ok(!getAdapter('chatgpt')(envelope({ metadata: { omitted_count: 0 } })).includes('omitted'));
  assert.ok(!getAdapter('chatgpt')(envelope()).includes('omitted'));
});

test('refineHint appends an instruction; blank hints do not', () => {
  const out = getAdapter('gemini')(envelope(), { refineHint: '  answer in French ' });
  assert.ok(out.endsWith('\n\nAdditional instruction: answer in French\n'));
  assert.ok(!getAdapter('gemini')(envelope(), { refineHint: '   ' }).includes('Additional instruction'));
  assert.ok(!getAdapter('gemini')(envelope(), {}).includes('Additional instruction'));
});

test('unknown source platforms fall back to the raw id; unknown targets throw', () => {
  const out = getAdapter('claude')(envelope({ source_platform: 'copilot' }));
  assert.ok(out.includes('source: copilot'));
  assert.throws(() => getAdapter('copilot'), /unsupported_target_platform/);
  assert.deepEqual(Object.keys(SOURCE_LABELS).sort(), ['chatgpt', 'claude', 'gemini']);
});

test('an empty conversation still renders header and footer', () => {
  const out = getAdapter('claude')(envelope({ conversation: [] }));
  assert.ok(out.includes('[Context imported from heLLM'));
  assert.ok(out.includes('[End imported context'));
});
