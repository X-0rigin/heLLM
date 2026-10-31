# Schema mapping: Bearer backend → heLLM backend

Source of truth for porting Bearer's data model into this repo. Facts come from a
read-only pass over `/Users/xorigin/Projects/charon/backend` (Bearer, 2 migrations,
5 route files) and this repo's `backend/` (19 migrations, 11 route files) on 2026-10-24,
followed by an adversarial review (nine independent fact-checkers and critics, every
finding re-verified against source) whose confirmed corrections are folded in.
Proposals are marked as such. No code has been written against this document yet.

Conventions used below: **heLLM** = this repo's backend. **Bearer** = the charon backend
(package name `charon-backend`; product name Bearer). Column types are quoted as declared.

Baseline differences that affect every section:

| | heLLM | Bearer |
|---|---|---|
| Primary keys | `SERIAL` on every entity table (`settings` is a singleton `INTEGER PK DEFAULT 1`, `user_groups` is a composite PK) | `uuid PRIMARY KEY DEFAULT uuid_generate_v4()` on every entity table (`schema_migrations` keys on `filename text`) |
| Org table name | `organisations` | `organizations` |
| Migration tracker | `_migrations` (`src/migrations/run.js`) | `schema_migrations` (`src/migrate.js`) |
| Migration runner | Wraps each file in one transaction. On a duplicate-table/column error (`42P07`, `42701`) it **rolls the whole file back, does not record it in `_migrations`, and moves on**, so that file re-runs on every later boot. Any other error calls `process.exit(1)`, which crash-loops the deployment | Wraps each file in a transaction; any error aborts. `002_memberships.sql` carries its own `BEGIN`/`COMMIT`, which defeats that wrapper for that file; strip them when porting |
| JSON body limit | `64kb`, global (`app.js:64`) | `10mb`, global (`server.js:37`) |
| Module system | CommonJS, Express 4, hand-rolled validation | ESM, Express 5, zod validation, pino logging |
| Boot checks | None. `JWT_SECRET` is read lazily; no DB probe; `/health` and `/api/health` are static `200` | zod env schema (`exit(1)` on missing/short `CHARON_JWT_SECRET`) and a `SELECT 1` probe in `index.js` that exits 1 if the DB is unreachable |
| Shipped state | In production on Railway | **Never contacted a backend in production.** The Bearer extension ships with `BACKEND_ENABLED = false` and a hard-coded `API_BASE = http://localhost:3000/api`. There are no Bearer production rows to migrate; the port is schema and code only, and the device flow below has never run against real users |

---

## 1. Tables that exist only in Bearer

Bearer's full table list after its two migrations: `schema_migrations`, `organizations`,
`users`, `memberships`, `contexts`, `transfers`, `audit_logs`. Of these, `organizations`
and `users` have heLLM counterparts (section 2). The rest are below.

**There is no `devices` table in Bearer.** Device identity is encoded into
`users.email` as `device-<uuid>@anonymous.charon`. The extension's `device_id` is a
UUID v4 generated lazily with `crypto.randomUUID()` the first time it registers
(triggered on install, on browser startup, and before any authenticated call) and kept
in `chrome.storage.local` under `charon_device_id`. It is regenerated whenever that
storage is wiped, so one browser can produce several device identities over time, and
Bearer's `clearAuth()` deliberately keeps it across token resets. A `devices` table is
proposed in section 3, not ported.

Every Bearer `id` column below is `uuid PRIMARY KEY DEFAULT uuid_generate_v4()`; no
insert supplies an id.

### 1.1 `memberships` (migration `002_memberships.sql`)

Purpose: many-to-many user ↔ org with a per-org role. Replaced `users.org_id` and
`users.role`, which 002 dropped after copying them into this table. Read on **every
authenticated request** by `middleware/auth.js` (revocation check) and by
`GET /api/me` and `POST /api/devices/register`.

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK` | |
| `user_id` | `uuid NOT NULL REFERENCES users ON DELETE CASCADE` | |
| `org_id` | `uuid NOT NULL REFERENCES organizations ON DELETE CASCADE` | |
| `role` | `text NOT NULL DEFAULT 'member' CHECK IN ('owner','admin','member')` | No route in Bearer ever checks the role; there is no `requireRole` |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | Used as "oldest membership wins" ordering in register |
| | `UNIQUE (user_id, org_id)` | |
| indexes | `idx_memberships_user_id (user_id)`, `idx_memberships_org_id (org_id)` | |

### 1.2 `contexts` (migration `001_initial.sql`)

Purpose: a captured AI conversation (the thing Bearer transfers between platforms).
Written by `POST /api/contexts`, read by `GET /api/contexts/:id` (404 for both missing
and other-org ids) and `GET /api/contexts` (org-scoped list, keyset pagination on
`created_at`). The Bearer extension calls only the POST and the single GET; the list
endpoint has no caller. `raw_content` holds the full transcript, so it is the most
sensitive table Bearer has.

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK` | |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |
| `org_id` | `uuid NOT NULL REFERENCES organizations ON DELETE CASCADE` | Set from JWT |
| `user_id` | `uuid REFERENCES users ON DELETE CASCADE` | Nullable in DDL, always set by the route |
| `source_platform` | `text NOT NULL CHECK IN ('claude','chatgpt','gemini')` | Bearer's three adapters |
| `raw_content` | `jsonb NOT NULL` | Envelope: `{version, source_platform, captured_at, conversation:[{role,content}], metadata}` |
| `processed_content` | `jsonb` | Always NULL in v1; the smart-engine path was stripped |
| indexes | `(org_id, created_at DESC)`, `(user_id, created_at DESC)` | |

### 1.3 `transfers` (migration `001_initial.sql`)

