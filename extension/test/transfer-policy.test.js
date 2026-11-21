import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkTransfer, scanText, isRegexPattern } from '../src/lib/transfer-policy.js';

const rules = [
  { id: 1, keyword: 'password', action: 'silent_log', rule_type: 'keyword' },
  { id: 2, keyword: 'confidential', action: 'warn', rule_type: 'keyword' },
  { id: 3, keyword: String.raw`\b\d{3}-\d{2}-\d{4}\b`, action: 'hard_block', rule_type: 'pii', label: 'SSN' },
  { id: 4, keyword: String.raw`\b\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}\b`, action: 'redact', rule_type: 'pii', label: 'Card' },
];

test('regex detection mirrors the DLP engine', () => {
  assert.equal(isRegexPattern('password'), false);
  assert.equal(isRegexPattern('API key'), false);
  assert.equal(isRegexPattern(String.raw`\b\d{3}\b`), true);
  assert.equal(isRegexPattern('a.b'), true);
});

test('clean text is allowed untouched', () => {
  const r = checkTransfer('User: hello\nClaude: hi', rules);
  assert.deepEqual(r, { decision: 'allow', action: null, matches: [], text: 'User: hello\nClaude: hi' });
});

test('a hard_block match refuses the transfer and names the rule', () => {
  const r = checkTransfer('my ssn is 123-45-6789 and the card 4111 1111 1111 1111', rules);
  assert.equal(r.decision, 'block');
  assert.equal(r.action, 'hard_block');
  assert.ok(r.matches.some((m) => m.rule.label === 'SSN'));
  assert.equal(r.text.includes('123-45-6789'), true, 'blocked text is not rewritten');
});

test('redact rules rewrite the content when nothing blocks; warn is reported but allowed', () => {
  const r = checkTransfer('card 4111 1111 1111 1111 is confidential', rules);
  assert.equal(r.decision, 'allow');
  assert.equal(r.action, 'warn', 'highest priority among warn and redact');
  assert.equal(r.text, 'card [REDACTED] is confidential');
});

test('silent_log alone allows and reports', () => {
  const r = checkTransfer('reset your password', rules);
  assert.equal(r.decision, 'allow');
  assert.equal(r.action, 'silent_log');
  assert.equal(scanText('reset your password', rules)[0].count, 1);
});

test('a keyword that is not a valid regex is matched literally, not dropped', () => {
  assert.equal(checkTransfer('anything', [{ keyword: '(', action: 'hard_block' }]).decision, 'allow');
  assert.equal(checkTransfer('call f( now', [{ keyword: '(', action: 'hard_block' }]).decision, 'block');
});

test('keyword rules match whole words unless set to contains', () => {
  assert.equal(checkTransfer('hello there', [{ keyword: 'hell', action: 'hard_block' }]).decision, 'allow');
  assert.equal(checkTransfer('hello there', [{ keyword: 'hell', action: 'hard_block', match_mode: 'contains' }]).decision, 'block');
});
