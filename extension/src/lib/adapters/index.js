// Adapter registry: target platform → render(envelope, options) → string to
// place in that platform's composer.

import { render as renderClaude } from './claude.js';
import { render as renderChatgpt } from './chatgpt.js';
import { render as renderGemini } from './gemini.js';

export { SOURCE_LABELS } from './shared.js';

const RENDERS = {
  claude:  renderClaude,
  chatgpt: renderChatgpt,
  gemini:  renderGemini,
};

export function getAdapter(targetPlatform) {
  const fn = RENDERS[targetPlatform];
  if (!fn) throw new Error(`unsupported_target_platform: ${targetPlatform}`);
  return fn;
}
