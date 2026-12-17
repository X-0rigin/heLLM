# Security policy

heLLM handles data that often contains the secrets it exists to protect, so we take reports seriously.

## Reporting a vulnerability

Email **support@hellm.io** with the subject line `Security`. Please include:

- what you found and where (component, file or endpoint),
- steps to reproduce,
- the impact you believe it has.

Please do **not** open a public GitHub issue for a security problem, and give us a reasonable time to fix it before you disclose it. We will acknowledge your report, keep you updated, and credit you if you wish.

## Scope

- The API (`backend/`), the admin console (`dashboard/`) and the heLLM Guard extension (`extension/`) in this repository.
- The hosted service at `api.hellm.io` and `app.hellm.io`. Test only against your own account and organisation, never other customers' data, and do not run denial-of-service or volume tests.

## Supported versions

Security fixes land on `main`. Self-hosted deployments should track the latest commit or release.
