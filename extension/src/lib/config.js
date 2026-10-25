// Build-time defines (see build.mjs). Guarded so the modules also load under
// node for tests, where no define exists.
export const API_BASE    = typeof __API_BASE__    !== 'undefined' ? __API_BASE__    : 'http://localhost:3000/api';
export const CONSOLE_URL = typeof __CONSOLE_URL__ !== 'undefined' ? __CONSOLE_URL__ : 'http://localhost:5173';

// Transfer platforms (the three with capture/inject handlers). The DLP engine
// covers more sites; those live in content/dlp.js.
export const PLATFORMS = {
  CLAUDE:  'claude',
  CHATGPT: 'chatgpt',
  GEMINI:  'gemini',
};

export const HOST_TO_PLATFORM = {
  'claude.ai':         PLATFORMS.CLAUDE,
  'chatgpt.com':       PLATFORMS.CHATGPT,
  'chat.openai.com':   PLATFORMS.CHATGPT,
  'gemini.google.com': PLATFORMS.GEMINI,
};

// Where to land when opening a fresh tab for a transfer.
export const TARGET_URLS = {
  [PLATFORMS.CLAUDE]:  'https://claude.ai/new',
  [PLATFORMS.CHATGPT]: 'https://chatgpt.com/',
  [PLATFORMS.GEMINI]:  'https://gemini.google.com/app',
};

// How long the background waits for the target tab's CONTENT_READY, then for
// the inject reply, before declaring the transfer failed.
export const READY_TIMEOUT_MS  = 15_000;
export const INJECT_TIMEOUT_MS = 10_000;

// When the rendered transfer text exceeds the target platform's per-message
// composer cap, it is attached as a .txt file instead of pasted. These are the
// platforms' own UI limits (not context windows); beyond them the composer
// rejects the paste as "message too long" although the model could read the
// same content as an attachment. Bearer's observed values; bump only after
// seeing successful pastes at larger sizes.
export const SAFE_PASTE_LIMIT_CHARS = {
  [PLATFORMS.CHATGPT]: 32_000,   // ~8K tokens
  [PLATFORMS.CLAUDE]:  50_000,   // ~13K tokens
  [PLATFORMS.GEMINI]:  100_000,  // ~26K tokens
};

export function platformFromUrl(url) {
  if (!url) return null;
  try {
    return HOST_TO_PLATFORM[new URL(url).host] ?? null;
  } catch {
    return null;
  }
}
