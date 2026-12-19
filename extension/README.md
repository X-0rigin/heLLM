# heLLM Guard extension

The Chrome (Manifest V3) extension that enforces an organisation's policy on AI tools. It checks prompts, pastes and file uploads on supported sites before they are sent (Guard) and moves conversations between assistants under the same rules (Carry).

```bash
npm run dev     # build to dist-dev/ against a local API; load unpacked from there
npm run build   # production build to dist/
npm test        # unit tests
```

Self-hosters can point a build at their own servers with `HELLM_API_BASE` and `HELLM_CONSOLE_URL`, or keep the store build and set the `api_base` managed policy. See [docs/SELF-HOSTING.md](../docs/SELF-HOSTING.md).
