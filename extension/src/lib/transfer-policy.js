// DLP check for outbound transfers.
//
// A transfer moves a whole conversation into another AI tool. In paste mode
// the DLP engine still sees the text when the user presses send; in file mode
// it does not (the transcript travels as an attachment). So the background
// scans the rendered text against the org's rules BEFORE opening a target:
//   hard_block → refuse the transfer, report the violation
//   redact     → replace the matches, report
//   warn / silent_log → allow, report
// Matching is lib/matching.js, shared with the content script and the
// right-click scan.

import { findMatches, replaceMatches, isRegexKeyword } from './matching.js';

const ACTION_PRIORITY = { hard_block: 4, warn: 3, redact: 2, silent_log: 1 };

export const isRegexPattern = isRegexKeyword;

export function scanText(text, rules) {
  const matches = [];
  for (const rule of rules || []) {
    const found = findMatches(text, rule);
    if (found.length > 0) matches.push({ rule, count: found.length, examples: found.slice(0, 3) });
  }
  return matches;
}

export function redactText(text, rules) {
  return rules.reduce((out, rule) => replaceMatches(out, rule, '[REDACTED]'), text);
}

// Returns { decision: 'block' | 'allow', action, matches, text }
//   action  the highest-priority action among the matches, or null
//   text    the content to send: redacted when a redact rule matched and
//           nothing blocked
export function checkTransfer(text, rules) {
  const matches = scanText(text, rules);
  if (matches.length === 0) return { decision: 'allow', action: null, matches, text };

  let action = null;
  for (const m of matches) {
    const a = m.rule.action;
    if (!action || (ACTION_PRIORITY[a] ?? 0) > (ACTION_PRIORITY[action] ?? 0)) action = a;
  }
  if (action === 'hard_block') return { decision: 'block', action, matches, text };

  const redactRules = matches.filter((m) => m.rule.action === 'redact').map((m) => m.rule);
  return { decision: 'allow', action, matches, text: redactRules.length ? redactText(text, redactRules) : text };
}
