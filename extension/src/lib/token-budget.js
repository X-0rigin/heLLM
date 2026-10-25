// Token budget estimation + per-target context-window thresholds.
//
// Estimation is a heuristic: 1 token ≈ 3.8 characters of English, which is
// conservative for code and structured content. Real BPE tokenisation lands
// within ~10-15% for conversation prose, so green/amber/red bucketing holds.
//
// `usable` < `total` on purpose: the receiving model needs room to respond.
// Bump these as context windows grow.

export function estimateTokens(text) {
  if (!text) return 0;
  return Math.ceil(text.length / 3.8);
}

export const TARGET_CONTEXT = {
  claude:  { total: 200_000,   usable: 180_000, label: 'Claude' },
  chatgpt: { total: 256_000,   usable: 230_000, label: 'ChatGPT' },
  gemini:  { total: 1_000_000, usable: 900_000, label: 'Gemini' },
};

const FALLBACK_USABLE = 100_000;

export function getBudgetStatus(tokens, target) {
  const usable = TARGET_CONTEXT[target]?.usable ?? FALLBACK_USABLE;
  const ratio = tokens / usable;
  if (ratio < 0.5) return 'green';
  if (ratio < 0.8) return 'amber';
  return 'red';
}

export function formatTokens(tokens) {
  if (tokens < 1000) return `~${tokens}`;
  if (tokens < 10_000) return `~${(tokens / 1000).toFixed(1)}K`;
  return `~${Math.round(tokens / 1000)}K`;
}

export function formatBudgetPercent(tokens, target) {
  const usable = TARGET_CONTEXT[target]?.usable ?? FALLBACK_USABLE;
  const pct = (tokens / usable) * 100;
  if (pct < 1) return '<1%';
  return `${Math.round(pct)}%`;
}
