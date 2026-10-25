import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carryBlockedReason, carryEnabled } from '../src/lib/carry.js';

test('fails closed when no flag has synced', () => {
  assert.match(carryBlockedReason(undefined), /not synced/);
  assert.match(carryBlockedReason({}), /not synced/);
  assert.equal(carryEnabled(null), false);
});

test('enabled flags pass regardless of source', () => {
  for (const source of ['org', 'group', 'user', 'personal', 'default']) {
    assert.equal(carryBlockedReason({ enabled: true, source }), null, source);
  }
});

test('disabled flags explain who to ask', () => {
  assert.match(carryBlockedReason({ enabled: false, source: 'disabled' }), /disabled for your organisation/);
  assert.match(carryBlockedReason({ enabled: false, source: 'not_targeted' }), /not for your account/);
  assert.match(carryBlockedReason({ enabled: false, source: 'weird' }), /disabled for your organisation/);
});
