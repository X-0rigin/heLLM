<div align="center">

<img src="assets/styx.png" alt="STYX by heLLM" width="120"/>

### Enterprise Prompt Security for the Age of AI

**by heLLM**

Intercept. Redact. Enforce.

---

![Chrome Extension](https://img.shields.io/badge/Chrome-Extension-4285F4?logo=googlechrome&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-18+-339933?logo=nodedotjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16+-4169E1?logo=postgresql&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![License](https://img.shields.io/badge/License-MIT-lightgrey)

</div>

---

## Overview

**STYX** is an enterprise-grade browser extension and management platform that enforces data-loss prevention (DLP) policies across all major AI assistants — in real time, before any sensitive content leaves the organisation.

It sits between the employee and the LLM, scanning every outbound prompt for keywords, PII patterns, code snippets, and custom regex rules. Violations are blocked, warned, silently logged, or automatically redacted — with every event captured in a centralised audit dashboard.

---

## Platform Coverage

| Platform | Domain | Hard Block | Warn | Redact | Upload Block | Status |
|---|---|:---:|:---:|:---:|:---:|:---:|
| Claude | claude.ai | ✅ | ✅ | ✅ | ✅ | **Tested** |
| ChatGPT | chatgpt.com | ✅ | ✅ | ✅ | ✅ | **Tested** |
| Gemini | gemini.google.com | ✅ | ✅ | ✅ | ✅ | **Tested** |
| Microsoft Copilot | copilot.microsoft.com | ⚠️ | ⚠️ | ⚠️ | ⚠️ | 🚧 Work in Progress |
| DeepSeek | chat.deepseek.com | ⚠️ | ⚠️ | ⚠️ | ⚠️ | 🚧 Work in Progress |
| Perplexity | perplexity.ai | ⚠️ | ⚠️ | ⚠️ | ⚠️ | 🚧 Work in Progress |

> ✅ Tested and verified &nbsp;·&nbsp; ⚠️ Implemented but not yet fully tested &nbsp;·&nbsp; 🚧 Work in Progress

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        EMPLOYEE BROWSER                      │
│                                                             │
│   ┌────────────────────────────────────────────────────┐   │
│   │              STYX Chrome Extension                  │   │
│   │                                                    │   │
│   │  ┌──────────┐   ┌──────────┐   ┌──────────────┐  │   │
│   │  │ content  │   │ policy   │   │   popup UI   │  │   │
│   │  │   .js    │◄──│  cache   │   │  (settings)  │  │   │
│   │  │          │   │          │   └──────────────┘  │   │
│   │  │ scan ──► │   └────┬─────┘                      │   │
│   │  │ block    │        │ fetch every 60s             │   │
│   │  │ warn     │        │                             │   │
│   │  │ redact   │        │                             │   │
│   └──┴──────────┴────────┼─────────────────────────────┘   │
│                          │ violations logged                 │
└──────────────────────────┼──────────────────────────────────┘
                           │
                    ┌──────▼──────────────────────┐
                    │      STYX Backend            │
                    │   Node.js + Express          │
                    │   JWT Auth · REST API        │
                    │                              │
                    │  ┌───────────────────────┐  │
                    │  │     PostgreSQL 16+     │  │
                    │  │  rules · llms          │  │
                    │  │  violations · settings │  │
                    │  └───────────────────────┘  │
                    └──────────────┬───────────────┘
                                   │
                    ┌──────────────▼───────────────┐
                    │      STYX Dashboard           │
                    │   React + Tailwind CSS        │
                    │                               │
                    │  Dashboard · Rules · LLMs     │
                    │  Violations · Settings        │
                    └───────────────────────────────┘
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| Browser Extension | Chrome Manifest V3, Vanilla JS, MutationObserver |
| Backend | Node.js 18+, Express 4, JWT, `pg` |
| Database | PostgreSQL 16+ |
| Dashboard | React 18, Vite, Tailwind CSS, Recharts |

---

## Project Structure

```
heLLM/
├── extension/
│   ├── src/
│   │   ├── manifest.json      # MV3 manifest — host permissions, alarms
│   │   ├── content.js         # Core DLP engine injected into LLM pages
│   │   ├── background.js      # Service worker — violation relay, policy sync
│   │   ├── popup.html/js/css  # Extension popup UI (login + status)
│   ├── build.mjs              # esbuild config (dev/production URL substitution)
│   ├── icons/                 # Extension icons (16/48/128)
│   └── dist/                  # Built extension (load this in Chrome)
│
├── backend/
│   ├── src/
│   │   ├── app.js             # Express entry point
│   │   ├── db.js              # pg Pool singleton
│   │   ├── middleware/
│   │   │   └── auth.js        # JWT requireAuth middleware
│   │   ├── routes/
│   │   │   ├── auth.js        # POST /api/auth/login
│   │   │   ├── policy.js      # GET  /api/policy  (no auth — for extension)
│   │   │   ├── rules.js       # CRUD /api/rules
│   │   │   ├── llms.js        # CRUD /api/llms
│   │   │   ├── violations.js  # POST/GET /api/violations
│   │   │   └── dashboard.js   # GET  /api/dashboard
│   │   └── migrations/        # Numbered SQL migration files + run.js
│   └── package.json
│
└── dashboard/
    ├── src/
    │   ├── pages/
    │   │   ├── Dashboard.jsx  # Stats, charts, recent violations
    │   │   ├── Rules.jsx      # Rule management with PII presets
    │   │   ├── LLMs.jsx       # Per-LLM status controls
    │   │   ├── Violations.jsx # Filterable audit log + CSV export
    │   │   └── Settings.jsx   # Org config + API key
    │   └── components/
    └── package.json
```

---

## Getting Started

### Prerequisites

- Node.js 18+
- PostgreSQL 16+

```bash
# macOS
brew install postgresql@16 && brew services start postgresql@16
```

---

### 1 — Backend

```bash
createdb hellm

cd backend
npm install
cp .env.example .env
```

Edit `backend/.env`:

```env
DB_HOST=localhost
DB_PORT=5432
DB_NAME=hellm
DB_USER=<your-macos-username>
DB_PASSWORD=

JWT_SECRET=<long-random-string>
JWT_EXPIRES_IN=7d
PORT=3000
```

```bash
# Run all migrations (schema + seed data)
npm run migrate

# Start server
npm run dev        # with auto-reload
npm start          # production
```

Server: **http://localhost:3000**

Default admin: `admin@hellm.local` / `admin123` — **change immediately.**

---

### 2 — Dashboard

```bash
cd dashboard
npm install
npm run dev
```

Dashboard: **http://localhost:5173**

---

### 3 — Chrome Extension

```bash
cd extension
npm install
npm run dev          # build for localhost
npm run build        # build for production (api.hellm.io)
```

1. Open Chrome → `chrome://extensions`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked** → select the `extension/dist/` folder
4. Click the STYX icon → sign in with your dashboard credentials
5. Navigate to any supported LLM

The extension fetches policy automatically every 60 seconds.

---

## Enforcement Actions

| Action | User Experience | Violation Logged |
|---|---|:---:|
| `hard_block` | Red banner — prompt prevented from sending | ✅ |
| `warn` | Amber modal — user must confirm before proceeding | ✅ |
| `silent_log` | No UI feedback — event captured invisibly | ✅ |
| `redact` | Sensitive content replaced with `[REDACTED]` — sanitised prompt sent | ✅ |

---

## Rule Types

| Type | Description | Example |
|---|---|---|
| `keyword` | Exact substring match (case-insensitive) | `salary`, `confidential` |
| `pii` | Built-in PII regex pattern | SSN, credit card, phone, email |
| `regex` | Custom regular expression | `\bProject\s?X\b` |
| `code` | Source code and credential patterns | API keys, tokens |
| `file` | File path and name patterns | `/etc/passwd`, `*.pem` |

---

## API Reference

| Method | Endpoint | Auth | Description |
|---|---|:---:|---|
| `POST` | `/api/auth/login` | — | Obtain JWT |
| `GET` | `/api/policy` | — | Active rules + LLM list (extension use) |
| `GET` | `/api/rules` | ✓ | List all rules |
| `POST` | `/api/rules` | ✓ | Create rule |
| `POST` | `/api/rules/batch` | ✓ | Bulk create rules |
| `PATCH` | `/api/rules/:id` | ✓ | Update rule |
| `DELETE` | `/api/rules/:id` | ✓ | Delete rule |
| `DELETE` | `/api/rules/bulk` | ✓ | Bulk delete rules |
| `GET` | `/api/llms` | — | List LLMs with status |
| `POST` | `/api/llms` | ✓ | Add LLM |
| `PATCH` | `/api/llms/:id` | ✓ | Update LLM status |
| `GET` | `/api/violations` | ✓ | Query violations (filters: action, from, to) |
| `POST` | `/api/violations` | — | Log a violation |
| `GET` | `/api/dashboard` | ✓ | Aggregated stats + chart data |

---

## Quick cURL Reference

```bash
# Authenticate
TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@hellm.local","password":"admin123"}' | \
  python3 -c "import sys,json; print(json.load(sys.stdin)['token'])")

# List rules
curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/rules

# Create a rule
curl -X POST http://localhost:3000/api/rules \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"keyword":"salary","action":"hard_block","rule_type":"keyword","note":"No comp data to LLMs"}'

# Query violations
curl -H "Authorization: Bearer $TOKEN" \
  "http://localhost:3000/api/violations?action=hard_block&limit=20"

# Block an LLM
curl -X PATCH http://localhost:3000/api/llms/5 \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"status":"blocked"}'
```

---

## Roadmap

| Version | Target | Features |
|---|---|---|
| v0.9 | Current | Core DLP engine, Claude + ChatGPT + Gemini tested, redact action, label system |
| v1.0 | Q2 2026 | Full test coverage for Copilot, DeepSeek, Perplexity · Firefox support |
| v1.1 | Q3 2026 | SSO/SAML, per-user policy profiles, LLM response scanning |
| v2.0 | Q4 2026 | Cloud-managed policy, team dashboards, SIEM integrations |

---

<div align="center">

Built with purpose by **heLLM**

*Because what goes into an AI matters as much as what comes out.*

</div>
