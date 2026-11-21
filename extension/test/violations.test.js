import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildViolationBody } from '../src/lib/violations.js';

test('the report keeps the rule id and fills the user from storage', () => {
  const body = buildViolationBody({ rule_id: 13, keyword: 'password', action: 'silent_log', url: 'u' }, { hellm_user_email: 'e@x.test', hellm_user_name: 'E' });
  assert.equal(body.rule_id, 13);
  assert.equal(body.action, 'silent_log');
  assert.equal(body.user_email, 'e@x.test');
  assert.equal(body.user_name, 'E');
});

test('missing or junk rule ids become null', () => {
  assert.equal(buildViolationBody({ keyword: 'file_upload', action: 'hard_block' }).rule_id, null);
  assert.equal(buildViolationBody({ rule_id: 'abc', keyword: 'k', action: 'warn' }).rule_id, null);
});
