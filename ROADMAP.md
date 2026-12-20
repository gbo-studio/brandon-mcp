# Roadmap

This document tracks the public direction of `getbrandon`. Priorities evolve based on real developer feedback — feel free to open or upvote issues on [GitHub Issues](https://github.com/gbo-studio/brandon-mcp/issues).

## Shipped (`v0.4.0` — Public Beta)

- Zero-dependency Node 22+ MCP server (`stdio`) and CLI PR gate (`getbrandon`)
- One-command setup (`npx getbrandon install`) for Claude Code, Cursor, GitHub Copilot, and Codex
- Deterministic headless Chrome Launch Gates (overflow, contrast, layer-aware collisions, CSS-module marquee recognition, broken images, webfonts, no-JS, reduced motion, unfinished copy, Anti-Slop 2026 signals, optional `--site` checks)
- Capture integrity telemetry (`capture_status`: `ok` / `obscured` / `blocked`) surfacing bot walls, HTTP 403/429/5xx responses, and large blocking cookie/consent overlays
- Calibrated band-first vision critic via BYOK OpenRouter (`~$0.05–$0.10` / run) + optional 3-model `--ensemble`
- Native `brandon.md` and `DESIGN.md` enforcement (32k budget, `## Intentional Exceptions`, viewport & `Only for:` page-type scoping)
- GitHub Actions PR gate example & npm OIDC Provenance publishing

## Next (`v0.5`)

- **Two-stage critic escalation:** Run fast screening by default and automatically escalate borderline high-craft pages (`>= 7.5`) to a senior frontier vision model so typical runs stay under `$0.10` while top-tier scoring stays sharp.
- **Smart consent-wall dismissal (`--dismiss-consent`):** Optional deterministic dismissal of common EU/GDPR cookie banners before capturing scroll evidence on live production URLs (building on `v0.4` capture-integrity detection).
- **SARIF 2.1.0 & GitHub Actions annotations (`--sarif`, `--github`):** Native output formats for GitHub Code Scanning and inline PR file/check annotations.
- **Multi-route crawling (`--routes=/,/pricing,/about`):** Audit multiple key routes in a single CLI/CI invocation with one aggregated verdict.

## Later (`v1.0` GA & Ecosystem)

- **Hosted GitHub App:** Zero-local-Chrome CI integration that posts before/after visual filmstrips directly on pull requests and tracks design-system drift across commits.
- **Direct model provider keys:** Optional direct Anthropic, OpenAI, and Google API keys alongside OpenRouter BYOK.
- **Interactive & theme-parity states:** Automated dark/light mode pair audits and interactive state captures (open navigation menus, modals, form validation states).
- **Interactive `DESIGN.md` starter sync:** Companion workflow to turn existing brand tokens into strict, testable `brandon.md` contracts.
