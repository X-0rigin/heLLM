// The v1 envelope: what a capture produces, what POST /api/contexts stores as
// raw_content, and what adapters render before injection. Mirrors the shape the
// backend validates (backend/src/routes/contexts.js).

export const ENVELOPE_VERSION = '1.0';
export const PLATFORM_IDS = ['claude', 'chatgpt', 'gemini'];

export function buildEnvelope({ source_platform, source_url, messages, title = null }) {
  return {
    version: ENVELOPE_VERSION,
    source_platform,
    captured_at: new Date().toISOString(),
    conversation: Array.isArray(messages) ? messages : [],
    metadata: {
      title: title ?? null,
      omitted_count: null,
      source_url: source_url ?? null,
    },
  };
}

// Returns null when valid, else a reason. Same rules as the backend so a bad
// envelope fails locally instead of as a 400 after the round-trip.
export function envelopeProblem(envelope) {
  if (!envelope || typeof envelope !== 'object') return 'envelope must be an object';
  if (!PLATFORM_IDS.includes(envelope.source_platform)) return `source_platform must be one of: ${PLATFORM_IDS.join(', ')}`;
  if (typeof envelope.version !== 'string') return 'version must be a string';
  if (typeof envelope.captured_at !== 'string') return 'captured_at must be a string';
  if (!Array.isArray(envelope.conversation)) return 'conversation must be an array';
  for (const turn of envelope.conversation) {
    if (!turn || typeof turn.role !== 'string' || typeof turn.content !== 'string') {
      return 'conversation entries must be {role: string, content: string}';
    }
  }
  if (!envelope.metadata || typeof envelope.metadata !== 'object' || Array.isArray(envelope.metadata)) return 'metadata must be an object';
  return null;
}
