# Roadmap & Open-Core Architecture

This document tracks the open-core boundary of `getbrandon`. Bug fixes and stability improvements remain open source on [GitHub Issues](https://github.com/gbo-studio/brandon-mcp/issues).

## Open-Core Freeze: `getbrandon` Local Engine (`Apache-2.0` — Complete at `v0.4.6`)

The local CLI and MCP server (`getbrandon`) is **permanently open source (`Apache-2.0`), free, zero-dependency, and BYOK**. As of `v0.4.6`, the local open-source engine is feature-complete and frozen to maintenance, bug fixes, and Chrome/MCP compatibility updates:

- Zero-dependency Node 22+ MCP server (`stdio`) and CLI PR gate (`getbrandon`), published on npm (OIDC provenance), the Official MCP Registry (`io.github.gbo-studio/brandon`), GitHub MCP Registry, Glama, and Cursor Directory
- Interactive setup wizard (`npx getbrandon install`) for Claude Code, Cursor, GitHub Copilot, and Codex, plus repo design scanning (`--scan`) to bootstrap `DESIGN.md` from existing CSS variables, Tailwind tokens, and fonts
- Zero-history local credential storage (`npx getbrandon auth` → `~/.config/getbrandon/credentials.json`, `0600`) with direct BYOK support for Anthropic, OpenAI, Google Gemini, and OpenRouter (plus multi-provider `--ensemble`)
- 21 deterministic headless Chrome Launch Gates (14 Page Gates + 7 optional `--site` gates) with commercial & compliance impact framing (`[BROKEN CASH REGISTER]`, `[EAA / WCAG 2.1 AA LIABILITY]`, `[GDPR / TDDDG PRE-CONSENT LEAK]`, `[AI-SLOP SIGNAL]`, `[STATUS PENALTY]`)
- Deterministic brand-contract enforcement in free `gates` and `audit`: combines `DESIGN.md` (visual tokens) with `brandon.md` (hard `MUST`/`NEVER` policy and `ALLOW:` exceptions) directly against live Chrome DOM measurements
- Block vs Advise (`--gate=ship|award`, default `ship`) and Capture Integrity Telemetry (`capture_status`: `ok` / `obscured` / `blocked`)
- Calibrated band-first single-page vision critic (`~$0.05–$0.10` / run via BYOK)

## Brandon Cloud (Commercial — Hosted GitHub App, Team & Agency)

All team workflow, hosted CI, compliance reporting, and multi-route enterprise infrastructure lives in **Brandon Cloud** (commercial closed-source service, activated via GitHub App installation or `BRANDON_API_KEY` — see [getbrandon.io/github-actions](https://getbrandon.io/github-actions)):

- **Hosted GitHub App PR Gate (Zero local Chrome / Zero BYOK ops):** Automatically inspects Vercel, Netlify, and Cloudflare preview URLs on every pull request, posts sticky visual diff comments with before/after filmstrips, and enforces required GitHub Check Runs before merge.
- **EU EAA / WCAG 2.1 AA & GDPR / TDDDG Pre-Consent Compliance Shield:** Automated PR blocking and signed per-release audit certificates proving zero WCAG 2.1 AA contrast/alt/a11y regressions and zero pre-consent third-party tracker leaks before launch.
- **Team Taste Memory (`@brandon remember:`):** Turn recurring PR review comments into reviewed, Git-versioned `brandon.md` policy pull requests so every coding agent and engineer ships in your exact house style.
- **Multi-Route Crawling (`--routes`):** Audit `/`, `/pricing`, `/checkout`, and key landing routes in parallel with one aggregated merge verdict and drift trend tracking across commits.
- **SARIF 2.1.0 & GitHub Code Scanning (`--sarif`):** Native security/compliance tab annotations in GitHub Enterprise and regulated agency repos.
- **Smart Consent-Wall Dismissal (`--dismiss-consent`) & Two-Stage Frontier Escalation:** Deterministic CMP dismissal on live production domains plus hosted fast-to-frontier vision escalation without managing provider keys.

