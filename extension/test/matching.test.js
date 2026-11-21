import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ruleMatches, findMatches, replaceMatches, compileRule } from '../src/lib/matching.js';

const exact = (keyword) => ({ keyword });
const contains = (keyword) => ({ keyword, match_mode: 'contains' });

test('exact (the default) matches whole words only', () => {
  assert.equal(ruleMatches('oh hell no', exact('hell')), true);
  assert.equal(ruleMatches('hello there', exact('hell')), false);
  assert.equal(ruleMatches('a shell script', exact('hell')), false);
  assert.equal(ruleMatches('HELL.', exact('hell')), true, 'case-insensitive, punctuation is a boundary');
  assert.equal(ruleMatches('what is new?', exact('new')), true);
  assert.equal(ruleMatches('read the news', exact('new')), false);
  assert.equal(ruleMatches('renewal', exact('new')), false);
  assert.equal(ruleMatches('hell_fire', exact('hell')), false, 'underscore joins words');
  assert.equal(ruleMatches('hell2', exact('hell')), false, 'digits join words');
});

test('exact works for phrases and non-English letters', () => {
  assert.equal(ruleMatches('send the API key now', exact('API key')), true);
  assert.equal(ruleMatches('the API keys', exact('API key')), false);
  assert.equal(ruleMatches('café secret', exact('café')), true);
  assert.equal(ruleMatches('cafés', exact('café')), false);
  assert.equal(ruleMatches('naïve plan', exact('naïve')), true);
});

test('contains matches inside longer words', () => {
  assert.equal(ruleMatches('hello there', contains('hell')), true);
  assert.equal(ruleMatches('password123', contains('pass')), true);
  assert.equal(ruleMatches('nothing here', contains('pass')), false);
});

test('regex keywords ignore match mode; invalid regex falls back to literal', () => {
  const ssn = { keyword: String.raw`\b\d{3}-\d{2}-\d{4}\b`, rule_type: 'pii' };
  assert.equal(ruleMatches('ssn 123-45-6789', ssn), true);
  assert.equal(ruleMatches('ssn 123456789', ssn), false);
  assert.equal(ruleMatches('ssn 123-45-6789', { ...ssn, match_mode: 'contains' }), true);
  assert.equal(ruleMatches('tel 123-45-6789', { keyword: String.raw`\\b\\d{3}-\\d{2}-\\d{4}\\b` }), true, 'doubled backslashes');
  assert.equal(ruleMatches('I love C++ a lot', exact('C++')), true, 'invalid regex is matched literally');
  assert.equal(ruleMatches('C', exact('C++')), false);
  assert.equal(ruleMatches('ABC++', exact('C++')), false, 'still a word boundary before a letter');
  assert.equal(ruleMatches('C++17', exact('C++')), true, 'no boundary needed after punctuation');
});

test('findMatches and replaceMatches respect the mode', () => {
  assert.deepEqual(findMatches('hell, hello, HELL', exact('hell')), ['hell', 'HELL']);
  assert.equal(replaceMatches('hell and hello', exact('hell'), '[X]'), '[X] and hello');
  assert.equal(replaceMatches('hell and hello', contains('hell'), '[X]'), '[X] and [X]o');
});

test('empty keywords never match and compile is cached', () => {
  assert.equal(compileRule({ keyword: '  ' }), null);
  assert.equal(ruleMatches('anything', { keyword: '' }), false);
  assert.equal(compileRule(exact('x')), compileRule(exact('x')));
  assert.notEqual(compileRule(exact('x')), compileRule(contains('x')));
});
