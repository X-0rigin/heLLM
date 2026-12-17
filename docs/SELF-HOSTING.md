# Self-hosting heLLM

heLLM is free to self-host under the [AGPL-3.0](../LICENSE). You run three parts: the API with PostgreSQL, the admin console, and the heLLM Guard extension pointed at your API. If you would rather not run it yourself, heLLM Cloud is the same software managed by us; contact hello@hellm.io.

## 1. API and database

Any host that runs Node.js 22 and PostgreSQL 16 works.

```bash
cd backend
cp .env.example .env        # set DATABASE_URL, JWT_SECRET and the other values
npm ci
npm run migrate             # also runs automatically on start
ADMIN_EMAIL=you@company.com ADMIN_PASSWORD='a-strong-password' npm run create-admin
npm start
```

The API refuses to start without a real `JWT_SECRET` and a reachable database. Set `CONSOLE_URL` and `FRONTEND_URL` to your console's address so links and CORS work, and `RESEND_API_KEY` if you want invitation and alert emails. See [`backend/.env.example`](../backend/.env.example) for every setting. Serve the API over HTTPS.

## 2. Admin console

```bash
cd dashboard
npm ci
VITE_API_URL=https://dlp.example.com npm run build   # your API's origin, without /api
npm start                                            # or serve dashboard/dist from any static host
```

If you leave `VITE_API_URL` unset, the console calls `/api` on its own origin, so route `/api` to your API instead.

## 3. Extension

Use either option:

- **Store extension, managed policy (recommended).** Install heLLM Guard from the Chrome Web Store and set the managed policy `api_base` to your API, for example `https://dlp.example.com/api`, through Google Admin or Intune. Add `enrolment_key` to sign browsers in automatically. The policy schema is in [`extension/src/schema.json`](../extension/src/schema.json).
- **Your own build.**

  ```bash
  cd extension
  HELLM_API_BASE=https://dlp.example.com/api HELLM_CONSOLE_URL=https://console.example.com npm run build
  ```

  Both URLs must be https. Load or publish `extension/dist`.

## Known limits

- Some email templates still link to `app.hellm.io` directly instead of `CONSOLE_URL`.
- There is no automated upgrade tool beyond the migrations that run on start; back up your database before upgrading.
