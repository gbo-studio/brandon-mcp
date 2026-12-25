# Changelog

All notable changes to `getbrandon` are documented in this file.

## [0.4.6]

### Added
- **Compliance, Revenue & Status Impact Framing:** Every failed Launch Gate and blocker now carries structured `impact_tag`, `liability_category` (`revenue`, `eaa_wcag`, `gdpr_tdddg`, `legal`, `trust_status`, `runtime`), and `impact_summary` (`[BROKEN CASH REGISTER]`, `[EAA / WCAG 2.1 AA LIABILITY]`, `[GDPR / TDDDG PRE-CONSENT LEAK]`, `[EU LEGAL EXPOSURE]`, `[TRUST & CONVERSION LEAK]`, `[BRAND DRIFT / STATUS PENALTY]`, `[AI-SLOP / STATUS PENALTY]`), plus an aggregated `liability_summary` object in both `brandon_gates` and `brandon_audit` payloads. Anti-Slop 2026 findings are explicitly tagged with `[AI-SLOP SIGNAL]` and `[STATUS PENALTY]`.
- **Open-Core Architecture Freeze:** `getbrandon` (`Apache-2.0`) is now codified as the feature-complete local CLI/MCP engine (maintained for bug fixes and Chrome/MCP compatibility), while Hosted GitHub App PR Gates, Team Taste Memory (`@brandon remember:`), EAA/GDPR Compliance Certificates, Multi-Route Crawling, and SARIF 2.1.0 move to **Brandon Cloud** (commercial).

### Fixed
- **Deterministic brand-rule precision & font detection:** Expanded zero-cost deterministic checks in `gates` and `audit` to catch banned fonts (handling variable suffixes & generic CSS stopwords), glassmorphism/`backdrop-filter`, decorative pill badges, heavy drop shadows, and gradient text cleanly without false-flagging approved tokens in positive `MUST`/`ALLOW` clauses.
- **Collision & overflow accuracy:** Tightened Chrome launch-gate geometry checks and navigation error diagnostics.

## [0.4.5]

### Added
- **Official MCP Registry & Directory metadata:** Added `mcpName` (`io.github.gbo-studio/brandon`), `server.json` (MCP Registry schema `2025-12-11`), `glama.json` maintainer verification, and a GitHub Actions OIDC workflow (`publish-mcp.yml`) for publishing directly to the Official MCP Registry and GitHub MCP Registry.

## [0.4.4]

### Added
- **Block vs Advise (`--gate=ship|award`, default `ship`):** Separates hard shipping blockers from craft coaching. In default `ship` mode, builds fail (`FIX`) only on failed deterministic launch gates, critical brand-contract violations, or critical visual/usability blockers — while major/minor craft suggestions appear cleanly in `advisory_notes` (human CLI + JSON/MCP) without falsely blocking clean commercial sites. Pass `--gate=award` (or `gate: "award"` in MCP) for strict Awwwards-tier score gating (`score >= 6.46`).
- **Deterministic brand-contract enforcement in `gates` and `audit`:** `npx getbrandon gates` (free, zero API key) and `brandon_gates` now auto-discover `brandon.md` / `DESIGN.md` (or accept `--rules` / `--cwd`) and deterministically enforce declared `NEVER` bans (fonts, banned hex colors, drop shadows, glass/blur, generic pill badges, gradients) directly against live Chrome DOM measurements — surfacing critical contract breaches as hard blockers with zero LLM cost.

### Fixed
- **Eliminated `0-blocker FIX` paradox:** Every `FIX` verdict in both `ship` and `award` mode is now guaranteed to return at least one concrete, prioritized blocker. In `award` mode, when a clean site passes all gates and rules but falls below the `6.46` award threshold (e.g., due to missing real photography or craft ceiling), Brandon synthesizes an explicit, actionable score-gap blocker explaining the exact gap and ceiling.

## [0.4.3] — 2026-12-21