Purpose: a record that a context was pasted into a target platform. Write-only from
the API (`POST /api/transfers`, which first checks the context belongs to the caller's
org). Nothing reads it yet.

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK` | |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |
| `org_id` | `uuid NOT NULL REFERENCES organizations ON DELETE CASCADE` | |
| `user_id` | `uuid REFERENCES users ON DELETE CASCADE` | |
| `context_id` | `uuid NOT NULL REFERENCES contexts ON DELETE CASCADE` | |
| `source_platform` | `text NOT NULL` | Free text, no CHECK |
| `target_platform` | `text NOT NULL` | Free text, no CHECK |
| `status` | `text NOT NULL DEFAULT 'pending' CHECK IN ('pending','success','failed','blocked')` | DB default is `pending`; the API default is `success` |
| `error_message` | `text` | |
| indexes | `(org_id, created_at DESC)`, `(context_id)` | |

### 1.4 `audit_logs` (migration `001_initial.sql`)

Purpose: append-only record of state-changing calls, written by
`services/audit.js#logEvent`. Awaited inline but failure-tolerant: each caller awaits
the insert on the request path (so a slow audit write slows the request), and a failed
insert is logged as a warning and never fails the request. Payload is metadata only,
never conversation content. Events emitted today: `device.registered` (details
`{device_id}`, written in plaintext), `context.created`, `transfer.created`. Nothing
reads this table through the API.

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK` | |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |
| `org_id` | `uuid REFERENCES organizations ON DELETE CASCADE` | **Nullable** in Bearer |
| `user_id` | `uuid REFERENCES users ON DELETE SET NULL` | Actor |
| `event_type` | `text NOT NULL` | Dotted `resource.verb` |
| `resource_type` | `text` | `user`, `context`, `transfer` |
| `resource_id` | `uuid` | |
| `details` | `jsonb` | |
| `ip_address` | `inet` | From `req.ip` |
| `user_agent` | `text` | |
| indexes | `(org_id, created_at DESC)`, `(event_type, created_at DESC)` | |

### 1.5 `schema_migrations`

Bearer's migration tracker (`filename text PK, applied_at`). Not ported; this repo
keeps `_migrations`.

### 1.6 Seed rows

`001_initial.sql` inserts a fixed dev org (`00000000-…-0001`, "heLLM Dev Org",
`enterprise`) and a fixed owner `dev@hellm.io`. Not ported; heLLM seeds per org at
signup via `services/seedOrg.js`.

---

## 2. Tables in both, under different names or shapes

### 2.1 `organizations` (Bearer) vs `organisations` (heLLM)

| Column | heLLM `organisations` | Bearer `organizations` | Proposed merged |
|---|---|---|---|
| `id` | `SERIAL PK` | `uuid PK` | **Keep `SERIAL`.** Every heLLM FK, JWT `org_id` claim and dashboard route is integer |
| `name` | `VARCHAR(255) NOT NULL` | `text NOT NULL` | Keep |
| `plan` | `VARCHAR(20) DEFAULT 'trial'`, nullable; comment says `trial \| team \| business \| enterprise`; **no CHECK** | `text NOT NULL DEFAULT 'free'` | `NOT NULL DEFAULT 'trial'`, add `CHECK IN ('trial','free','team','business','enterprise')` **after** a normalising `UPDATE` (section 5). `free` is the personal-workspace plan |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | `timestamptz NOT NULL DEFAULT now()` | Keep |
| `admin_email` | `VARCHAR(255)`, no unique constraint | — | Keep. NULL for personal workspaces |
| `trial_ends_at` | `TIMESTAMP` | — | Keep. NULL for personal workspaces |
| `subscription_status` | `VARCHAR(20) DEFAULT 'trial'` (`trial\|active\|expired\|canceled`) | — | Keep; personal workspaces get `active` |
| `signup_source` | `VARCHAR(50)`, no CHECK (`website\|extension\|invited` by convention) | — | Keep, add value `device`. Stays unconstrained |
| `kind` | — | — | **New:** `VARCHAR(20) NOT NULL DEFAULT 'team' CHECK IN ('team','personal')`. Lets the console, billing, metrics and `requireRole` exclude the one-org-per-device workspaces |

Name: the merged table stays `organisations`. Bearer code must be renamed on port.

### 2.2 `users` (both)

heLLM's `users` is the result of migrations 001, 011, 015, 016, 017, 019. Bearer's is
001 minus the two columns 002 dropped (`org_id`, `role`) plus the three it added
(`last_login_at`, `display_name`, `avatar_url`).

| Column | heLLM | Bearer | Proposed merged |
|---|---|---|---|
| `id` | `SERIAL PK` | `uuid PK` | **Keep `SERIAL`** (JWT `id` claim, `rules.scope_id`, `user_groups`, `conversations`, `messages` all integer) |
| `email` | `TEXT NOT NULL UNIQUE` (global) | `text NOT NULL UNIQUE` (global) | Keep global `UNIQUE`. Login and password reset resolve a user by email before any org is known; that is the documented exception to the `UNIQUE (org_id, x)` rule. Multi-org membership is **out of scope** for the port (see 3.4) |
| `password` | `TEXT NOT NULL` (bcrypt) | — (no passwords at all) | **Make nullable.** Device identities have none. Add `CHECK (auth_kind = 'device' OR password IS NOT NULL)` |
| `auth_kind` | — | — (implicit: every user is a device) | **New:** `VARCHAR(20) NOT NULL DEFAULT 'password' CHECK IN ('password','device')`. Login must reject `device` rows before calling bcrypt |
| `role` | `TEXT NOT NULL DEFAULT 'admin'`, **no CHECK**; code uses `admin\|manager\|employee` | dropped in 002 (moved to `memberships.role`) | **Mirror, then drop** (section 3.4 and migration 028). Role lives on `memberships`. Default changed to `'employee'` in 023 so a writer that stops setting it cannot mint admins |
| `org_id` | `INTEGER NOT NULL REFERENCES organisations ON DELETE SET NULL` | dropped in 002 | **Keep**, redefined as the user's *active* org. Change FK action to `ON DELETE RESTRICT` (`SET NULL` on a `NOT NULL` column can never succeed) |
| `name` | `VARCHAR(255)` | `display_name text` | Keep `name`; port Bearer's `display_name` reads/writes onto it. Device users get `Anonymous device <8 hex>` |
| `avatar_url` | — | `text` | **Do not port.** No Bearer route reads or writes it |
| `status` | `VARCHAR(50) DEFAULT 'active'`, no CHECK. Writable values are `active\|inactive` only; `suspended` appears solely in the `GET /api/users?status=` filter and is never written | — | Keep. Treat as two-valued |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | `timestamptz NOT NULL DEFAULT now()` | Keep |
| `last_login_at` | `TIMESTAMP` | `timestamptz` | Keep heLLM column; device register updates it too |
| `activated_at` | `TIMESTAMP` | — | Keep |
| `password_needs_reset` | `BOOLEAN DEFAULT false` | — | Keep |
| `can_access_console` | `BOOLEAN DEFAULT false` | — | Keep for now. Set from role only at creation (signup hard-codes `true`, invite sets `role === 'admin'`) and by the one-shot backfill in migration 016. `PATCH /api/users/:id` changes `role` without resyncing it, so the flag can already disagree with role. Before it is ever derived from `memberships.role`, audit rows where `can_access_console <> (role = 'admin')` and decide per row |
| `password_reset_token` | `VARCHAR(255)` | — | Keep |
| `password_reset_expires` | `TIMESTAMP` | — | Keep |

### 2.3 Everything else

heLLM-only tables, untouched by the port: `rules`, `llms`, `violations`, `settings`,
`groups`, `user_groups`, `conversations`, `messages`. Personal workspaces created by
device registration must be seeded through `seedOrg()` **inside the registration
transaction** (section 3.2) so that `GET /api/policy` can never return an empty policy
for an individual.

---

## 3. Auth model

### 3.1 What exists

| | heLLM | Bearer |
|---|---|---|
| Identity bootstrap | `POST /api/auth/signup` (website form: creates `organisations` row + `admin` user + `seedOrg`, three unrelated writes, seed failure non-fatal), `POST /api/setup` (one-time admin via `SETUP_SECRET`), `POST /api/users` (admin invites employee with a temp password + email) | `POST /api/devices/register {device_id}`: look up `users.email = device-<id>@anonymous.charon`; if absent, INSERT user, INSERT personal org (`"<name>'s workspace"`, plan `free`), INSERT `owner` membership, audit `device.registered` (three inserts, **not in a transaction**) |
| Credential | email + bcrypt password (`POST /api/auth/login`). `source` is an unvalidated body string; the server only tests `source === 'console'` to apply the console gate, and any other or missing value receives a normal token | Possession of the `device_id` UUID. Anyone who knows it owns the identity. Bearer logs it to the browser console twice and writes it into `audit_logs.details` |
| JWT claims | `{ id, email, role, org_id, can_access_console }`, no `sub`, no `iss` | `{ sub, email, org_id, role, iss: 'charon-by-hellm' }` |
| JWT secret / expiry | `JWT_SECRET` (never validated), `JWT_EXPIRES_IN` default `7d` | `CHARON_JWT_SECRET` (min 32 chars enforced), `1d` |
| Per-request check | Verify signature only. DB lookup **only** for legacy tokens missing `org_id`/`role`. No revocation, no `status` check (login does not check `status` either, so a soft-deleted user can still log in) | Verify signature + issuer, then `SELECT … FROM memberships JOIN users JOIN organizations WHERE user_id AND org_id` on every request. Missing row ⇒ `403 membership_revoked` |
| Request context | `req.user = payload` (the decoded token) | `req.auth = { user:{id,email,display_name}, org:{id,name,plan}, role }` |
| Authorization | `requireRole(...roles)` against the JWT `role` claim, a snapshot of `users.role` at login; a role change takes effect only on re-login. All 33 call sites are `requireRole('admin')`; `manager`/`employee` are never gated on | None. `memberships.role` (`owner \| admin \| member`) is carried but never enforced |
| Console gate | `can_access_console` checked at login only, when `source === 'console'`. No other route reads it; admin routes are protected by `requireRole('admin')` | n/a (no UI) |
| Extension behaviour | Popup login with email + password; stores `hellm_token`, `hellm_user_email`, `hellm_user_name`, `hellm_user_org`. `401` ⇒ remove `hellm_token` only. **Any other non-2xx (including `403`) ⇒ keep the token and the last-known-good policy.** No token ⇒ skip policy sync and drop violation reports | Implemented but **shipped disabled** (`BACKEND_ENABLED = false`): `ensureRegistered()` on install, on startup and before every authed call; on `401`/`403` clears auth, re-registers the same `device_id` with `force: true` and retries once. Storage keys `charon_device_id`, `charon_auth_token`, `charon_auth_user`, `charon_auth_org` |
| Token renewal | None; user logs in again after 7 days | Automatic via re-registration (never exercised in production) |

### 3.2 Proposed single model

One `users` table holds both kinds of identity. One JWT format. One middleware.

**Identity kinds**

- `auth_kind = 'password'`: an org user. Created by signup, invite, or setup. Logs in
  with email + password. Active org is `users.org_id`.
- `auth_kind = 'device'`: an individual who installed the extension and never logged
  in. Created silently by `POST /api/devices/register`. Owns a personal organisation
  (`kind = 'personal'`, `plan = 'free'`, seeded by `seedOrg`). Email is synthetic and
  **server-generated, unrelated to `device_id`** (`device-<16 random hex>@anonymous.hellm.invalid`),
  because the email propagates into the JWT, `violations.user_email` and the console
  while `device_id` is a secret. Signup and invite reject addresses under
  `anonymous.hellm.invalid`. Password is NULL.

**`devices` table (new, proposed)**

Makes the device a first-class row instead of a string inside `users.email`, so a
device can be attributed to an org user, listed per org, and revoked by an admin.
`devices.user_id` is an **attribution and kill-switch pointer, never an identity
source** for password users (see flows).

| Column | Type | Notes |
|---|---|---|
| `id` | `SERIAL PK` | Goes into the JWT as `did` |
| `device_id` | `UUID NOT NULL UNIQUE` | Client-generated; the lookup key. A bearer secret: never logged, never written to `audit_logs`. This is the second documented global-unique exception to rule 12 (resolved before the tenant is known) |
| `user_id` | `INTEGER NOT NULL REFERENCES users ON DELETE CASCADE` | The identity this device currently acts as or is attributed to |
| `created_at`, `last_seen_at` | `TIMESTAMPTZ` | `last_seen_at` updated on each register |
| `user_agent`, `extension_version` | `TEXT` | From the register request |
| `revoked_at` | `TIMESTAMPTZ` | Revokes outstanding **device-bound** tokens (those carrying `did`) on the next request and refuses re-registration and claims of this `device_id`. It is not a per-user or per-machine control: a user with valid credentials can rotate the id and register afresh; `users.status = 'inactive'` is the user-level switch. No admin route sets it yet |
| indexes | `(user_id)` | "Devices of org X" is `devices d JOIN users u ON u.id = d.user_id WHERE u.org_id = X`. There is deliberately **no `devices.org_id`**: a denormalised copy of `users.org_id` would drift on claim and org switch |

**Flows**

1. *Install, no login.* Extension calls `POST /api/devices/register` (own per-IP rate
   limiter, shipped in the same commit as the route). Server, on one checked-out client
   in one transaction: find `devices.device_id`.
   - Absent: INSERT `users(auth_kind='device')`, INSERT `organisations(kind='personal',
     plan='free', subscription_status='active', signup_source='device')`, INSERT
     `memberships(owner)`, INSERT `devices`, run `seedOrg(orgId, { orgName, client })`, write the
     `device.registered` audit row (details carry `devices.id`, not `device_id`). Any
     failure rolls everything back and returns 5xx; **a personal org is never committed
     unseeded**, because an unseeded org makes `/api/policy` return `rules: []`, which the
     content script enforces as "allow everything".
   - Present and `users.auth_kind = 'device'`, `users.status = 'active'`,
     `revoked_at IS NULL`: update `last_seen_at`/`last_login_at`, mint a token.
   - Present and `users.auth_kind = 'password'` (a claimed device): **no token.** Return
     `401 {error, code:'login_required'}`; the extension shows the popup login.
     Possession of a `device_id` must never become a password-free login for an org
     user. (Every denial body is `{error, code}`; `code` is the stable field.)
   - `revoked_at` set or `users.status <> 'active'`: `403` with a body the extension
     treats as terminal (no re-register loop).
2. *Org employee logs in on the extension (the claim).* Popup login as today, with two
   additions: the request carries `device_id` **and** `Authorization: Bearer <current
   device token>`. The server claims only if that token's `sub` equals the current
   `devices.user_id` (proof of possession) and the device is not revoked; it then sets
   `devices.user_id` to the logged-in user in the same transaction as `last_login_at`.
   If the device is already attributed to a different password user, it is not
   re-pointed; the response tells the extension to rotate its `device_id` and register
   afresh. The anonymous user is marked `inactive` in the same transaction (it is
   unreachable from now on) and its personal org is left in place for the cleanup job
   (its violations and contexts stay there; nothing is migrated). The returned JWT is
   the org user's, with `did` set. Policy sync now returns the org's policy.
3. *Console login.* Unchanged, except login and register both refuse
   `users.status <> 'active'`, and `requireAuth` does the membership and device checks.
4. *Sign-out on the extension.* Clears the token **and** generates a fresh `device_id`
   (the old row keeps its attribution for audit). Re-opening the extension then falls
   into flow 1 as a new anonymous device.
5. *Token expiry.* Device tokens: `1d`, silently renewed by re-registering, for
   `auth_kind='device'` only. Password tokens: keep `7d`; renewal is the popup login.
6. *Cleanup of orphaned personal orgs* (`npm run cleanup-personal-orgs`, shipped with
   024; run it on a schedule). A personal org is reclaimed when every member is an
   `auth_kind='device'` user that is inactive (claimed away) or whose devices are all
   gone, re-pointed, revoked, or unseen for `PERSONAL_ORG_RETENTION_DAYS` (default 30),
   so never-claimed spam registrations age out and a live install is kept. Per org,
   one transaction: `DELETE FROM rules WHERE org_id = $1 AND scope='user'`
   (`rules.scope_id` has no FK), `DELETE FROM users` for the members (cascades
   memberships, devices, user_groups, conversations, messages; contexts/transfers and
   audit `user_id` → NULL), then `DELETE FROM organisations` (cascades the rest).
   Deleting the org first is blocked by `users.org_id ON DELETE RESTRICT`, by design.
   Register is unauthenticated and each new `device_id` provisions a whole tenant, so
   first-sighting provisioning is also capped globally at `PERSONAL_ORG_HOURLY_CAP`
   (default 300) new personal orgs per hour (`503 provisioning_paused`); known devices
   still renew. Every org-level metric must filter `kind = 'team'`.

**Merged extension contract** (the backend above depends on it)

- The heLLM extension has no device id today. It gains `hellm_device_id` generated
  lazily like Bearer's, plus `ensureRegistered()` on install, on startup, and before
  the first policy sync when no token is stored.
- `401` with a device token ⇒ re-register. `401` with a password token or
  `login_required` ⇒ clear token, show popup login. `403` with an identity error code
  (`membership_revoked`, `user_inactive`, `device_revoked`) ⇒ clear the token, keep
  the last-known-good policy enforcing, prompt login, stop reporting. Today's
  extension treats every `403` as a transient failed sync and keeps the token, so the
  backend returns **`401` for identity failures to everyone** until the operator sets
  `AUTH_IDENTITY_DENIAL_403=true`, after which it returns `403` to everyone. There is
  no per-version logic; flip the switch only when 2.2.0+ is the installed majority.
- Bearer's client code is wired to a hard-coded `API_BASE`; on port it must use this
  repo's esbuild `__API_BASE__` define.

**JWT**

Claims: `{ sub, id, email, org_id, role, auth_kind, did, iss: 'hellm' }`.

- Cutover compatibility (at least `JWT_EXPIRES_IN`, i.e. 7 days, after the deploy):
  `requireAuth` resolves the user as `payload.sub ?? payload.id`, does **not** pass
  `issuer` to `jwt.verify`, and keeps the legacy org_id/role fallback. New tokens carry
  both `sub` and `id` from day one. A follow-up commit after the window enables issuer
  verification, requires `sub`, drops `id`, and deletes the fallback. Without this,
  every console session and every extension is logged out at deploy time, and the
  extension drops violation reports until the employee re-logs in.
- One secret, `JWT_SECRET`. **Precondition before shipping a boot-time length check:**
  confirm in the Railway dashboard that the production value is ≥ 32 characters. If it
  must be rotated, do that as its own announced change, because rotation invalidates
  every outstanding token. Until confirmed, the boot check fails only on a missing or
  placeholder value and warns on length.
- `CHARON_JWT_SECRET` and the `charon-by-hellm` issuer do not survive the port.

**`requireAuth`**

Adopt Bearer's DB-backed check: verify, then

```sql
SELECT m.role, u.status, u.auth_kind, u.email, o.kind AS org_kind, o.plan,
       d.revoked_at
  FROM memberships m
  JOIN users u         ON u.id = m.user_id
  JOIN organisations o ON o.id = m.org_id
  LEFT JOIN devices d  ON d.id = $did
 WHERE m.user_id = $user_id AND m.org_id = $org_id
