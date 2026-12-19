# Open core: what is open and what is commercial

heLLM is open core. This repository holds everything an organisation needs to run heLLM itself, under the [GNU AGPL-3.0](../LICENSE). heLLM's paid products, heLLM Cloud and heLLM Enterprise, add a hosted service and an enterprise layer on top. This page is the rule contributors and maintainers follow.

## Open: in this repository

- **heLLM Guard browser extension**, including **Carry** (moving a conversation between assistants under the same rules).
- **Detection engine:** rule evaluation and the PII, keyword, code and regular expression patterns.
- **Self-hostable backend core:** the API, database migrations, tenant isolation, roles (admin and member), the audit log of administrative actions, and enrolment keys for managed rollout.
- **Admin console core:** rules, violations, AI tool access, Carry access, users and groups, and settings.
- **Self-hosting documentation.**

## Commercial: never in this repository

Available today:

- **Managed hosting:** heLLM Cloud at app.hellm.io, including updates, backups and monitoring.
- **Support:** onboarding, policy setup help, support channels and SLAs.

Planned:

- **Enterprise control plane:** SSO (SAML, OIDC) and SCIM provisioning.
- **Compliance module:** DPDP, GDPR and HIPAA reports, an immutable audit store, and SIEM export.
- **Billing, licensing and support tooling** for the hosted service.

## Rules for contributors

1. Commercial code is developed in a separate private repository and never committed here, not even in an ignored folder that is later added by mistake.
2. A feature that exists in the open core stays in the open core.
3. If you are unsure which side a change belongs on, open an issue before writing code.
