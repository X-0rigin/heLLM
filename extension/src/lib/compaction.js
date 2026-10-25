// Conversation compaction — decide how many recent turns to send verbatim vs
// which earlier turns to omit (dropped silently in v1; summarised once a
// summarisation path exists).
//
// Size-aware tiers replace a fixed cap: small conversations go through fully,
// only large ones are compacted, and the hard ceiling is 100 verbatim + 200
// omitted so a 400-turn marathon cannot blow past the target's context window.
//
// splitForCompaction returns:
//   {
//     keptMessages:       Message[]  verbatim recent window
//     omittedMessages:    Message[]  older turns, candidates for a summary
//     dropped_beyond_cap: number     oldest turns discarded entirely
//     tier: { maxKept, maxOmitted, totalMessages }
//   }
//
// Note: the transfer pipeline does not compact today (file mode carries the
// whole filtered conversation); this module drives the budget indicator and
// stays available for paste-only targets.

export function getCompactionConfig(messageCount) {
  if (messageCount <= 50) {
    return { keepRecent: messageCount, maxOmitted: 0 };
  }
  if (messageCount <= 100) {
    return { keepRecent: 60, maxOmitted: messageCount - 60 };
  }
  if (messageCount <= 200) {
    return { keepRecent: 80, maxOmitted: messageCount - 80 };
  }
  // 201+: keep the most recent 100, summarise the most-recent-of-the-old 200,
  // drop anything beyond.
  return { keepRecent: 100, maxOmitted: 200 };
}

// Below this many omitted turns the adapters render a plain "(N earlier
// messages omitted)" note instead of asking a model to summarise a sliver.
export const COMPACTION_MIN_TO_SUMMARIZE = 3;

export function splitForCompaction(envelope, options = {}) {
  const messages = envelope.conversation || [];

  const config = options.config || getCompactionConfig(messages.length);
  const maxKept = options.maxKept ?? config.keepRecent;
  const maxOmitted = options.maxOmitted ?? config.maxOmitted;

  if (messages.length <= maxKept) {
    return {
      keptMessages: messages,
      omittedMessages: [],
      dropped_beyond_cap: 0,
      tier: { maxKept, maxOmitted, totalMessages: messages.length },
    };
  }

  const splitIndex = messages.length - maxKept;
  const keptMessages = messages.slice(splitIndex);
  let omittedMessages = messages.slice(0, splitIndex);
  let dropped_beyond_cap = 0;

  // Beyond maxOmitted, drop the oldest entirely: the most-recent-of-the-old
  // are the most relevant for context.
  if (omittedMessages.length > maxOmitted) {
    dropped_beyond_cap = omittedMessages.length - maxOmitted;
    omittedMessages = omittedMessages.slice(dropped_beyond_cap);
  }

  return {
    keptMessages,
    omittedMessages,
    dropped_beyond_cap,
    tier: { maxKept, maxOmitted, totalMessages: messages.length },
  };
}

export function shouldSummarize(omittedMessages) {
  return omittedMessages.length >= COMPACTION_MIN_TO_SUMMARIZE;
}
