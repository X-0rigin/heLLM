import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getCompactionConfig, splitForCompaction, shouldSummarize, COMPACTION_MIN_TO_SUMMARIZE } from '../src/lib/compaction.js';

const conv = (n) => Array.from({ length: n }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` }));
const env = (n) => ({ conversation: conv(n) });

test('tier table', () => {
  assert.deepEqual(getCompactionConfig(10), { keepRecent: 10, maxOmitted: 0 });
  assert.deepEqual(getCompactionConfig(50), { keepRecent: 50, maxOmitted: 0 });
  assert.deepEqual(getCompactionConfig(51), { keepRecent: 60, maxOmitted: -9 });
  assert.deepEqual(getCompactionConfig(100), { keepRecent: 60, maxOmitted: 40 });
  assert.deepEqual(getCompactionConfig(150), { keepRecent: 80, maxOmitted: 70 });
  assert.deepEqual(getCompactionConfig(200), { keepRecent: 80, maxOmitted: 120 });
  assert.deepEqual(getCompactionConfig(201), { keepRecent: 100, maxOmitted: 200 });
  assert.deepEqual(getCompactionConfig(5000), { keepRecent: 100, maxOmitted: 200 });
});

test('small conversations pass through untouched', () => {
  const r = splitForCompaction(env(30));
  assert.equal(r.keptMessages.length, 30);
  assert.equal(r.omittedMessages.length, 0);
  assert.equal(r.dropped_beyond_cap, 0);
  assert.deepEqual(r.tier, { maxKept: 30, maxOmitted: 0, totalMessages: 30 });
});

test('mid-size conversations keep the most recent window and omit the rest', () => {
  const r = splitForCompaction(env(150));
  assert.equal(r.keptMessages.length, 80);
  assert.equal(r.keptMessages[0].content, 'm70');
  assert.equal(r.keptMessages.at(-1).content, 'm149');
  assert.equal(r.omittedMessages.length, 70);
  assert.equal(r.omittedMessages[0].content, 'm0');
  assert.equal(r.dropped_beyond_cap, 0);
});

test('marathons drop the oldest beyond the omitted cap, keeping most-recent-of-the-old', () => {
  const r = splitForCompaction(env(400));
  assert.equal(r.keptMessages.length, 100);
  assert.equal(r.omittedMessages.length, 200);
  assert.equal(r.dropped_beyond_cap, 100);
  assert.equal(r.omittedMessages[0].content, 'm100');
  assert.equal(r.omittedMessages.at(-1).content, 'm299');
  assert.equal(r.keptMessages[0].content, 'm300');
});

test('explicit overrides win over the tier', () => {
  const r = splitForCompaction(env(20), { maxKept: 5, maxOmitted: 3 });
  assert.equal(r.keptMessages.length, 5);
  assert.equal(r.omittedMessages.length, 3);
  assert.equal(r.dropped_beyond_cap, 12);
  const byConfig = splitForCompaction(env(20), { config: { keepRecent: 2, maxOmitted: 100 } });
  assert.equal(byConfig.keptMessages.length, 2);
  assert.equal(byConfig.omittedMessages.length, 18);
});

test('shouldSummarize threshold', () => {
  assert.equal(COMPACTION_MIN_TO_SUMMARIZE, 3);
  assert.equal(shouldSummarize(conv(2)), false);
  assert.equal(shouldSummarize(conv(3)), true);
});
