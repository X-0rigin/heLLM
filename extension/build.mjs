import { build } from 'esbuild'
import { copyFileSync, mkdirSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { DEV_PUBLIC_KEY, extensionIdFromKey } from './dev-key.mjs'

const mode = process.argv[2] || 'dev'

const envs = {
  dev: {
    API_BASE:    'http://localhost:3000/api',
    CONSOLE_URL: 'http://localhost:5173',
  },
  production: {
    API_BASE:    'https://api.hellm.io/api',
    CONSOLE_URL: 'https://app.hellm.io',
  },
}

const preset = envs[mode]
if (!preset) {
  console.error(`Unknown mode "${mode}". Use "dev" or "production".`)
  process.exit(1)
}

// Self-hosters point a production build at their own servers with
// HELLM_API_BASE and HELLM_CONSOLE_URL; both must be https.
const config = {
  API_BASE:    process.env.HELLM_API_BASE    || preset.API_BASE,
  CONSOLE_URL: process.env.HELLM_CONSOLE_URL || preset.CONSOLE_URL,
}
if (mode === 'production') {
  for (const [key, value] of Object.entries(config)) {
    if (!value.startsWith('https://')) {
      console.error(`${key} must be an https URL for a production build, got "${value}".`)
      process.exit(1)
    }
  }
}

// Local and store builds never share a folder, so a store build cannot replace
// the copy loaded in Chrome for local testing (and point it at production).
//   dev        → dist-dev/  (load unpacked from here; talks to localhost)
//   production → dist/      (zip for the Chrome Web Store; talks to api.hellm.io)
const dist = mode === 'dev' ? 'dist-dev' : 'dist'
mkdirSync(dist, { recursive: true })

// ── Bundle the three entry points ────────────────────────────────────────────
// Each becomes one self-contained IIFE: MV3 content scripts cannot load ES
// modules, and a single file per surface keeps the manifest unchanged.
await build({
  entryPoints: {
    background: 'src/background/index.js',
    content:    'src/content/index.js',
    popup:      'src/popup/index.js',
    'picker-guard': 'src/content/picker-guard.js',
  },
  outdir:   dist,
  bundle:   true,
  format:   'iife',
  define: {
    __API_BASE__:    JSON.stringify(config.API_BASE),
    __CONSOLE_URL__: JSON.stringify(config.CONSOLE_URL),
  },
  platform: 'browser',
  target:   'chrome110',
  minify:   mode === 'production',
  sourcemap: mode === 'dev' ? 'inline' : false,
  logLevel: 'warning',
})

// ── Copy static files ────────────────────────────────────────────────────────
for (const f of ['popup.html', 'popup.css', 'manifest.json', 'schema.json']) {
  copyFileSync(join('src', f), join(dist, f))
}

// ── Copy brand assets (source of truth: assets/brand at the repo root) ───────
mkdirSync(join(dist, 'brand'), { recursive: true })
for (const f of readdirSync('brand')) {
  copyFileSync(join('brand', f), join(dist, 'brand', f))
}

// ── Copy icons ───────────────────────────────────────────────────────────────
if (existsSync('icons')) {
  mkdirSync(join(dist, 'icons'), { recursive: true })
  for (const f of readdirSync('icons')) {
    copyFileSync(join('icons', f), join(dist, 'icons', f))
  }
}

// ── Stable ID for unpacked dev builds only ───────────────────────────────────
if (mode === 'dev') {
  const manifest = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'))
  manifest.key = DEV_PUBLIC_KEY
  writeFileSync(join(dist, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
}

console.log(`Built for ${mode}  API_BASE=${config.API_BASE}`)
if (mode === 'dev') console.log(`Dev extension ID: ${extensionIdFromKey(DEV_PUBLIC_KEY)}`)
