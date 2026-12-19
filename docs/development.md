# Developing heLLM

How to run heLLM locally, configure it, test it and deploy it. To run it for your organisation, see [self-hosting](SELF-HOSTING.md).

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

Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, and select `extension/dist-dev`. `npm run build` writes the store build to `extension/dist` instead, so the two never mix. To test managed enrolment locally, follow [docs/LOCAL-MANAGED-TESTING.md](LOCAL-MANAGED-TESTING.md).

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

See [`backend/.env.example`](../backend/.env.example) for the full list.

## Testing and CI

```bash
# API: integration tests against a real PostgreSQL database
cd backend
DATABASE_URL=postgresql://localhost:5432/hellm_test PGSSLMODE=disable npm run migrate
DATABASE_URL=postgresql://localhost:5432/hellm_test PGSSLMODE=disable NODE_ENV=test npm test

# Extension: unit tests
cd extension && npm test
```

Every push to `main` runs the deploy gate in [`.github/workflows/deploy-gate.yml`](../.github/workflows/deploy-gate.yml): migrations on an empty database, the full API and extension test suites, production builds of the console and extension, and an upgrade from the previous commit's schema.

## Deployment

The API and console deploy automatically from `main`; the API applies pending migrations on every start. The extension is released manually through the Chrome Web Store. Read [docs/DEPLOY.md](DEPLOY.md) before pushing.

## Repository layout

```
backend/      REST API, migrations, services and integration tests
dashboard/    Admin console
extension/    heLLM Guard browser extension
docs/         Deployment, local testing and design notes
assets/       Brand assets; logo specification in assets/brand/LOGO.md
```
