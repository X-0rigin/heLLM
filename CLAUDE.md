# heLLM — contributor & agent guide

heLLM is a multi-tenant SaaS that stops employees from leaking sensitive data to AI tools
(ChatGPT, Claude, Gemini, …). It is a DLP (data-loss-prevention) product: a Chrome
extension enforces an org's policy in the browser; a web console manages that policy; a
Node API ties them together. The data it captures (violation snippets) often *contains the
very secrets it polices*, so security is the product, not a feature.

## Monorepo layout

| Path | What it is | Stack |
|------|-----------|-------|
| `backend/`  | REST API + Postgres | Express, `pg` (raw SQL, no ORM), JWT auth |
| `dashboard/`| Admin console (`app.hellm.io`) | React + Vite, CSS variables design system |
| `extension/`| Chrome MV3 extension "heLLM Guard" | vanilla JS, esbuild |

The marketing site (`hellm.io`) is a **separate repo** — its signup form posts to this API
but its code is not here.

## Commands

```bash
# backend  (http://localhost:3000)
cd backend && npm run dev            # nodemon
npm run migrate                      # run pending SQL migrations
npm run create-admin                 # bootstrap an admin (needs ADMIN_EMAIL/ADMIN_PASSWORD)

# dashboard (http://localhost:5173, proxies /api → :3000)
cd dashboard && npm run dev
npm run build

# extension
cd extension && npm run dev          # build to dist-dev/ with API_BASE=localhost:3000 (load unpacked from here)
npm run build                        # build to dist/ with API_BASE=api.hellm.io (PRODUCTION, store zip)
```

## Deploy — read before you push

- **`git push origin main` IS the production deploy.** Backend and dashboard auto-deploy
  from `main` to Railway. The workflow `deploy-gate.yml` only blocks a deploy once Railway's
  Wait for CI is on (see `docs/DEPLOY.md`). There is no staging.
  The first time new backend code runs is in production.
- Backend boots with `npm run migrate && npm start` — migrations run on every boot.
- The extension is **not** auto-deployed: bump the version in `extension/src/manifest.json`
  *and* `extension/package.json`, `npm run build`, zip `dist/`, upload to the Chrome Web
  Store (manual review, hours–days). The store *listing summary* is edited separately in the
  Dev Console and is not part of the zip.
- Prod secrets live only in the Railway dashboard (`JWT_SECRET`, `DATABASE_URL`,
  `RESEND_API_KEY`, …) — never in the repo. A missing one has already caused a full auth
  outage.

## Ground rules

These are non-negotiable. A change must clear every security rule that applies to it.
(Background: a 2026-06-12 full-codebase audit found 54 issues — the lesson is that abstract
principles don't prevent bugs; concrete checkable rules do.)

### How we work
1. **No temporary patches.** Right way over fast way, even at the cost of time/complexity.
2. **Collaborate — ask questions.** Clarify requirements and surface edge cases before building.
3. **Verify before handoff, and automate it.** Manually curl/exercise the change now; add an
   automated test for any `backend/src` or `extension/src` behaviour change. Stand up CI — push
   is deploy, so unverified code reaches customers.
4. **No code debt.** No dead config, abandoned collections, tracked `node_modules`, or
   half-finished work. `git status` must be clean before a push.

### Security (concrete)
5. **Authorization ≠ authentication.** `requireAuth` proves *who*; it never authorises *what*.
   Every mutating/admin route declares an explicit role gate (`requireRole('admin')`). A
   role-agnostic route carries a comment saying why. Org-scoping (below) is not authorization.
6. **Fail fast on misconfiguration.** Validate required env vars at boot and `exit(1)` on a
   missing/placeholder value. Health checks hit the DB, not a static 200.
7. **Security-gating responses never silently degrade to "allow."** An endpoint that
   enables/disables enforcement (e.g. `/api/policy`) must signal an explicit error when it
   can't identify the tenant — never `200 {rules:[]}` (= zero DLP). Policy-caching clients
   treat any non-2xx as a failed sync and keep last-known-good.
8. **CSPRNG for all security randomness** (`crypto.randomBytes`/`randomInt`). `Math.random` is
   banned for passwords, tokens, keys.
9. **Output-encode tenant/user data at the sink.** Never `innerHTML` policy- or user-controlled
   strings — `textContent` or escape. One shared escaper for all email templates.
10. **No secrets in git — enforced.** `.env`, tokens, API-client env files (bruno/postman) are
    gitignored; a pre-commit secret scan blocks regressions. A secret in config/UI must be
    enforced by code or deleted.
11. **Throttle and isolate writes.** Every unauthenticated endpoint has its own rate limiter;
    every multi-write request runs in a single DB transaction.

### Multi-tenancy (data isolation)
12. Every tenant-scoped table has `org_id REFERENCES organisations(id)`. **Every read filters
    `WHERE org_id = req.user.org_id`; every insert sets `org_id` from the JWT, never the request
    body.** Unique constraints are `UNIQUE (org_id, x)`, never global. New orgs get seeded
    defaults. Public/extension endpoints derive the org from an authenticated token, not a
    caller-supplied email. Migrations that add `org_id` backfill, then set `NOT NULL`.

### Code quality
13. **Reuse, don't duplicate.** Read existing CSS variables/classes/components before adding
    new ones; inline styles only when unavoidable. Centralise cross-cutting config (password
    policy, bcrypt cost, escaping) in one module rather than inline literals.
