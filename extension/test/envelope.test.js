import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEnvelope, envelopeProblem, ENVELOPE_VERSION } from '../src/lib/envelope.js';

test('buildEnvelope produces the v1 shape the backend accepts', () => {
  const env = buildEnvelope({
    source_platform: 'gemini',
    source_url: 'https://gemini.google.com/app/abc',
    messages: [{ role: 'user', content: 'hi' }],
    title: 'A chat',
  });
  assert.equal(env.version, ENVELOPE_VERSION);
  assert.equal(env.source_platform, 'gemini');
  assert.ok(!Number.isNaN(Date.parse(env.captured_at)));
  assert.deepEqual(env.conversation, [{ role: 'user', content: 'hi' }]);
  assert.deepEqual(env.metadata, { title: 'A chat', omitted_count: null, source_url: 'https://gemini.google.com/app/abc' });
  assert.equal(envelopeProblem(env), null);
});

test('buildEnvelope tolerates missing optionals', () => {
  const env = buildEnvelope({ source_platform: 'claude', messages: null });
  assert.deepEqual(env.conversation, []);
  assert.equal(env.metadata.title, null);
  assert.equal(env.metadata.source_url, null);
});

test('envelopeProblem mirrors the backend rules', () => {
  const good = buildEnvelope({ source_platform: 'claude', messages: [{ role: 'user', content: 'x' }] });
  assert.equal(envelopeProblem(good), null);
  assert.match(envelopeProblem({ ...good, source_platform: 'copilot' }), /source_platform/);
  assert.match(envelopeProblem({ ...good, conversation: [{ role: 'user' }] }), /conversation entries/);
  assert.match(envelopeProblem({ ...good, conversation: 'nope' }), /conversation must be an array/);
  assert.match(envelopeProblem({ ...good, metadata: [] }), /metadata/);
  assert.match(envelopeProblem({ ...good, version: 1 }), /version/);
  assert.match(envelopeProblem(null), /object/);
});
