import { build } from 'esbuild'
import { copyFileSync, mkdirSync, existsSync, readdirSync } from 'fs'
import { join } from 'path'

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

const config = envs[mode]
if (!config) {
  console.error(`Unknown mode "${mode}". Use "dev" or "production".`)
  process.exit(1)
}

const dist = 'dist'
mkdirSync(dist, { recursive: true })

// ── Bundle JS files ──────────────────────────────────────────────────────────
await build({
  entryPoints: ['src/background.js', 'src/popup.js', 'src/content.js'],
  outdir:   dist,
  bundle:   false,
  define: {
    __API_BASE__:    JSON.stringify(config.API_BASE),
    __CONSOLE_URL__: JSON.stringify(config.CONSOLE_URL),
  },
  platform: 'browser',
  target:   'chrome110',
  minify:   mode === 'production',
})

// ── Copy static files ────────────────────────────────────────────────────────
for (const f of ['popup.html', 'popup.css', 'manifest.json']) {
  copyFileSync(join('src', f), join(dist, f))
}

// ── Copy assets ──────────────────────────────────────────────────────────────
if (existsSync('hellm-logo.png')) {
  copyFileSync('hellm-logo.png', join(dist, 'hellm-logo.png'))
}

// ── Copy icons ───────────────────────────────────────────────────────────────
if (existsSync('icons')) {
  mkdirSync(join(dist, 'icons'), { recursive: true })
  for (const f of readdirSync('icons')) {
    copyFileSync(join('icons', f), join(dist, 'icons', f))
  }
}

console.log(`Built for ${mode}  API_BASE=${config.API_BASE}`)
