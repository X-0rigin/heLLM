# Security policy

heLLM handles data that often contains the secrets it exists to protect, so we take reports seriously.

## Reporting a vulnerability

Email **support@hellm.io** with the subject line `Security`. Please include:

- what you found and where (component, file or endpoint),
- steps to reproduce,
- the impact you believe it has.

Please report privately. Do **not** open a public GitHub issue for a security problem, and give us a reasonable time to fix it before you disclose it.

## What to expect

- We aim to send a first response within **72 hours**.
- We will keep you updated while we investigate and fix the issue.
- We will credit you in the fix if you wish.

## Scope

- The API (`backend/`), the admin console (`dashboard/`) and the heLLM Guard extension (`extension/`) in this repository.
- The hosted service at `api.hellm.io` and `app.hellm.io`. Test only against your own account and organisation, never other customers' data, and do not run denial-of-service or volume tests.

## Supported versions

Security fixes land on `main`. Self-hosted deployments should track the latest commit or release.
