import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { DEV_PUBLIC_KEY, extensionIdFromKey } from '../dev-key.mjs';

test('the dev key yields a valid, stable extension id', () => {
  assert.match(extensionIdFromKey(DEV_PUBLIC_KEY), /^[a-p]{32}$/);
});

test('the source manifest, used by production builds, carries no key', () => {
  const m = JSON.parse(readFileSync(path.join(import.meta.dirname, '..', 'src', 'manifest.json'), 'utf8'));
  assert.equal(m.key, undefined);
});
