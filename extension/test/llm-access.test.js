import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostOf, matchLlm, safeRedirect, accessFor } from '../src/lib/llm-access.js';

const LLMS = [
  { name: 'Claude', domain: 'claude.ai', status: 'allowed' },
  { name: 'DeepSeek', domain: 'chat.deepseek.com', status: 'warn' },
  { name: 'Google', domain: 'google.com', status: 'allowed' },
  { name: 'Gemini', domain: 'gemini.google.com', status: 'blocked' },
];

test('a domain matches its exact host and subdomains, case-insensitively', () => {
  assert.equal(matchLlm('https://claude.ai/chat/1', LLMS).name, 'Claude');
  assert.equal(matchLlm('https://www.Claude.AI/new', LLMS).name, 'Claude');
  assert.equal(matchLlm('https://chat.deepseek.com/a', LLMS).name, 'DeepSeek');
  assert.equal(matchLlm('https://eu.chat.deepseek.com/', LLMS).name, 'DeepSeek');
});

test('a domain elsewhere in the URL, or a look-alike host, does not match', () => {
  assert.equal(matchLlm('https://example.com/?next=claude.ai', LLMS), null);
  assert.equal(matchLlm('https://notclaude.ai/', LLMS), null);
  assert.equal(matchLlm('https://claude.ai.evil.test/', LLMS), null);
  assert.equal(matchLlm('https://deepseek.com/', LLMS), null, 'a parent of the configured domain is not covered');
  assert.equal(matchLlm('not a url', LLMS), null);
  assert.equal(matchLlm('https://claude.ai/', null), null);
});

test('the most specific domain wins', () => {
  assert.equal(matchLlm('https://gemini.google.com/app', LLMS).name, 'Gemini');
  assert.equal(matchLlm('https://mail.google.com/', LLMS).name, 'Google');
});

test('access maps statuses, and redirects must be http(s)', () => {
  assert.equal(accessFor({ status: 'blocked' }), 'block');
  assert.equal(accessFor({ status: 'warn' }), 'warn');
  assert.equal(accessFor({ status: 'allowed' }), 'allow');
  assert.equal(accessFor(null), 'allow');
  assert.equal(safeRedirect('https://intranet.example/ai'), 'https://intranet.example/ai');
  assert.equal(safeRedirect('javascript:alert(1)'), null);
  assert.equal(safeRedirect('data:text/html,hi'), null);
  assert.equal(safeRedirect(''), null);
  assert.equal(hostOf('https://Claude.ai./x'), 'claude.ai');
});