### Added
- **Zero-history BYOK auth (`npx getbrandon auth`):** Save API keys (`anthropic`, `openai`, `gemini`, `openrouter`) via masked TTY prompt or `--stdin` to `~/.config/getbrandon/credentials.json` (`0600` permissions, never written to shell history), plus automatic `.env.local` / `.env` loading (`process.env` > `.env.local` > `.env` > `credentials.json`). Includes `npx getbrandon auth status` and `npx getbrandon auth clear`.
- **Interactive setup wizard & repo design scanner (`npx getbrandon install`):** Running `npx getbrandon install` in an interactive terminal launches a 3-step setup wizard (coding agents -> design contract scan/layering -> optional secure API key). Added `--scan` to generate a repo-grounded `DESIGN.md` from detected framework, CSS variables, Tailwind theme tokens, and fonts (marking undetected tokens `Unknown`), plus `-y` / `--yes` for non-interactive runs.
- **Two-layer `DESIGN.md` + `brandon.md` contract:** Brandon now automatically combines `DESIGN.md` (visual system & tokens) with `brandon.md` / `.brandon/rules.md` (hard `MUST`/`NEVER` gate policy and `ALLOW:` exceptions) when both exist. Running `npx getbrandon init` in a repo that already has `DESIGN.md` automatically generates a compact policy-only `brandon.md` instead of duplicating your design system.
- **Unified Cobalt Terminal Design System:** Redesigned `gates`, `audit`, `install`, `auth`, `init`, and `--help` terminal output with Cobalt (`#1F4FFF`) brand accents, clean breathing whitespace, pillar score bars, and structured callouts — while keeping `--json`, piped, `NO_COLOR`, and CI outputs strictly clean.
- **Honest dry-run & missing-rules callouts:** `npx getbrandon audit --dry-run` now clearly displays `DRY RUN · SIMULATED` with an explicit note that no vision API call was made, and live audits without a `brandon.md` / `DESIGN.md` display a concise `Running without design rules` callout explaining why scores can vary without project rules.

### Security
- Removed all `export *_API_KEY=...` copy-paste shell-history instructions across CLI outputs and docs in favor of `npx getbrandon auth` and `.env.local`.

## [0.4.2] — 2026-12-21

### Added
- **Multi-provider BYOK vision critic (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` / `GOOGLE_API_KEY`, `OPENROUTER_API_KEY`):** Run `npx getbrandon audit` or `brandon_audit` directly with Anthropic (`claude-sonnet-5-5`), OpenAI (`gpt-6.2-sol`), Google Gemini (`gemini-4-neon`), or OpenRouter (`anthropic/claude-sonnet-5.5`) — zero extra dependencies, native Node `fetch`.
- **Automatic provider routing & direct multi-key `--ensemble`:** Add `--provider=auto|openrouter|anthropic|openai|gemini` (CLI & MCP). When multiple direct keys are configured, `--ensemble` averages those direct providers without requiring OpenRouter; passing a model ID like `--model=gpt-6.2-sol` routes automatically to its matching provider.
- **Full Launch Gates checklist:** `npx getbrandon gates` (and `audit` JSON/human output) now displays every evaluated deterministic gate (`14` Page Gates + up to `7` Site Gates with `--site`) with `✓` / `✗` / `–` status and measured details (loaded fonts, contrast checks, sitemap, `og:image`, legal pages), plus structured `gates_checked` and `gates_summary` fields in JSON/MCP responses.
- **Multi-key MCP config forwarding:** `npx getbrandon install` now forwards all four BYOK env vars (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`) into `.mcp.json`, `.cursor/mcp.json`, and `.vscode/mcp.json`, and ignores unexpanded `${VAR}` template strings safely.

## [0.4.1] — 2026-12-21

### Added
- **Interactive CLI ASCII ocean-wave progress indicator:** `npx getbrandon gates` and `npx getbrandon audit` now render a live single-line Brandon ASCII wave (`·.:-~=+*#`) with stage & elapsed timer on `stderr` when attached to an interactive TTY, and stay completely silent in `--json`, piped, and CI runs.

### Fixed
- **CLI next-step hints:** Human-readable terminal outputs for `gates` and `audit` now print runnable `npx getbrandon ...` commands instead of internal MCP tool names (`brandon_audit` / `brandon_gates`), while preserving MCP/JSON contracts unchanged.
- **Staged npm provenance publishing:** Release workflow now stages releases via `npm stage publish --provenance --access public` so new versions require passkey/2FA approval before going live.

## [0.4.0] — 2026-12-20 (Public Beta)

First official public npm release of `getbrandon` (Public Beta), incorporating all pre-release calibration, Anti-Slop 2026, `DESIGN.md`, and scanner-precision milestones below.

