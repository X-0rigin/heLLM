// Claude.ai handler. Selectors are from Bearer (verified 2026-05); Claude
// re-skins often. First-hit-wins per array: never union the arrays, the same
// node can match several selectors and double-count.
import { makeHandler } from './shared.js';

export const claude = makeHandler({
  name: 'claude',
  tag: '[heLLM][claude]',
  productName: 'claude',
  titleH1: 'main h1, header h1',
  userSelectors: [
    '[data-testid^="user-message"]',
    'div[class*="font-user-message"]',
  ],
  assistantSelectors: [
    // Each reply wraps in <div class="font-claude-response ..."> ([class~=]
    // matches the exact token, so inner <p class="font-claude-response-body">
    // paragraphs are not counted).
    'div[class~="font-claude-response"]',
    // Older builds, kept as fallback.
    'div[class*="font-claude-message"]',
    '[data-testid^="assistant"]',
  ],
  inputSelectors: [
    'div[contenteditable="true"][aria-label*="Write your prompt" i]',
    'div[contenteditable="true"][role="textbox"]',
    'form div[contenteditable="true"]',
  ],
  fileInputSelectors: [
    'form input[type="file"]',
    'input[type="file"]',
  ],
});
