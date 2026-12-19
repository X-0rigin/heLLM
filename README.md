<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/hellm-lockup-dark.svg">
  <img src="assets/brand/hellm-lockup-light.svg" alt="heLLM" width="245">
</picture>


**The AI governance layer for organisations.**

[Website](https://hellm.io) · [Self-hosting](docs/SELF-HOSTING.md) · [Overview](docs/overview.md) · [Contributing](CONTRIBUTING.md)

![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-1B7A4C)
![Chrome extension](https://img.shields.io/badge/Chrome-MV3_extension-4285F4?logo=googlechrome&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)

</div>

## What heLLM is

heLLM is the AI governance layer for organisations that adopt AI tools but need control over what data goes in, where context flows, and where it is stored. A browser extension applies your policy on ChatGPT, Claude, Gemini and other assistants before anything is sent, and a console lets your security team set that policy and review what happened.

## The three pillars

- **Guard:** data loss prevention for AI tools. Blocks, redacts, warns or logs sensitive data before it reaches ChatGPT, Claude, Gemini and other assistants.
- **Carry:** cross-assistant context. Moves a conversation from one assistant to another, checked against the same rules. Carry is part of the heLLM Guard extension.
- **Keep:** organisation-owned storage. Self-host heLLM and your conversations and violation logs stay in your own infrastructure, not a vendor cloud.

## Why open

Security teams audit software before they deploy it to every browser in the company. heLLM is open source so you can read every line, self-host it, and keep your data in your own infrastructure. That matters for data sovereignty, including under India's DPDP Act.

## Open and commercial

| Open: this repository, free to self-host | Commercial: heLLM Cloud and Enterprise |
|---|---|
| heLLM Guard browser extension, including Carry | Managed hosting, updates and backups at app.hellm.io |
| Detection engine: rule logic and PII, keyword and regex patterns | Enterprise control plane (planned): SSO/SAML, SCIM |
| Self-hostable API and admin console, including roles, audit log and enrolment keys | Compliance module (planned): reports, immutable audit, SIEM export |
| Self-hosting docs | Support, onboarding and SLAs |

The code is free to self-host. The paid product is the hosted service and the enterprise layer. The full boundary is in [docs/open-core.md](docs/open-core.md).

## License

Open source under the [GNU AGPL-3.0](LICENSE). Self-hosting for your own organisation is free. If you offer a modified version to others as a hosted service, you must publish your changes under the same licence. A commercial licence is available for organisations that cannot use AGPL terms; contact [hello@hellm.io](mailto:hello@hellm.io). The heLLM name and logo are trademarks and are not covered by the licence.

## Quick start

- **Run it for your organisation:** [docs/SELF-HOSTING.md](docs/SELF-HOSTING.md)
- **Develop and test locally:** [docs/development.md](docs/development.md)
- **How it works:** [docs/overview.md](docs/overview.md)

## Security

Please report vulnerabilities privately. See [SECURITY.md](SECURITY.md).

## Contributing

Contributions are welcome. Contributors sign a Contributor License Agreement; see [CONTRIBUTING.md](CONTRIBUTING.md) and [CLA.md](CLA.md). Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

---

<div align="center">
<sub>heLLM · <a href="https://hellm.io">hellm.io</a> · <a href="mailto:support@hellm.io">support@hellm.io</a></sub>
</div>
