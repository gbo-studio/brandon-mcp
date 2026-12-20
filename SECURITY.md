# Security Policy

## Reporting a Vulnerability

If you discover a security issue in `getbrandon`, please do not open a public issue. Report it privately via:

- **GitHub Security Advisories:** `https://github.com/gbo-studio/brandon-mcp/security/advisories/new`
- **Email:** `hello@getbrandon.io`

We aim to acknowledge reports within 48 hours and coordinate a fix before public disclosure.

## Privacy & Data Flow

`getbrandon` is designed to be local-first, zero-dependency, and auditable:

- **Zero telemetry:** `getbrandon` does not collect analytics, usage metrics, or error reports, and does not require a Brandon account.
- **Offline launch gates:** `npx getbrandon gates <url>` runs entirely locally via headless Chrome/Chromium and makes zero third-party API calls.
- **BYOK vision audits:** `npx getbrandon audit <url>` sends only the captured page screenshots, deterministic gate telemetry, and your `brandon.md` / `DESIGN.md` rules to OpenRouter (`https://openrouter.ai`) using your own `OPENROUTER_API_KEY`.
- **No secret persistence:** `OPENROUTER_API_KEY` is read from your environment, never logged to `stdout`/`stderr`, and never written to disk.
- **Ephemeral evidence:** Temporary screenshot directories are created under `os.tmpdir()` and removed automatically after each run unless `--keep-evidence` is explicitly passed. JSON output redacts local home directory paths.
- **URL validation:** Only `http://` and `https://` targets are accepted by `gates` and `audit`.
