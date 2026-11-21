// Which LLM a violation happened on, derived from its page URL. One definition
// for every report so the console never shows two different answers.
const HOSTS = [
  ['claude.ai', 'Claude'],
  ['chatgpt.com', 'ChatGPT'],
  ['gemini.google.com', 'Gemini'],
  ['copilot.microsoft.com', 'Copilot'],
  ['deepseek.com', 'DeepSeek'],
  ['perplexity.ai', 'Perplexity'],
];

// SQL expression naming the LLM for a URL column; anything else is 'Other'.
function llmCaseSql(col = 'url') {
  const arms = HOSTS.map(([host, name]) => `WHEN ${col} LIKE '%${host}%' THEN '${name}'`).join(' ');
  return `CASE ${arms} ELSE 'Other' END`;
}

// ILIKE pattern for a case-insensitive LLM name, or null if unknown.
function llmUrlPattern(name) {
  const hit = HOSTS.find(([, n]) => n.toLowerCase() === String(name).toLowerCase());
  return hit ? `%${hit[0]}%` : null;
}

// The LLM name for a URL in JavaScript, matching llmCaseSql.
function llmNameFromUrl(url) {
  const hit = HOSTS.find(([host]) => String(url || '').includes(host));
  return hit ? hit[1] : 'Other';
}

module.exports = { llmCaseSql, llmUrlPattern, llmNameFromUrl };