```

No row, `u.status <> 'active'`, or `d.revoked_at IS NOT NULL` ⇒ identity failure
with the error codes above. **Status is `401` by default** and becomes `403` only
when `AUTH_IDENTITY_DENIAL_403=true` is set. Flipping it is blocked on extension
2.2.0 being the installed majority: earlier extensions clear their token only on
`401` and treat `403` as a transient failed sync. The middleware always sets
`req.user = { id, org_id, email, role, auth_kind, org_kind, status, did }` from this
query, so every existing route keeps reading `req.user.id` and `req.user.org_id`. Role
comes from the query, not the token, so a role change, deactivation or device
revocation takes effect on the next request.

**`requireRole`**

`owner` satisfies `requireRole('admin')` **only when `req.user.org_kind = 'team'` and
`req.user.auth_kind = 'password'`**. Device identities are `owner` of their personal
org but are denied on every admin route. Without this, anyone who can POST a UUID to
the unauthenticated register endpoint becomes an admin-equivalent caller of
`POST /api/users` and `POST /api/users/:id/resend-invite`, which send email through
Resend to any address with no per-route limiter.

### 3.3 What changes on `users`

| Change | Reason |
|---|---|
| `password` becomes nullable, with `CHECK (auth_kind = 'device' OR password IS NOT NULL)` | Device identities have no password |
| add `auth_kind VARCHAR(20) NOT NULL DEFAULT 'password'` | Login and admin UIs must distinguish the two kinds explicitly, not by sniffing the email domain |
| `role` default `'admin'` → `'employee'` | Once code stops writing the column, the old default would store every new user as admin |
| `org_id` FK action `ON DELETE SET NULL` → `ON DELETE RESTRICT` | Column is `NOT NULL`; the current declaration can never fire successfully |
| `role` dropped (migration 028, later) | Role moves to `memberships` |
| Everything else unchanged | |

### 3.4 Does `memberships` replace `users.role` or sit beside it?

**It replaces `users.role` and sits beside `users.org_id`.**

- `memberships.role` becomes the only place a role is stored. Vocabulary:
  `owner | admin | manager | employee`. **Only `owner` is new; no existing value is
  renamed.** Renaming `employee` would couple the backend validators
  (`users.js` lines 30, 98, 201), the dashboard role picker and badges (`Users.jsx`,
  `UserDetail.jsx`, `Search.jsx`) and the backfill into one push for no functional
  gain. Nothing gates on `manager` today, but the invite UI and `rules.notify =
  'admin_manager'` reference it, so it stays.
- `users.org_id` is kept and means "active org". The honest reason: `req.user.org_id`
  (39 reads across the routes) is the **token claim**, not the column, and would be
  unaffected by dropping it. The column's real readers are token issuance at login,
  `/api/auth/me`, the legacy-token fallback, and eleven tenant-membership checks of the
  form `WHERE id = $1 AND org_id = $2` in `users.js`, `groups.js` and `rules.js`. Those
  eleven are exactly the queries that would have to move to `memberships` if a user
  could ever hold two memberships.
- **Multi-org membership is out of scope for the port.** No flow creates a second
  `memberships` row for an existing user; `POST /api/users` keeps returning 409 for an
  existing email; `users.status` remains a global flag. Enabling multi-org later
  requires moving `status` to `memberships`, re-scoping the eleven checks, and deciding
  what happens to tokens issued for the previous org (today they would stay valid until
  expiry; a `users.token_version` claim would fix that).
- **No composite FK** `(users.id, users.org_id) → memberships(user_id, org_id)`. With it,
  removing a member's row for their only org fails at commit (23503), which makes the
  "no row ⇒ 403" revocation story impossible. The invariant "a membership row exists for
  `(users.id, users.org_id)`" is enforced in code: every writer that inserts a user
  inserts the membership on the same client in the same transaction, and migration 028
  refuses to run if the invariant does not hold.
- Removing a user from their org stays what it is today: `status = 'inactive'`
  (soft delete). `requireAuth` denies on status, so it is immediate.

Backfill for the initial `memberships` rows (migration 022), written out because the
prose version was underspecified:

```sql
INSERT INTO memberships (user_id, org_id, role, created_at)
SELECT u.id, u.org_id,
       CASE
         WHEN u.role = 'admin' AND u.email = o.admin_email THEN 'owner'
         WHEN u.role IN ('admin','manager','employee')      THEN u.role
         ELSE 'employee'                       -- unknown values degrade, never abort
       END,
       u.created_at
  FROM users u
  JOIN organisations o ON o.id = u.org_id
