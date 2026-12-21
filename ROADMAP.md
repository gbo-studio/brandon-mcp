# Roadmap

This document tracks the public direction of `getbrandon`. Priorities evolve based on real developer feedback — feel free to open or upvote issues on [GitHub Issues](https://github.com/gbo-studio/brandon-mcp/issues).

## Shipped (`v0.4.0`–`v0.4.5` — Public Beta)

- Zero-dependency Node 22+ MCP server (`stdio`) and CLI PR gate (`getbrandon`), published on npm (with OIDC provenance), the Official MCP Registry (`io.github.gbo-studio/brandon`), GitHub MCP Registry, Glama, and Cursor Directory
- Interactive setup wizard (`npx getbrandon install`) for Claude Code, Cursor, GitHub Copilot, and Codex, plus repo design scanning (`--scan`) to bootstrap `DESIGN.md` from existing CSS variables, Tailwind tokens, and fonts
- Zero-history local credential storage (`npx getbrandon auth` → `~/.config/getbrandon/credentials.json`, `0600`) with direct BYOK support for Anthropic, OpenAI, Google Gemini, and OpenRouter (plus multi-provider `--ensemble`)
- Deterministic headless Chrome Launch Gates (14 Page Gates + 7 optional `--site` gates: overflow, contrast, layer-aware collisions, CSS-module marquee recognition, broken images, webfonts, no-JS, reduced motion, unfinished copy, Anti-Slop 2026 signals, sitemap/robots/OG/legal)
- Deterministic brand-contract enforcement in free `gates` and `audit`: combines `DESIGN.md` (visual tokens) with `brandon.md` (hard `MUST`/`NEVER` policy and `ALLOW:` exceptions) and blocks critical violations directly against live Chrome DOM measurements
- Block vs Advise (`--gate=ship|award`, default `ship`): separates hard ship-blocking defects from non-blocking craft coaching (`advisory_notes`), while `--gate=award` enforces strict Awwwards-tier score gating
- Capture integrity telemetry (`capture_status`: `ok` / `obscured` / `blocked`) surfacing bot walls, HTTP 403/429/5xx responses, and large blocking cookie/consent overlays
- Calibrated band-first vision critic (`~$0.05–$0.10` / run) and GitHub Actions PR gate workflow example

## Next (`v0.5`)

- **Two-stage critic escalation:** Run fast screening by default and automatically escalate borderline high-craft pages (`>= 7.5`) to a senior frontier vision model so typical runs stay under `$0.10` while top-tier scoring stays sharp.
- **Smart consent-wall dismissal (`--dismiss-consent`):** Optional deterministic dismissal of common EU/GDPR cookie banners before capturing scroll evidence on live production URLs (building on `v0.4` capture-integrity detection).
- **SARIF 2.1.0 & GitHub Actions annotations (`--sarif`, `--github`):** Native output formats for GitHub Code Scanning and inline PR file/check annotations.
- **Multi-route crawling (`--routes=/,/pricing,/about`):** Audit multiple key routes in a single CLI/CI invocation with one aggregated verdict.

## Later (`v1.0` GA & Ecosystem)

- **Hosted GitHub App:** Zero-local-Chrome CI integration that posts before/after visual filmstrips directly on pull requests, enforces required design checks, and tracks design-system drift across commits.
- **Team Taste Memory (Living `brandon.md`):** Turn recurring PR review feedback (`@brandon remember: ...` and repeated accept/dismiss patterns) into reviewed, Git-versioned design rules inside your repository so every coding agent and new engineer ships in your team's exact house style.
- **Interactive & theme-parity states:** Automated dark/light mode pair audits and interactive state captures (open navigation menus, modals, form validation states).
