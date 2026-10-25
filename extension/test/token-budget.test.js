import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateTokens, getBudgetStatus, formatTokens, formatBudgetPercent, TARGET_CONTEXT } from '../src/lib/token-budget.js';

test('estimateTokens is ceil(chars / 3.8)', () => {
  assert.equal(estimateTokens(''), 0);
  assert.equal(estimateTokens(null), 0);
  assert.equal(estimateTokens('abcd'), 2);
  assert.equal(estimateTokens('x'.repeat(380)), 100);
});

test('budget status buckets per target', () => {
  assert.equal(getBudgetStatus(10_000, 'claude'), 'green');       // 5.5% of 180k
  assert.equal(getBudgetStatus(100_000, 'claude'), 'amber');      // 55%
  assert.equal(getBudgetStatus(150_000, 'claude'), 'red');        // 83%
  assert.equal(getBudgetStatus(150_000, 'gemini'), 'green');      // 16% of 900k
  assert.equal(getBudgetStatus(60_000, 'unknown'), 'amber');      // fallback 100k usable
  assert.deepEqual(Object.keys(TARGET_CONTEXT).sort(), ['chatgpt', 'claude', 'gemini']);
  for (const t of Object.values(TARGET_CONTEXT)) assert.ok(t.usable < t.total);
});

test('formatting', () => {
  assert.equal(formatTokens(999), '~999');
  assert.equal(formatTokens(1500), '~1.5K');
  assert.equal(formatTokens(12_345), '~12K');
  assert.equal(formatBudgetPercent(500, 'claude'), '<1%');
  assert.equal(formatBudgetPercent(90_000, 'claude'), '50%');
});
