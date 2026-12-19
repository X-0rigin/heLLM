# Contributing to heLLM

Thanks for helping. heLLM is open source under the [GNU AGPL-3.0](LICENSE).

## Set up locally

Follow [docs/development.md](docs/development.md) to run the API, console and extension, then run the tests:

```bash
# API: integration tests against a real PostgreSQL database
cd backend
DATABASE_URL=postgresql://localhost:5432/hellm_test PGSSLMODE=disable npm run migrate
DATABASE_URL=postgresql://localhost:5432/hellm_test PGSSLMODE=disable NODE_ENV=test npm test

# Extension: unit tests
cd extension && npm test
```

## Propose a change

1. For anything bigger than a small fix, open an issue first so we can agree on the approach.
2. Fork the repository and create a branch from `main`.
3. Make your change, with tests for any behaviour change in `backend/src` or `extension/src`.
4. Open a pull request that explains what changed and why.
5. Sign the Contributor License Agreement (below). We can only merge signed contributions.

Security problems go to support@hellm.io, not to issues. See [SECURITY.md](SECURITY.md).

## Contributor License Agreement

Contributions require signing the heLLM [Contributor License Agreement](CLA.md). You keep the copyright in your work; the CLA gives heLLM the right to distribute it under both the open source licence and heLLM's commercial licence, which is how the project funds itself. To sign, add this line to your pull request description:

> I have read the heLLM CLA (CLA.md) and I agree to its terms.

## What we expect in a pull request

- **Tests** for any behaviour change in `backend/src` or `extension/src`.
- **Tenant isolation:** every query on tenant data filters by the caller's `org_id`, taken from the signed token, never from the request body.
- **Authorisation:** every mutating or admin route declares an explicit role gate.
- **No secrets** in code, config or history; `.env` files stay untracked.
- **Output encoding:** user- or policy-controlled text is never written with `innerHTML`.
- **Open core only:** commercial features stay out of this repository. See [docs/open-core.md](docs/open-core.md).
- Match the surrounding code's style; keep changes focused.

## Code of Conduct

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Trademark

The code is AGPL-3.0; the heLLM name and logo are not. Forks must use their own name and branding.
