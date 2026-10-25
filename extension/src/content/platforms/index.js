import { claude } from './claude.js';
import { chatgpt } from './chatgpt.js';
import { gemini } from './gemini.js';

export const HANDLERS = { claude, chatgpt, gemini };

export function handlerFor(platform) {
  return HANDLERS[platform] ?? null;
}
