import { renderTranscript } from './shared.js';

// Plain transcript render for ChatGPT (no Markdown-structured path in v1).
export function render(envelope, options = {}) {
  return renderTranscript(envelope, options, {
    header:      (src) => `The following is prior conversation context imported via heLLM (source: ${src}).`,
    omittedNote: (n)   => `Note: ${n} earlier messages omitted.`,
    footer:      'Please continue the conversation seamlessly.',
  });
}
