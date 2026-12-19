# heLLM: product and architecture overview

A deeper look at what heLLM does and how it is built. For the short version, see the [README](../README.md).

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
