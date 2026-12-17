<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/hellm-lockup-dark.svg">
  <img src="assets/brand/hellm-lockup-light.svg" alt="heLLM" width="245">
</picture>


**AI TRiSM for the enterprise.**

[Website](https://hellm.io) · [Console](https://app.hellm.io) · [Self-hosting](docs/SELF-HOSTING.md) · [Contributing](CONTRIBUTING.md)

![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-1B7A4C)
![Chrome extension](https://img.shields.io/badge/Chrome-MV3_extension-4285F4?logo=googlechrome&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)

</div>

heLLM enforces data loss prevention across every major AI assistant, in real time, before a single character of sensitive content leaves your organisation.

It sits between the employee and the LLM, scanning every outbound prompt for keywords, PII patterns, code snippets, and custom regular expressions. Violations are blocked, warned, silently logged, or automatically redacted, with every event captured in a centralised audit dashboard.

---

## Contents

- [Why heLLM](#why-hellm)
- [How it works](#how-it-works)
- [Capabilities](#capabilities)
- [Supported AI tools](#supported-ai-tools)
- [Admin console](#admin-console)
- [Security model](#security-model)
- [Architecture](#architecture)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Testing and CI](#testing-and-ci)
- [Deployment](#deployment)
- [Repository layout](#repository-layout)
- [Open source and heLLM Cloud](#open-source-and-hellm-cloud)
- [License](#license)

---

## Why heLLM

Employees paste customer records, credentials, source code and contracts into AI assistants every day. Network DLP cannot see inside an encrypted chat session, and banning AI tools outright pushes usage into personal accounts.

heLLM enforces policy where the prompt is written: in the browser, on the AI tool's own page, before the message is sent. Security teams keep visibility and control; employees keep using the tools that make them productive.

## How it works

1. **An administrator defines policy** in the heLLM console: what to look for, what to do when it is found, and who the rule applies to.
2. **The heLLM Guard extension** in each employee's browser fetches that policy and refreshes it every minute.
3. **Every outbound prompt is checked** on the page itself as the employee presses send, including pasted text and file uploads.
4. **The configured action is applied** immediately: the message is stopped, the employee is warned, the matched text is masked, or the event is recorded silently.
5. **Every match is reported** to the console, where it can be reviewed, resolved, exported and, if configured, emailed to the security team.

## Capabilities

### Enforcement actions

| Action | Effect |
|---|---|
| **Block** | The message is stopped before it is sent. |
| **Warn** | The employee sees what matched and decides whether to continue. |
| **Redact** | The matched text is masked before the message leaves the browser. |
| **Silent log** | The message is sent unchanged and the match is recorded. |

### Rule types

| Type | Detects |
|---|---|
| **Keyword** | Words or phrases, matched as whole words or anywhere inside text. |
| **PII** | Built-in identifiers (US SSN, payment card, email, phone, passport, bank account, Aadhaar) or custom patterns. |
| **File upload** | Files attached, dropped or pasted into an AI tool, including its file picker. |
| **Code** | Source code fragments such as `DROP TABLE` or `eval(`. |
| **Regex** | Any custom regular expression, tested in the console before it is saved. |

Rules apply to everyone, to a group or to an individual, and the most specific rule wins. Rules can be paused without being deleted, and every change reaches connected browsers within a minute.

### Platform access control

Each AI tool can be **allowed**, put on **warn** (a notice on every visit), or **blocked** outright, with an optional redirect to an approved internal tool.

### Carry

Employees can carry a conversation from one AI tool into another. Every transfer is checked against the same rules before it leaves the browser: a Block match stops it, Redact rules mask the copy, and every transfer is recorded. Administrators decide who may carry: everyone, selected groups, or selected users.

### Managed rollout

On managed Chrome profiles, the extension can be force-installed and signed in with an **enrolment key** delivered through Google Admin or Microsoft Intune, so employees never handle a password. Enrolled sessions can never open the admin console.

## Supported AI tools

| AI tool | Domain | Status |
|---|---|---|
| Claude | claude.ai | Verified |
| ChatGPT | chatgpt.com | Verified |
| Gemini | gemini.google.com | Verified |
| Microsoft Copilot | copilot.microsoft.com | Supported, verification in progress |
| DeepSeek | chat.deepseek.com | Supported, verification in progress |
| Perplexity | perplexity.ai | Supported, verification in progress |

Administrators can add further platforms to the console for access tracking. Enforcement runs on the domains listed above.

## Admin console

The console at [app.hellm.io](https://app.hellm.io) is where security teams run heLLM.

| Area | What it does |
|---|---|
| **Overview** | Violations today, this week and this month; trend by action; security posture; recent events; top AI tools, matched terms and users. |
| **Violations** | Filter by status, action, AI tool and user; open any event in a side panel showing what the user typed, what reached the AI tool, the rule that fired and a full timeline; resolve, dismiss, annotate and export. |
| **Rules** | Create, pause, scope and bulk-edit rules; reset to the starter set. |
| **LLM control** | Allow, warn or block each AI tool and see its recent activity. |
| **Carry access** | Turn Carry on or off and preview exactly who can use it before saving. |
| **Users and groups** | Invite members individually or by CSV, assign roles and groups, and see who is protected by a signed-in extension. |
| **Settings** | Organisation details, email alerts per action, enrolment keys, and data reset with typed confirmation. |

## Security model

The data heLLM handles often contains the very secrets it exists to protect, so security is a design constraint, not a feature.

- **Tenant isolation.** Every tenant table carries an organisation id; every read and write is scoped to the caller's organisation, which is always taken from the signed token, never from the request.
- **Explicit authorisation.** Every administrative route declares a role gate. Signing in proves who you are; it never grants what you may do.
- **Fail closed.** If the policy service cannot identify the caller, it returns an error rather than an empty policy, and the extension keeps its last known good policy.
- **No secrets in transit to inboxes.** Alert emails describe the event and link to the console; they never contain the captured text.
- **Hardened credentials.** Passwords are hashed with bcrypt; temporary passwords and keys come from a cryptographically secure generator; enrolment keys and sign-in handoff codes are stored only as hashes.
- **Output encoding.** Policy and user-supplied strings are encoded before they reach the page or an email.
- **Audited, confirmed destructive actions.** Clearing violation data or resetting rules requires typing the organisation name and is written to the audit log.

## Architecture

```
 Employee browser                         heLLM cloud
┌────────────────────────────┐          ┌──────────────────────────────┐
│ heLLM Guard (Chrome MV3)    │  policy  │ API (Node.js, Express)       │
│                             │◄─────────│  /api/policy  every 60 s     │
│  content script ── scans ──►│          │  /api/violations             │
│  each prompt on the page    │ events   │  /api/transfers, /contexts   │
│  background ── reports ────►│─────────►│                              │
│  popup ── sign-in, Carry    │          │  email alerts (Resend)       │
└────────────────────────────┘          └──────────────┬───────────────┘
                                                       │
 Security team                                          ▼
┌────────────────────────────┐   REST    ┌──────────────────────────────┐
│ Admin console (React, Vite) │◄────────►│ PostgreSQL                   │
│ app.hellm.io                │          │  tenants, rules, violations, │
└────────────────────────────┘          │  audit log                   │
                                         └──────────────────────────────┘
```

| Component | Stack |
|---|---|
| `backend/` | Node.js 22, Express, PostgreSQL via `pg` with plain SQL migrations, JWT authentication |
| `dashboard/` | React 18, Vite, a token-based design system in `src/styles/console.css` |
| `extension/` | Chrome Manifest V3, vanilla JavaScript bundled with esbuild |

## Getting started

### Prerequisites

- Node.js 22 or later
- PostgreSQL 16
- Google Chrome

### 1. API

```bash
cd backend
cp .env.example .env          # then set JWT_SECRET and the database settings
npm install
npm run migrate               # applies every pending migration
ADMIN_EMAIL=you@company.com ADMIN_PASSWORD='a-strong-password' npm run create-admin
npm run dev                   # http://localhost:3000
```

### 2. Admin console

```bash
cd dashboard
npm install
npm run dev                   # http://localhost:5173, proxies /api to :3000
```

Sign in with the administrator you created.

### 3. Browser extension

```bash
cd extension
npm install
npm run dev                   # builds dist-dev/ against http://localhost:3000
```

Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, and select `extension/dist-dev`. `npm run build` writes the store build to `extension/dist` instead, so the two never mix. To test managed enrolment locally, follow [docs/LOCAL-MANAGED-TESTING.md](docs/LOCAL-MANAGED-TESTING.md).

## Configuration

The API reads its configuration from environment variables. It refuses to start without a real `JWT_SECRET` and a reachable database.

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes, or the `DB_*` settings | PostgreSQL connection string. |
| `JWT_SECRET` | Yes | Signs session tokens. At least 32 random characters. |
| `JWT_EXPIRES_IN` | No | Console session lifetime. Default `7d`. |
| `RESEND_API_KEY` | For email | Sends invitations, password resets and violation alerts. |
| `RESEND_FROM_EMAIL` | No | Sender address for email. |
| `CONSOLE_URL` | No | Console address used in email links. Default `https://app.hellm.io`. |
| `FRONTEND_URL` | No | An extra origin allowed to call the API. |
| `SETUP_SECRET` | First run only | Unlocks the one-time setup endpoint that creates the first administrator. |
| `PORT` | No | Default `3000`. |

See [`backend/.env.example`](backend/.env.example) for the full list.

## Testing and CI

```bash
# API: integration tests against a real PostgreSQL database
cd backend
DATABASE_URL=postgresql://localhost:5432/hellm_test PGSSLMODE=disable npm run migrate
DATABASE_URL=postgresql://localhost:5432/hellm_test PGSSLMODE=disable NODE_ENV=test npm test

# Extension: unit tests
cd extension && npm test
```

Every push to `main` runs the deploy gate in [`.github/workflows/deploy-gate.yml`](.github/workflows/deploy-gate.yml): migrations on an empty database, the full API and extension test suites, production builds of the console and extension, and an upgrade from the previous commit's schema.

## Deployment

The API and console deploy automatically from `main`; the API applies pending migrations on every start. The extension is released manually through the Chrome Web Store. Read [docs/DEPLOY.md](docs/DEPLOY.md) before pushing.

## Repository layout

```
backend/      REST API, migrations, services and integration tests
dashboard/    Admin console
extension/    heLLM Guard browser extension
docs/         Deployment, local testing and design notes
assets/       Brand assets; logo specification in assets/brand/LOGO.md
```

## Open source and heLLM Cloud

heLLM is open source. You can run the whole platform yourself for free: see [docs/SELF-HOSTING.md](docs/SELF-HOSTING.md).

**heLLM Cloud** is the same software, hosted and managed by us, with managed rollout, updates, backups and support. For heLLM Cloud and Enterprise, [talk to sales](https://hellm.io/contact).

## License

heLLM is licensed under the [GNU Affero General Public License v3.0](LICENSE). You may use, modify and self-host it freely. If you offer a modified version to others over a network, you must make your changes available under the same licence.

The heLLM name and logo are trademarks and are not covered by the licence. Contributions are welcome under the terms in [CONTRIBUTING.md](CONTRIBUTING.md); security reports go to [SECURITY.md](SECURITY.md).

---

<div align="center">
<sub>heLLM · <a href="https://hellm.io">hellm.io</a> · <a href="mailto:support@hellm.io">support@hellm.io</a></sub>
</div>
