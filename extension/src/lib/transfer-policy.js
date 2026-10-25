// DLP check for outbound transfers.
//
// A transfer moves a whole conversation into another AI tool. In paste mode
// the DLP engine still sees the text when the user presses send; in file mode
// it does not (the transcript travels as an attachment). So the background
// scans the rendered text against the org's rules BEFORE opening a target:
//   hard_block → refuse the transfer, report the violation
//   redact     → replace the matches, report
//   warn / silent_log → allow, report
// Same matching semantics as the context-menu scan and the content script:
// a keyword containing regex metacharacters is a regex, otherwise a literal.

const ACTION_PRIORITY = { hard_block: 4, warn: 3, redact: 2, silent_log: 1 };

export function isRegexPattern(keyword) {
  return /[\\^$.|?*+()[\]{}]/.test(keyword);
}

export function patternFor(rule) {
  const kw = rule.keyword;
  return isRegexPattern(kw)
    ? new RegExp(kw, 'gi')
    : new RegExp(kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
}

export function scanText(text, rules) {
  const matches = [];
  for (const rule of rules || []) {
    if (!rule?.keyword) continue;
    try {
      const found = text.match(patternFor(rule));
      if (found && found.length > 0) {
        matches.push({ rule, count: found.length, examples: found.slice(0, 3) });
      }
    } catch (e) {
      console.warn('[heLLM] regex error for rule:', rule.keyword, e.message);
    }
  }
  return matches;
}

export function redactText(text, rules) {
  let out = text;
  for (const rule of rules) {
    try { out = out.replace(patternFor(rule), '[REDACTED]'); } catch {}
  }
  return out;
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