ON CONFLICT (user_id, org_id) DO NOTHING;

-- Orgs still without an owner: promote the oldest ACTIVE admin (ties broken by id,
-- because 011 inserted several users in one statement sharing one NOW()).
UPDATE memberships m SET role = 'owner'
 WHERE m.id = (SELECT m2.id FROM memberships m2
                 JOIN users u2 ON u2.id = m2.user_id
                WHERE m2.org_id = m.org_id AND m2.role = 'admin' AND u2.status = 'active'
                ORDER BY u2.created_at, u2.id LIMIT 1)
   AND NOT EXISTS (SELECT 1 FROM memberships m3 WHERE m3.org_id = m.org_id AND m3.role = 'owner');
```

The `admin_email` match is conditioned on `role = 'admin'` because an org admin can
demote the signup account via `PATCH /api/users/:id` and nothing updates
`admin_email`; an unconditioned match would re-promote it at boot. An org with no
active admin ends with no owner; `requireRole('admin')` keeps working for its admins
and the console should surface the gap.

### 3.5 Managed enrolment (added 2026-10-31, migration 030)

An employee on a managed Chrome profile is signed in with no password prompt:
`POST /api/auth/enrol {enrolment_key, email, device_id}`. This adds a third session
kind to the model in 3.2. Where it differs from 3.2:

- **`auth_kind = 'enrolled'` is a property of the session, not of the user.** It lives
  in the token. `users.auth_kind` stays `password`, its CHECK is unchanged, and
  `req.user.auth_kind` reports `enrolled` for these tokens.
- **The credential proves less than a password.** The key is readable on every managed
  machine and the email comes from the client (`chrome.identity`), so a key holder can
  name any active user of that org. An enrolled session is "a managed browser of this
  org", not "this person". Consequences, all enforced server-side:
  - `requireRole` denies enrolled sessions on every role-gated route, even for an
    admin's email. `/api/auth/me` reports `can_access_console: false`, and password
    change is refused. Admins sign in with a password.
  - The token's `ekid` ties it to its key. `requireAuth` refuses it on the next request
    once that key is revoked (`enrolment_revoked`; status follows
    `AUTH_IDENTITY_DENIAL_403`).
  - Tokens live 1 day, like device tokens, and the extension renews them by re-enrolling.
  - **Residual risk, accepted for now:** a key holder can report violations under a
    colleague's name and read that colleague's own contexts by id. Closing it needs a
    verified identity, such as Google OIDC or `chrome.enterprise` attestation.
- **The claim still requires proof of possession.** Taking a device from an anonymous
  identity needs the current device token (`device_token_required`, `device_not_held`):
  the key proves org membership, not possession of that browser. An unseen `device_id`
  is attributed directly. A device held by another password user is not re-pointed and
  the response says to rotate. Login and enrolment share `services/deviceClaim.js`.
- **Global-unique exception:** `org_enrolment_keys.key_hash` is the third exception to
  rule 12, because it is resolved before the tenant is known.
- A revoked key and an unknown key give the same `403 enrol_invalid_key`. An unknown,
  inactive or other-org email gives `403 enrol_unknown_email`, is audited, and never
  creates a user.
- Limiters: per IP (`ENROL_IP_LIMIT`, default 600/hour, high because an office shares
  one NAT address) and per key (`ENROL_KEY_LIMIT`, default 3000/hour).
- Extension: when a managed key is present it never registers an anonymous device, so a
  refused enrolment cannot silently drop an employee into a personal workspace with the
  default policy. It keeps last-known-good and shows the login screen.

---

## 4. Routes that exist only in Bearer

All paths are mounted under `/api`. "Bearer auth" means `requireAuth` with the
membership check. "Caller" says whether the Bearer extension actually calls the route.

| Method | Path | Auth | Caller | Purpose |
|---|---|---|---|---|
| `GET` | `/health` | none | — | DB ping (`SELECT 1`) with latency; `503 degraded` when the DB is down. heLLM's `/health` and `/api/health` are static `200` and never touch the DB |
| `POST` | `/devices/register` | none | yes | Anonymous bootstrap described in 3.1. Body `{device_id: uuid}`; returns `{token, created, user, org:{id,name,plan,role}}`. Idempotent per `device_id`. **No rate limiter** |
| `GET` | `/me` | Bearer | no | `{ user:{id,email,display_name}, current_org:{id,name,plan}, role, memberships[] }`. heLLM's `GET /api/auth/me` returns a single flat `{ user:{…, org_name, plan, trial_ends_at, subscription_status} }` with **no org id**; the dashboard and popup consume that flat shape. Merge: keep the flat `user`, add `current_org` and `memberships` beside it |
| `POST` | `/contexts` | Bearer | yes | Store a captured conversation envelope (zod-validated); audit `context.created`; `201` with the row. **Needs its own `express.json({limit})` on this path**; Bearer's own paste limits (32k–100k chars) already exceed heLLM's global 64 KB, so a port without it returns `413` on every real capture |
| `GET` | `/contexts` | Bearer | no | Org-scoped list, newest first, `?limit=1..100` (default 50), `?before=` cursor accepting only UTC ISO 8601 with `Z` suffix (zod 3 `.datetime()` default; offsets and date-only are `400`), compared as `created_at < $before`. Exposes every member's transcripts to every other member. No caller today: gate behind `requireRole` or defer |
| `GET` | `/contexts/:id` | Bearer | yes | Single context, scoped by `org_id`; `404` for both missing and foreign ids |
| `POST` | `/transfers` | Bearer | yes | Record a paste into a target platform; verifies `context_id` is in the caller's org; audit `transfer.created` |

Cross-cutting behaviour only in Bearer (not routes, but part of the port decision):
every request gets an `x-request-id` (the client's header is used verbatim and
unvalidated when present, else `randomUUID()`), echoed back and bound into a pino child
logger; zod errors map to `400 validation_failed`; `AppError(message, status, code)` for
typed errors; audit logging service; fail-fast at boot on both env (zod) and DB
(`SELECT 1` probe); `10mb` JSON body limit; CORS restricted to `chrome-extension://*`
plus `localhost` in development (heLLM also allows the AI-site origins and the
console/marketing hosts).