### Added
- **Capture integrity telemetry (`capture_status`, `capture_issues`):** Detects HTTP `401`/`403`/`429`/`5xx` responses, bot-protection/WAF interstitials (Cloudflare, Akamai, PerimeterX, DataDome), and large blocking EU/GDPR cookie/consent overlays (including Usercentrics Shadow DOM roots). Surfaces `capture_status` (`ok` | `obscured` | `blocked`) and explicit `warnings` in both `brandon_gates` and `brandon_audit` CLI/JSON outputs instead of silently grading blocked or obscured captures.

### Fixed
- **Sticky-header / cross-layer `rule` false positives:** `collisionSweep` now checks stacking layers (`layerOf`) and rule occlusion (`occluded(R.el)`) so scrolling section hairlines and borders passing behind an opaque sticky navbar or card never trigger false `rule` collisions while preserving genuine cropped-heading occlusion checks.
- **SplitText / tight-display `overlap` false positives:** Vertically stacked per-line `<span>` elements inside the same heading or text block with tight display leading (`line-height ~1.0`) now compare ink-trimmed vertical boxes instead of flagging synthetic Range ascent/descent box overlap.
- **CSS-module marquee / logo-strip `hscroll` false positives:** Structural marquee detection now recognizes hashed CSS-module horizontal logo strips and animated marquees inside non-root viewport-bounded clipping masks without relaxing root `overflow-x: clip` layout overflow checks.
- **Closed `<details>` / `content-visibility: hidden` false collisions:** `perceivable()` now ignores non-`<summary>` descendants of closed `<details>` elements and `content-visibility: hidden` subtrees, preventing Chromium's UA shadow-slot layout boxes from colliding with following sections.

---

### Pre-release internal milestones (prior to `0.4.0` public npm launch)

## [1.3.1-internal] — 2026-12-20

### Added
- **`npx getbrandon install`:** Zero-dependency interactive-free installer that safely wires Brandon MCP into Claude Code (`.mcp.json`), Cursor (`.cursor/mcp.json`), GitHub Copilot (`.vscode/mcp.json`), and Codex (`.codex/config.toml`), preserving existing servers and skipping non-strict JSONC files safely.
- **`npx getbrandon init`:** Short alias for `init-rules` to scaffold a starter `brandon.md` design contract.
- **Published package name `getbrandon`:** Exposes both `getbrandon` and `brandon-mcp` binaries from a single zero-dependency package.
- **Fake-craft cap & JSON resilience:** Caps procedural/stock pastiche below award tiers and repairs truncated or slipped vision model JSON payloads automatically.
- **Native `DESIGN.md` + `## Intentional Exceptions` support:** Reads `./brandon.md`, `./.brandon/rules.md`, or `./DESIGN.md` (32,000-char smart-prioritized budget, `ALLOW:` / `EXCEPTION:` carve-outs, viewport and `Only for:` page-type scoping).
- **npm Provenance release workflow:** Automated OIDC Trusted Publishing via GitHub Actions.

### Changed
- Improved contrast and fixed-header collision checks in headless Chrome launch gates (`audit.mjs`) to skip faded/hidden ancestors and catch end-of-scroll cropped headings.
- Deduplicated identical scroll frames per viewport to reduce BYOK vision audit cost to `~$0.05–$0.10` per full page.

## [1.3.0] — 2026-12-17

### Added
- Band-first calibrated vision scoring removing score anchoring and countering LLM self-preference bias.
- Additive jury band (`tier`) and craft cap metadata in `brandon_audit` output.
- Deterministic layout collision gate (`collision`) with concrete CSS fix guidance.

## [1.2.0] — 2026-12-16

### Added
- Anti-Slop 2026 deterministic telemetry above and below the fold (type-scale bloat, micro type steps, repeated split headers, CTA accent proliferation, inline SVG mockups, decorative UI emojis).
- Strict `<= 5` prioritized blocker cap (`gates -> brand_rules -> visual defects`) with automatic deduplication against gate failures.
- Bundled 4-case Before/After proof including flagship Haldor case (`4.70 -> 7.00 PASS`).

## [1.0.0] — 2026-12-12

### Added
- Initial zero-dependency Node 22+ MCP stdio server (`2024-11-05` & `2025-03-26`) and CLI PR gate.
- Three core tools: `brandon_gates`, `brandon_audit`, `brandon_init_rules`.
- Blind 30-site, 5-model calibration benchmark (`150/150` separation, `1.000 ROC-AUC`).
