// Content-script entry. Bundled by esbuild into dist/content.js, so the
// modules below may use imports (content scripts themselves cannot).
//
//   ./dlp.js       the DLP engine: policy enforcement, submit interception,
//                  redaction, upload blocking, overlays (runs at import)
import './dlp.js';
