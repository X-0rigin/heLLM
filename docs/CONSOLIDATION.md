# heLLM consolidation

This repository is the base for the merged heLLM product. It was forked from the
STYX codebase (DLP for AI tools) and renamed. Bearer modules are ported into it
module by module; nothing from Bearer has been merged yet.

## Folder map

| Path | Contents | Origin |
|---|---|---|
| `extension/` | Chrome MV3 extension "heLLM Guard": `src/manifest.json`, `background.js` (service worker: policy sync, violation relay, blocked-LLM overlay), `content.js` (DLP engine injected into AI sites), `popup.*` (login and status). Built with esbuild via `build.mjs`. | STYX |
| `backend/` | Express + PostgreSQL REST API. `src/app.js`, `src/routes/*`, `src/middleware/auth.js` (JWT + role gate), `src/services/*` (email, org seeding), `src/migrations/*.sql` + `run.js`. | STYX |
| `dashboard/` | React + Vite admin console (`app.hellm.io`). `src/pages/*`, `src/components/*`, `src/lib/*`, CSS-variable design system in `src/styles/`. | STYX |
| `shared/` | Code imported by more than one package. Empty today; STYX had no shared modules. | — |
| `docs/` | Project documentation, including this file. | — |
| `assets/` | Repository artwork used by the README. | STYX |

Contributor rules live in `CLAUDE.md` at the repository root.

## Bearer modules to port

| Module | Target location | Status |
|---|---|---|
| Platform adapters (Claude, ChatGPT, Gemini) | `extension/` | pending |
| Transfer flow | `extension/` | pending |
| File mode | `extension/` | pending |
| Selective transfer | `extension/` | pending |
| Token budgets | `extension/`, `shared/` | pending |
| Compaction | `extension/`, `shared/` | pending |
| Click-to-jump | `extension/` | pending |
| FAB panel | `extension/` | pending |
| Anonymous device registration | `backend/`, `extension/` | pending |
| Audit log table | `backend/src/migrations/` | pending |
| Memberships table | `backend/src/migrations/` | pending |

Target locations are provisional and will be confirmed as each module is ported.
