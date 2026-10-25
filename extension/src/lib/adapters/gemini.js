import { renderTranscript } from './shared.js';

// Plain transcript render for Gemini.
export function render(envelope, options = {}) {
  return renderTranscript(envelope, options, {
    header:      (src) => `Prior conversation imported via heLLM. Source: ${src}.`,
    omittedNote: (n)   => `Note: ${n} earlier messages omitted.`,
    footer:      'Continue from here.',
  });
}
