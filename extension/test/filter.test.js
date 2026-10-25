import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterBySelected } from '../src/lib/filter.js';

const env = () => ({ conversation: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }], metadata: {} });

test('null/undefined leave the conversation alone but return a copy', () => {
  const e = env();
  const out = filterBySelected(e, null);
  assert.deepEqual(out, e);
  assert.notEqual(out, e);
  assert.notEqual(out.conversation, e.conversation);
  assert.deepEqual(filterBySelected(e, undefined).conversation, e.conversation);
});

test('an empty selection clears; indices keep original order', () => {
  assert.deepEqual(filterBySelected(env(), []).conversation, []);
  assert.deepEqual(filterBySelected(env(), [2, 0]).conversation.map((m) => m.content), ['a', 'c']);
  assert.deepEqual(filterBySelected(env(), [5]).conversation, []);
});
