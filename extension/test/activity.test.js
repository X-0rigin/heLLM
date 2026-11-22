import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordActivity, todayCount } from '../src/lib/activity.js';

const at = (s) => new Date(s).getTime();

test('records the last match and counts today, resetting on a new local day', () => {
  let a = recordActivity(null, { keyword: 'hell', action: 'warn' }, at('2026-11-22T09:00:00'));
  a = recordActivity(a, { keyword: 'ssn', action: 'hard_block' }, at('2026-11-22T10:00:00'));
  assert.equal(a.today, 2);
  assert.deepEqual(a.last, { keyword: 'ssn', action: 'hard_block', at: at('2026-11-22T10:00:00') });
  assert.equal(todayCount(a, at('2026-11-22T23:00:00')), 2);
  assert.equal(todayCount(a, at('2026-11-23T00:01:00')), 0, 'a new day starts at zero');
  a = recordActivity(a, { keyword: 'hell', action: 'warn' }, at('2026-11-23T08:00:00'));
  assert.equal(a.today, 1);
});

test('silent-log matches are never shown to the employee', () => {
  const before = recordActivity(null, { keyword: 'hell', action: 'warn' }, at('2026-11-22T09:00:00'));
  const after = recordActivity(before, { keyword: 'password', action: 'silent_log' }, at('2026-11-22T09:05:00'));
  assert.equal(after, before, 'unchanged');
  assert.equal(recordActivity(null, { keyword: 'x', action: 'silent_log' }), null);
});
