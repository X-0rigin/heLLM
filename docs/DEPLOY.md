# Deploying heLLM

For anyone who pushes to `main` or operates the Railway services.

## How a deploy works

Pushing to `main` deploys the backend and dashboard to Railway. The backend boots with
`npm run migrate && npm start`, so migrations run in production on every boot. The
extension is uploaded to the Chrome Web Store by hand and is not part of this.

## The deploy gate

`.github/workflows/deploy-gate.yml` runs on every push to `main`.

| Job | What it checks |
|---|---|
| Empty database, tests and builds | Full migration chain on empty Postgres 16, backend tests, extension tests and production build, dashboard build |
| Upgrade from the previous commit | Migrates to the commit that was on `main` before the push, then upgrades to this one. A second boot must apply nothing, and each new migration must survive being executed twice |

To run the upgrade check locally, against a throwaway database:

```bash
createdb hellm_upgrade_test
DATABASE_URL=postgresql://localhost:5432/hellm_upgrade_test PGSSLMODE=disable NODE_ENV=test \
  .github/scripts/migration-upgrade-check.sh
```

The gate uses databases with no customer data, so it cannot catch a migration that fails
only on production rows. A new CHECK or NOT NULL still needs the pre-push `SELECT` that
`docs/SCHEMA-MAPPING.md` §5 requires.

## Enable "Wait for CI" on Railway

**The workflow does not block anything until this is on.** Without it, Railway deploys
as soon as the push lands, whatever the workflow does. Do this for both the backend and
dashboard services:

1. Open the project in Railway and select the service.
2. Open **Settings** and find the **Source** section, where the `main` branch is connected.
3. Turn on **Wait for CI**. If Railway asks you to accept updated GitHub permissions,
   accept them in GitHub first; the setting depends on them.
4. Repeat for the other service.

Check it on the next push. The deployment should sit in a waiting state until the
workflow finishes. If a workflow fails, Railway should skip that deployment and leave the
current one running. Railway's labels can change, so check its docs if these differ.

## Parked migrations

The runner executes every `.sql` file in `backend/src/migrations`, whether or not git
tracks it. A migration that must not run yet goes in `docs/pending-migrations/`.

Migration 028 carries an arming guard and was committed to the migrations directory by
accident in `683c5fe`, which made boots fail at migrate until `cc2cebb` removed it.
`backend/test/migrations-dir.test.js` now fails if a file there contains an arming guard
or is also in `docs/pending-migrations/`. To ship a parked migration, remove its guard in
the PR that moves it.
