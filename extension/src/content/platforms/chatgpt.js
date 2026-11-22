// ChatGPT handler. Turn wrappers carry data-message-author-role (stable for a
// long time); the composer is the contenteditable #prompt-textarea.
import { makeHandler } from './shared.js';

// Anonymous ChatGPT sessions accept prompts but reject non-image uploads, so
// file mode bails early with an actionable message instead of ChatGPT's own
// generic red toast.
const LOGGED_OUT_SELECTORS = [
  'button[data-testid="login-button"]',
  'a[data-testid="login-button"]',
  '[data-testid="mobile-login-button"]',
];

function requireSignedIn() {
  if (LOGGED_OUT_SELECTORS.some((sel) => !!document.querySelector(sel))) {
    throw new Error('ChatGPT requires sign-in to accept file attachments. Sign in to ChatGPT in this tab, then retry the transfer.');
  }
}

export const chatgpt = makeHandler({
  name: 'chatgpt',
  tag: '[heLLM][chatgpt]',
  productName: 'chatgpt',
  userSelectors: ['[data-message-author-role="user"]'],
  assistantSelectors: ['[data-message-author-role="assistant"]'],
  inputSelectors: [
    '#prompt-textarea',
    'div[contenteditable="true"][data-id="root"]',
    'form div[contenteditable="true"][role="textbox"]',
    'form div[contenteditable="true"]',
    // Newer layout (seen signed out, 2026-11): a plain textarea named "prompt".
    'textarea[name="prompt"]',
    '#mobile-composer-prompt',
  ],
  fileInputSelectors: [
    'form input[type="file"]',
    'input[type="file"]',
  ],
  beforeInjectFile: requireSignedIn,
});
