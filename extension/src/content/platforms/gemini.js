// Gemini handler. User turns live in <user-query> (.query-text), model turns in
// <model-response> (.model-response-text). The composer is a Quill editor
// (.ql-editor), which needs direct mutation + an input event rather than a
// synthetic paste. Gemini creates its hidden file input lazily, so file attach
// usually goes through the drag-drop path.
import { makeHandler, injectViaInputEvent } from './shared.js';

export const gemini = makeHandler({
  name: 'gemini',
  tag: '[heLLM][gemini]',
  productName: 'gemini',
  titleH1: 'h1',
  userSelectors: [
    '.query-text',
    '[data-test-id="user-query"]',
    'user-query .query-content',
  ],
  assistantSelectors: [
    '.model-response-text',
    'model-response message-content',
    'model-response .markdown',
  ],
  inputSelectors: [
    '.ql-editor',
    'div[contenteditable="true"][role="textbox"]',
    'rich-textarea div[contenteditable="true"]',
  ],
  fileInputSelectors: [
    'input[type="file"][accept]',
    'input[type="file"]',
  ],
  injectText: injectViaInputEvent,
});
