import { renderTranscript } from './shared.js';

// Plain transcript render for Claude (no structured/smart path in v1).
export function render(envelope, options = {}) {
  return renderTranscript(envelope, options, {
    header:      (src) => `[Context imported from heLLM — source: ${src}]`,
    omittedNote: (n)   => `(${n} earlier messages omitted)`,
    footer:      '[End imported context. Continue from where this left off.]',
  });
}
