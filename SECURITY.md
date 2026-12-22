# Security Policy

## Reporting a Vulnerability

If you discover a security issue in `getbrandon`, please do not open a public issue. Report it privately via:

- **GitHub Security Advisories:** `https://github.com/gbo-studio/brandon-mcp/security/advisories/new`
- **Email:** `hello@getbrandon.io`

We aim to acknowledge reports within 48 hours and coordinate a fix before public disclosure.

## Privacy & Data Flow

`getbrandon` is designed to be local-first, zero-dependency, and auditable:

- **Zero telemetry:** `getbrandon` does not collect analytics, usage metrics, or error reports, never trains on your code or screenshots, and does not require a Brandon account.
- **Offline launch gates:** `npx getbrandon gates <url>` (and the `brandon_gates` MCP tool) runs entirely locally via headless Chrome/Chromium and makes zero third-party API calls — including deterministic enforcement of your `DESIGN.md` / `brandon.md` rules.
- **BYOK vision audits:** `npx getbrandon audit <url>` (and `brandon_audit`) sends only the captured page screenshots, deterministic gate telemetry, and your active `brandon.md` / `DESIGN.md` rules directly to the model provider you choose using your own API key:
  - Anthropic (`https://api.anthropic.com`) via `ANTHROPIC_API_KEY`
  - OpenAI (`https://api.openai.com`) via `OPENAI_API_KEY`
  - Google Gemini (`https://generativelanguage.googleapis.com`) via `GEMINI_API_KEY` / `GOOGLE_API_KEY`
  - OpenRouter (`https://openrouter.ai`) via `OPENROUTER_API_KEY`
  No data is routed through Brandon servers.
- **Local-only credential handling:** API keys are resolved in precedence order `process.env` → `.env.local` → `.env` → user credentials file. Keys are never logged to `stdout`/`stderr` and never written into repository files. When you explicitly run `npx getbrandon auth` (masked TTY prompt or `--stdin`, keeping secrets out of shell history), keys are stored locally with owner-only permissions (`0700` directory, `0600` file) at `~/.config/getbrandon/credentials.json` (respecting `XDG_CONFIG_HOME` on Linux/macOS and `%APPDATA%` on Windows) and can be removed at any time via `npx getbrandon auth clear`.
- **Ephemeral evidence:** Temporary screenshot directories are created under `os.tmpdir()` and removed automatically after each run unless `--keep-evidence` is explicitly passed. JSON output redacts local home directory paths.
- **URL validation & SSRF protection:** Only `http://` and `https://` targets are accepted by `gates` and `audit` (`file://` is disabled by default). Cloud metadata endpoints (`169.254.169.254`, `fe80::`, `100.100.100.200`), private RFC1918/ULA/CGNAT ranges (unless `BRANDON_ALLOW_PRIVATE_NETWORK=1` is set explicitly), and public-to-loopback redirects are blocked before Chromium launches or probes site files. Loopback (`localhost`, `127.0.0.1`, `::1`) remains allowed for local dev servers.
- **MCP sandboxing & secret isolation:** In MCP server mode, `chrome_path` overrides are disabled, filesystem arguments (`cwd`, `dir`, `rules_path`, `keep_evidence_dir`) are confined to the workspace root with symlink traversal blocked, and Chromium child processes inherit an allowlisted environment stripped of API keys and cloud credentials.
