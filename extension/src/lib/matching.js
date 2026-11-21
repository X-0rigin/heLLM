// One keyword matcher for every place a rule is applied: the composer check,
// the transfer check and the right-click scan.
//
// A keyword containing regex metacharacters is a regex (PII patterns and regex
// rules are stored that way). Otherwise it is literal text, matched by
// match_mode:
//   exact (default)  whole word or phrase: "hell" matches "hell", not "hello"
//   contains         anywhere, including inside longer words
// An invalid regex falls back to literal matching rather than silently never
// matching.

const META = /[\\^$.|?*+()[\]{}]/;
const WORD = '[\\p{L}\\p{N}_]';
const cache = new Map();

function escapeLiteral(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;

// Whole-word boundaries apply only at an edge that is itself a word character:
// "C++" needs a boundary before the C but not after the pluses.
function literalRegex(keyword, mode) {
  const body = escapeLiteral(keyword);
  if (mode === 'contains') return new RegExp(body, 'gi');
  const before = WORD_CHAR.test(keyword[0]) ? `(?<!${WORD})` : '';
  const after = WORD_CHAR.test(keyword[keyword.length - 1]) ? `(?!${WORD})` : '';
  return new RegExp(`${before}${body}${after}`, 'giu');
}

export function isRegexKeyword(keyword) {
  return META.test(keyword);
}

// Returns a global RegExp for the rule, or null when it has no usable keyword.
export function compileRule(rule) {
  const kw = typeof rule?.keyword === 'string' ? rule.keyword.trim() : '';
  if (!kw) return null;
  const mode = rule.match_mode === 'contains' ? 'contains' : 'exact';
  const key = `${mode}|${kw}`;
  if (cache.has(key)) return cache.get(key);

  let re;
  if (isRegexKeyword(kw)) {
    try {
      // Patterns saved with doubled backslashes still work.
      re = new RegExp(kw.replace(/\\\\/g, '\\'), 'gi');
    } catch {
      re = literalRegex(kw, mode);
    }
  } else {
    re = literalRegex(kw, mode);
  }
  cache.set(key, re);
  return re;
}

export function ruleMatches(text, rule) {
  const re = compileRule(rule);
  if (!re || !text) return false;
  re.lastIndex = 0;
  return re.test(text);
}

export function findMatches(text, rule) {
  const re = compileRule(rule);
  if (!re || !text) return [];
  re.lastIndex = 0;
  return text.match(re) ?? [];
}

export function replaceMatches(text, rule, replacer) {
  const re = compileRule(rule);
  if (!re || !text) return text;
  re.lastIndex = 0;
  return text.replace(re, replacer);
}