Route overlap worth naming: both repos own `requireAuth`; the merged one is the
heLLM signature (`req.user`) with the Bearer membership check inside.

### Environment variables

| Variable | Bearer | heLLM | Merged |
|---|---|---|---|
| `DATABASE_URL` | required (default local) | read, with `DB_HOST/PORT/NAME/USER/PASSWORD` fallback | Keep heLLM behaviour; validate presence at boot |
| `PORT`, `NODE_ENV` | yes | yes | Keep |
| `LOG_LEVEL` | yes (pino) | — | Exists only if pino is ported. Decision deferred with the logging decision above |
| `CHARON_JWT_SECRET` | required, ≥ 32 | — | Dropped; `JWT_SECRET` is the one secret |
| `JWT_SECRET` | — | read lazily | Validated at boot (see precondition) |
| `JWT_EXPIRES_IN` | — | default `7d`, all tokens | Applies to **password** tokens only; the device TTL (`1d`) is a code constant |
| `SETUP_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | — | setup route / create-admin script | Keep; both writers must create an org + membership (appendix 1) |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `CONTACT_INBOX_EMAIL`, `FRONTEND_URL` | — | yes | Keep |
| `EXTENSION_API_KEY` | — | in `.env.example`, **read by nothing** | Delete from `.env.example` (dead config, rule 4) |

---

## 5. Migration plan

Numbering continues from `019_multitenancy_phase6_notnull.sql`.

Rules for every file, because of how `run.js` behaves:

- The runner wraps each file in one transaction. On `42P07`/`42701` it rolls the whole
  file back, leaves it unrecorded, and re-runs it on every later boot; on **any other
  error it exits 1 and the deployment crash-loops**. So: `CREATE TABLE/INDEX IF NOT
  EXISTS`, `ADD/DROP COLUMN IF (NOT) EXISTS`, and every `ADD CONSTRAINT` wrapped in the
  migration-018 guard (`IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = …)`),
  because a duplicate constraint raises `42710`, which is **not** swallowed.
- Do not put `BEGIN`/`COMMIT` inside a file.
- Any file that adds a `CHECK` or `NOT NULL` to an existing column first runs a
  normalising `UPDATE` and a `RAISE NOTICE` with the count changed, and before it is
  pushed the matching `SELECT col, count(*) FROM t GROUP BY 1` is run against production.
- Migrations run on every production boot, so a file that depends on new code ships
  in a *later* commit than that code.

| # | File | One line |
|---|---|---|
| 020 | `020_organisations_kind_plan.sql` | `UPDATE organisations SET plan='trial' WHERE plan IS NULL OR plan NOT IN (…)`; then `plan NOT NULL` + guarded CHECK (`trial,free,team,business,enterprise`); add `kind` (`team`/`personal`, default `team`, guarded CHECK); `signup_source` stays unconstrained, `device` becomes a documented value |
| 021 | `021_remove_011_fixture_accounts.sql` | *(shipped 2026-10-24)* Delete the three fixture users seeded by 011 (`alice|bob|carol@acme.com`, matched on exact address, never by domain) and their violations, user-scoped rules and group memberships; idempotent |
| 022 | `022_memberships.sql` | *(shipped 2026-10-24)* Create `memberships` (`SERIAL` id, integer FKs `ON DELETE CASCADE`, role guarded CHECK `owner/admin/manager/employee`, `UNIQUE (user_id, org_id)`, both indexes); run the backfill SQL in 3.4 (total `CASE`, never aborts) |
| 023 | `023_users_identity.sql` | *(shipped 2026-10-24)* Add `users.auth_kind`; drop `NOT NULL` on `users.password`; guarded `auth_kind`/`password` CHECK; `ALTER COLUMN role SET DEFAULT 'employee'`; `DROP CONSTRAINT IF EXISTS users_org_id_fkey` then guarded re-add with `ON DELETE RESTRICT` |
| 024 | `024_devices.sql` | *(shipped 2026-10-24)* Create `devices` as specified in 3.2 (no `org_id`), with its index |
| 025 | `025_audit_logs.sql` | *(shipped 2026-10-24)* Create `audit_logs` with `SERIAL` id, `org_id INTEGER NOT NULL ON DELETE CASCADE` (tenant-less events go to the application log, not this table), `user_id INTEGER ON DELETE SET NULL`, `resource_id TEXT` (mixed integer/uuid resources), `details JSONB`, `ip_address INET`, `user_agent`, both indexes |
| 026 | `026_contexts.sql` | *(shipped 2026-10-24)* Create `contexts` with `UUID id DEFAULT gen_random_uuid()` (built in on PG 13+; Railway provisions 15/16; ids are handed to the extension and should not be enumerable), `org_id INTEGER NOT NULL ON DELETE CASCADE`, `user_id INTEGER NULL ON DELETE SET NULL` (the row survives its author; the cleanup job in 3.2 deletes users), `source_platform` CHECK, `raw_content JSONB NOT NULL`, `processed_content JSONB`, both indexes |
| 027 | `027_transfers.sql` | *(shipped 2026-10-24)* Create `transfers` with `UUID id DEFAULT gen_random_uuid()`, `org_id INTEGER NOT NULL ON DELETE CASCADE`, `user_id INTEGER NULL ON DELETE SET NULL`, `context_id UUID NOT NULL ON DELETE CASCADE`, `status` CHECK default `pending`, `error_message`, both indexes |
| 030 | `030_org_enrolment_keys.sql` | *(shipped 2026-10-31)* Managed-enrolment keys, SHA-256 hash only; see §3.5 |
| 028 | `028_users_drop_role.sql` | **Ships only after the cutover commit below.** Starts with a data guard: `DO $$ … IF EXISTS (SELECT 1 FROM users u LEFT JOIN memberships m ON m.user_id = u.id AND m.org_id = u.org_id WHERE m.user_id IS NULL) THEN RAISE EXCEPTION … END IF …$$` (the same SELECT is run against production and must return zero rows before pushing, because a `RAISE` here crash-loops); then `ALTER TABLE users DROP COLUMN IF EXISTS role`. Before the guard it re-runs the 022 backfill (`INSERT … ON CONFLICT DO NOTHING`) so users created by the old container during the Railway overlap window get their membership instead of tripping the guard. **Written and parked** at `docs/pending-migrations/028_users_drop_role.sql`, outside the directory the runner executes. It also stays *armed* only when the session sets `hellm.ship_028 = 'on'`, so moving it early fails loudly instead of dropping the column while every writer still mirrors it. To ship it, move it to `backend/src/migrations/`; the runner applies it although 029 and 030 ran first, because it tracks files by name. Ships as its own PR after a week of memberships in production, together with the code that stops writing `users.role` and removes the arming check. Post-deploy check for 022: `SELECT count(*) FROM users u LEFT JOIN memberships m ON m.user_id = u.id AND m.org_id = u.org_id WHERE m.user_id IS NULL` must be 0 |

**Done in the pre-port hardening commit** (2026-10-24, with migration 020):
`db.withTransaction(fn)`; `seedOrg(orgId, { orgName, client })` takes the transaction
client; `/api/setup` and `scripts/create-admin.js` create org + admin + seed in one
transaction (setup serialised with an advisory lock; the script refuses to promote a
non-admin without `ADMIN_PROMOTE=1`); `/api/health` pings the DB (rate limited);
`PATCH /api/auth/me` returns 400, not 401, for a wrong current password; extension
2.2.0 signs out on any 401/403 from the backend. Migration 019 was also made safe on an
empty database (it deletes the fixture rows instead of adopting them).

**Shipped across the per-migration commits 022–027** (2026-10-24). Each commit left
main deployable: the chain migrates a database that already ran 001–021, and the
old middleware's tokens keep working. Where the implementation deviates from the
text above, the implementation is the reference:

- `users.role` is still written (mirrored) by every writer until 028; `requireAuth`
  falls back to it when no membership row exists. Device identities get mirror
  value `employee`, never `admin`, so the fallback can never admit them.
- Boot checks (placeholder `JWT_SECRET` refused, short one warned, `SELECT 1`
  probe) and the startup probe shipped with 022, not in a separate cutover.
- Claim proof: the presented token is checked for **signature only**
  (`verifyTokenSignatureOnly`), so an expired device token still proves possession;
  it never authorises anything by itself. A claim is audited only when the holder
  actually changes.
- Device tokens carry `did`; `requireAuth` refuses a `did` token once the device is
  re-pointed (code `login_required`), gone, or revoked (`device_revoked`), so
  revocation is immediate. There is no admin route to set `revoked_at` yet; it is a
  database operation until the console gains a devices page.
- `/api/devices/register` limiter is 30 per IP per hour. The audit writer joins the
  caller's transaction when given a client and is best-effort otherwise.
- `GET /api/contexts` (org-wide transcripts) is admin-gated, the stricter of the two
  options offered in §4; `GET /api/contexts/:id` returns a member's **own** rows and,
  for admins, any row in the org (404 otherwise). `/api/contexts` is mounted as
  `requireAuth, express.json({limit: '2mb'})`, so anonymous callers never reach the
  large parser, and a transcript is bounded (≤ 1000 turns, ≤ 1 MB of content, ≤ 16 KB
  metadata) with a per-identity limiter on captures and transfers. The list cursor
  is each row's `cursor` (microsecond UTC), not `created_at`. Body-parser errors are
  `413`/`400` instead of `500`.
- The JWT `role` claim carries the `users.role` mirror value (`owner` → `admin`,
  device identities → `employee`) so a rolled-back deploy, whose middleware trusts the
  claim, neither breaks owners nor admits device identities. Current middleware reads
  the role from the database.
- The organisation owner cannot be demoted or deactivated through the users routes
  (`409 owner_protected`); no route grants `owner`, so an ownership-transfer action is
  a follow-up.
- Boot checks live in `services/boot.js` and are unit-tested; `server.js` only
  reacts to their results.
- The dashboard shows `owner` as a badge and filter only; it is not assignable.
- `membership_revoked` is returned when the token names an org the user neither
  has a membership in nor has as active org; a token for the active org with no
  membership row falls back to `users.role` (pre-backfill compatibility).
- Not done here: the extension work in **Extension release** below, and the
  `code`-based sign-out in the extension (2.2.0 signs out on any 401/403).

**Extension release** (precedes the backend returning `403` identity codes): device id,
`ensureRegistered`, the 401/403 rules in 3.2 (2.2.0 already signs out on any 401/403;
the identity-code distinction comes with the backend `code` field), `device_id` +
current token sent on login, fresh `device_id` on sign-out.

---

## Appendix: discrepancies found while reading

Facts only, recorded here because the plan above has to account for them.

1. *(resolved 2026-10-24)* `POST /api/setup` and `scripts/create-admin.js` inserted
   into `users` without `org_id` and failed after 019; the script also used
   `ON CONFLICT (admin_email)` with no such constraint. Both now create the
   organisation and admin in one transaction.
2. `users.org_id` is `NOT NULL` with `ON DELETE SET NULL` (migration 017 then 019).
3. *(resolved by 023)* `users.role` had DB default `'admin'` and no CHECK; the default
   is now `'employee'` and the column goes away in 028.
4. *(resolved 2026-10-24)* `/api/health` pings the DB and returns 503 when it fails;
   `/health` stays static for the liveness probe; boot refuses a missing/placeholder
   `JWT_SECRET` and probes the database before listening (`services/boot.js`).
5. Bearer's register does three inserts plus the audit write without a transaction;
   a crash after the user insert leaves a user with no org, which the route then
   reports as `500 device_user_has_no_membership`. The port must use one transaction.
6. `generateTempPassword()` in `backend/src/routes/users.js` uses `Math.random`
   (ground rule 8). Unrelated to the port, noted in passing.
7. Bearer's `transfers.status` defaults to `pending` in the DB and `success` in the API.
8. Bearer's `contexts.user_id` and `transfers.user_id` are nullable in DDL but every
   writer sets them; the merged DDL keeps them nullable with `ON DELETE SET NULL`.
9. *(resolved by 022)* login refuses `users.status <> 'active'` and `requireAuth`
   denies inactive users on every request.
10. `PATCH /api/users/:id` changes `role` without touching `can_access_console`, so the
    two can disagree on existing rows.
11. *(resolved in extension 2.2.0, pending store rollout)* Extensions before 2.2.0
    clear their token only on `401` and keep it on `403`. The backend must not rely on
    `403` denials until 2.2.0 is the installed majority.
12. `backend/.env.example` advertises `EXTENSION_API_KEY`, which nothing reads.
13. *(resolved by migration 021, 2026-10-24)* Migration 011 seeded three employees
    (`alice|bob|carol@acme.com`) with the public bcrypt hash of `changeme`, and 001/006
    seeded fake rules, 150 fake violations and an 'Acme Corp' settings row. On a fresh
    database 019 deletes them; 021 removes the three accounts (and rows referencing
    them) from databases that ran 011 earlier. The 001 fake violations and 006
    settings row in the legacy org are not touched by 021.
