# Contributing to heLLM

Thanks for helping. heLLM is open source under the [GNU AGPL-3.0](LICENSE).

## Before you start

- For anything bigger than a small fix, open an issue first so we can agree on the approach.
- Security problems go to support@hellm.io, not to issues. See [SECURITY.md](SECURITY.md).

## Development

Set up the API, console and extension as described in the [README](README.md#getting-started). Then:

```bash
# API: integration tests against a real PostgreSQL database
cd backend
DATABASE_URL=postgresql://localhost:5432/hellm_test PGSSLMODE=disable npm run migrate
DATABASE_URL=postgresql://localhost:5432/hellm_test PGSSLMODE=disable NODE_ENV=test npm test

# Extension: unit tests
cd extension && npm test
```

## What we expect in a pull request

- **Tests** for any behaviour change in `backend/src` or `extension/src`.
- **Tenant isolation:** every query on tenant data filters by the caller's `org_id`, taken from the signed token, never from the request body.
- **Authorisation:** every mutating or admin route declares an explicit role gate.
- **No secrets** in code, config or history; `.env` files stay untracked.
- **Output encoding:** user- or policy-controlled text is never written with `innerHTML`.
- Match the surrounding code's style; keep changes focused.

## Sign your commits (DCO)

By contributing you certify the [Developer Certificate of Origin](https://developercertificate.org/): that you wrote the change or have the right to submit it under this project's licence. Add a sign-off line to each commit:

```bash
git commit -s -m "fix(rules): ..."
```

## Trademark

The code is AGPL-3.0; the heLLM name and logo are not. Forks must use their own name and branding.
