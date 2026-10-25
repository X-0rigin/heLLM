// Pieces every adapter shares. Adapters only render: compaction and filtering
// happen upstream.

export const SOURCE_LABELS = {
  claude:  'Claude',
  chatgpt: 'ChatGPT',
  gemini:  'Gemini',
};

export function sourceLabelOf(envelope) {
  return SOURCE_LABELS[envelope.source_platform] ?? envelope.source_platform;
}

export function turnLines(conversation, sourceLabel) {
  return conversation.map((m) => {
    const role = m.role === 'user' ? 'User' : sourceLabel;
    return `${role}: ${m.content}`;
  });
}

export function refineSuffix(options) {
  const hint = options?.refineHint;
  if (typeof hint !== 'string' || hint.trim() === '') return '';
  return `\n\nAdditional instruction: ${hint.trim()}\n`;
}

// Builds the rendered transcript from a platform-specific header, an optional
// "omitted" note and a closing line.
export function renderTranscript(envelope, options, { header, omittedNote, footer }) {
  const sourceLabel = sourceLabelOf(envelope);
  const lines = [header(sourceLabel)];

  const dropped = envelope.metadata?.omitted_count;
  if (dropped) lines.push(omittedNote(dropped));
  lines.push('');

  lines.push(...turnLines(envelope.conversation ?? [], sourceLabel));
  lines.push('');

  lines.push(footer);
  return lines.join('\n') + refineSuffix(options);
}
