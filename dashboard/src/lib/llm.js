// LLMs are shown with colour dots, not vendor logos.
export const LLM_COLORS = {
  Claude:     '#1F7A4A',
  ChatGPT:    '#4B5550',
  Gemini:     '#4377C8',
  Copilot:    '#7A5AA6',
  DeepSeek:   '#2F6F8F',
  Perplexity: '#9A6A2F',
  Other:      '#8A938E',
}

const HOSTS = [
  ['claude.ai', 'Claude'], ['chatgpt.com', 'ChatGPT'], ['gemini.google.com', 'Gemini'],
  ['copilot.microsoft.com', 'Copilot'], ['deepseek.com', 'DeepSeek'], ['perplexity.ai', 'Perplexity'],
]

export function llmName(url) {
  if (!url) return 'Other'
  const hit = HOSTS.find(([h]) => url.includes(h))
  return hit ? hit[1] : 'Other'
}

// "claude.ai/chat/d550ff…" from a full URL.
export function shortPage(url, max = 22) {
  if (!url) return '—'
  let s = url.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '')
  return s.length > max ? s.slice(0, max) + '…' : s
}
