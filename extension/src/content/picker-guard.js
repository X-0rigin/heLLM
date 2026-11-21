// Runs in the PAGE's JavaScript world (manifest "world": "MAIN") at
// document_start. AI sites open the file picker from code, for example
// Claude's "+" menu calls click() on an input that may never join the page,
// which no DOM check from the isolated content script can see. Wrapping the
// picker entry points closes that path.
//
// The isolated DLP script decides: it sets data-hellm-upload-blocked="1" on
// <html> while a file-upload rule blocks. Blocked attempts are announced with a
// `hellm:upload-blocked` event, which the isolated script turns into the banner
// and a violation report.
(() => {
  if (window.__hellmPickerGuard) return;
  window.__hellmPickerGuard = true;

  const blocked = () => document.documentElement?.dataset.hellmUploadBlocked === '1';
  const announce = (via) => document.dispatchEvent(new CustomEvent('hellm:upload-blocked', { detail: via }));

  const proto = HTMLInputElement.prototype;
  for (const name of ['click', 'showPicker']) {
    const original = proto[name];
    if (typeof original !== 'function') continue;
    proto[name] = function (...args) {
      if (this.type === 'file' && blocked()) {
        announce('file picker');
        return undefined;
      }
      return original.apply(this, args);
    };
  }

  for (const name of ['showOpenFilePicker', 'showDirectoryPicker']) {
    const original = window[name];
    if (typeof original !== 'function') continue;
    window[name] = function (...args) {
      if (blocked()) {
        announce(name);
        return Promise.reject(new DOMException('Blocked by your organisation', 'AbortError'));
      }
      return original.apply(this, args);
    };
  }
})();
