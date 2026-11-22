// Transfer side of the content script: answers the background's capture and
// inject requests for this tab, and signals CONTENT_READY once the composer
// exists so a pending transfer can inject.
import { MSG } from '../lib/messages.js';
import { HOST_TO_PLATFORM } from '../lib/config.js';
import { handlerFor } from './platforms/index.js';

export function initTransfer() {
  const platform = HOST_TO_PLATFORM[window.location.host] || null;
  if (!platform) return null;
  const handler = handlerFor(platform);
  if (!handler) return null;

  try {
    handler.waitForInputReady(() => {
      chrome.runtime.sendMessage({ type: MSG.CONTENT_READY, platform }).catch(() => {});
    });
  } catch (err) {
    console.warn(`[heLLM][${platform}] waitForInputReady setup failed`, err);
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === MSG.CAPTURE_FROM_TAB) {
      try {
        const messages = handler.capture();
        let title = null;
        try { title = handler.extractChatTitle(); } catch {}
        sendResponse({ ok: true, platform, messages, title });
      } catch (err) {
        console.error(`[heLLM][${platform}] capture failed`, err);
        sendResponse({ ok: false, platform, error: err?.message || 'Capture failed' });
      }
      return false;
    }

    if (msg?.type === MSG.SCROLL_TO_MESSAGE) {
      try { handler.scrollToMessage(Number(msg.index)); sendResponse({ ok: true }); }
      catch (err) { sendResponse({ ok: false, error: err?.message || 'Scroll failed' }); }
      return false;
    }

    if (msg?.type === MSG.INJECT_REQUEST) {
      const fileMode = msg.mode === 'file';
      (async () => {
        try {
          if (fileMode) {
            await handler.injectFile({
              content: msg.content,
              filename: msg.filename || 'hellm-transfer.txt',
              framingText: msg.framingText || '',
            });
          } else {
            await handler.inject(msg.content);
          }
          sendResponse({ ok: true, platform, mode: fileMode ? 'file' : 'paste' });
        } catch (err) {
          console.error(`[heLLM][${platform}] inject failed`, err);
          sendResponse({ ok: false, platform, error: err?.message || 'Inject failed' });
        }
      })();
      return true; // async sendResponse
    }

    return false;
  });

  console.log(`[heLLM] transfer handler active on ${platform}`);
  return platform;
}
