# getbrandon

[![npm version](https://img.shields.io/npm/v/getbrandon.svg)](https://www.npmjs.com/package/getbrandon)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-black.svg)](https://github.com/gbo-studio/brandon-mcp/blob/main/LICENSE)
[![Node >= 22](https://img.shields.io/badge/node-%3E%3D22-black.svg)](https://nodejs.org)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-black.svg)](https://github.com/gbo-studio/brandon-mcp/blob/main/package.json)
[![Glama MCP Server](https://glama.ai/mcp/servers/gbo-studio/brandon-mcp/badges/score.svg)](https://glama.ai/mcp/servers/gbo-studio/brandon-mcp)

> **The design gate for coding agents.**
> Open, free, BYOK MCP server and CLI UI linter for Claude Code, Cursor, GitHub Copilot, Codex, and GitHub Actions (`Apache-2.0`, zero runtime dependencies, Node 22+). Built by [gbo-studio](https://getbrandon.io).

[Website](https://getbrandon.io) · [Docs](https://getbrandon.io/docs) · [30-Site Benchmark](https://getbrandon.io/benchmark) · [Claude Code](https://getbrandon.io/claude-code-mcp) · [Cursor](https://getbrandon.io/cursor-mcp) · [GitHub Actions](https://getbrandon.io/github-actions)

`getbrandon` is a headless Chrome MCP server for UI audits, visual regression checks, and automated design gates. It renders your actual site at desktop (`1440px`) and mobile (`390px`), runs deterministic Launch Gates, enforces your `brandon.md` or `DESIGN.md` design contract, and optionally scores the rendered pixels with a calibrated vision critic. Every run returns **at most 5 concrete, code-actionable blockers** so coding agents fix real visual defects instead of looping on linter noise.

## Quick Start

Wire Brandon into your coding agent in one command (no account needed):

```bash
npx getbrandon install
```

Run individual commands anytime from your terminal or CI:

```bash
# Interactive setup wizard: wire MCP, scan/create DESIGN.md + brandon.md, optional secure API key
npx getbrandon install

# Save a BYOK vision API key securely (masked prompt -> chmod 600, never in shell history)
npx getbrandon auth

# Run deterministic Launch Gates on any live or local URL (free, no API key)
npx getbrandon gates https://yoursite.com

# Run full visual + brand-rules acceptance audit (BYOK: Anthropic, OpenAI, Gemini, or OpenRouter)
npx getbrandon audit https://yoursite.com

# Scaffold brandon.md (auto-detects existing DESIGN.md and writes a compact policy layer)
npx getbrandon init
```

Works on staging URLs, production domains (`https://yoursite.com`), or local dev servers (`http://127.0.0.1:3000`).

## Why Brandon?

- **Tests rendered pixels, not just source code:** Static CSS linters pass broken layouts (`0` warnings) while headings collide under sticky headers or mobile overflows clip off-screen. Brandon measures real Chrome geometry plus scroll screenshots.
- **Zero context bloat & predictable cost:** Deterministic `gates` costs `$0` and needs no API key. Full visual `audit` runs out-of-band via BYOK (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, or `OPENROUTER_API_KEY`) for `~$0.05–$0.10` per run (without burning 200k tokens inside your coding agent's conversation window).
- **No alert fatigue (`<= 5` blockers):** Every failed run prioritizes `gates -> brand rules -> visual craft` and caps output at 5 concrete fixes with explicit stop guidance (`max 2 iterations`).
- **Respects intentional craft (`## Intentional Exceptions`):** Pair strict rules with `ALLOW:` / `EXCEPTION:` carve-outs so deliberate art direction is never penalized as generic AI slop.
- **Drop-in `DESIGN.md` compatible:** Automatically detects `./brandon.md`, `./.brandon/rules.md`, or `./DESIGN.md` (compatible with Dembrandt, Google Stitch, Refero.design, Impeccable, or custom design systems).
- **Zero runtime dependencies, zero repo clutter:** Pure Node 22+ built-ins. Adds one tiny MCP config entry instead of a 20-folder harness.

## Real Proof: Before vs. After

### FitFlow (single-prompt landing page, 1 audit loop)

| Before (`2.56` FIX) | After (`4.37`, `+1.81` &middot; `0/9` gates failed) |
| --- | --- |
| ![FitFlow Before (2.56 FIX)](https://raw.githubusercontent.com/gbo-studio/brandon-mcp/main/docs/fitflow-before.jpg) | ![FitFlow After (4.37, 0/9 gates failed)](https://raw.githubusercontent.com/gbo-studio/brandon-mcp/main/docs/fitflow-after.jpg) |
| Neon ambient background/logo/CTA glows, eyebrow &amp; nav pill chrome, fake CSS download buttons, vague AI copy, weak contrast, and crude inline SVG mockup | Flat architectural dark canvas, official App Store &amp; Google Play badges, concrete copy, clean typography hierarchy, precision device frame, and `0/9` failed launch gates *(honest ceiling: authentic editorial photography needed for `7+`)* |

See the interactive step-by-step audit loop live on [getbrandon.io](https://getbrandon.io/#proof).

### Blind calibration benchmark (30 live sites, 5 vision models, 298 runs)

In a blind 30-site, 5-model benchmark (`298/300` runs across 15 award winners, 10 AI builds, and 5 SaaS products), the calibrated Brandon critic separated every award-vs-AI pair (`150/150`, `1.000` vs `0.790` unprompted ROC-AUC), lifted Spearman rank correlation with blind human scores from `0.448` to `0.633` (Pearson `r`: `0.532` -> `0.738`), and raised cross-bucket pair agreement from `72.4%` (`199/275`) to `97.1%` (`267/275`, calibrated award cutoff `6.46`). In head-to-head builds, `$2/$10` workhorse models guided by Brandon beat raw `$8/$40` frontier flagships without a critic loop.

Read the full methodology, per-model breakdown, and diagnostic check tables at [getbrandon.io/benchmark](https://getbrandon.io/benchmark).

*Independent tool calibrated against public web design standards; not affiliated with or endorsed by Awwwards.*

## Requirements

- **Node.js 22+** (zero runtime npm dependencies)
- **Local Chrome or Chromium** (auto-detected on macOS, Linux, and Windows, or set `CHROME_PATH`)
- **Optional BYOK API key** for `audit` vision scoring: set any one of `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` (or `GOOGLE_API_KEY`), or `OPENROUTER_API_KEY` (`gates`, `install`, `init`, and `audit --dry-run` need no API key)

## MCP Setup

`getbrandon` speaks newline-delimited JSON-RPC 2.0 over stdio (protocol versions `2024-11-05` and `2025-03-26`). All logs go to `stderr` so `stdout` stays pure JSON-RPC. Dedicated setup guides are available for [Claude Code](https://getbrandon.io/claude-code-mcp) and [Cursor](https://getbrandon.io/cursor-mcp).

### Automatic install (recommended)

```bash
# Interactive 3-step wizard in a TTY (or non-interactive auto-detect in CI / scripts)
npx getbrandon install

# Non-interactive flags: scan repo tokens into DESIGN.md and scaffold policy brandon.md
npx getbrandon install --scan --with-rules --yes

# Target specific tools explicitly
npx getbrandon install --providers=claude,cursor,copilot,codex

# Preview without touching disk
npx getbrandon install --dry-run
```

`install` safely merges into existing JSON configs (preserving all other MCP servers), refuses to overwrite files with comments/invalid JSON, and never modifies an existing `brandon` entry unless `--force` is passed.

### Secure BYOK API key setup (no shell history)

Never paste API keys into `export KEY=...` commands in your shell history. Brandon resolves keys automatically in precedence order: `process.env` > `.env.local` > `.env` > `~/.config/getbrandon/credentials.json` (`0600` owner-only permissions).

```bash
# Interactive masked prompt -> saved locally with chmod 600
npx getbrandon auth

# Inspect configured providers & sources (keys always masked)
npx getbrandon auth status

# Remove saved local keys
npx getbrandon auth clear
```

Or add any one key to your gitignored `.env.local`:

```dotenv
ANTHROPIC_API_KEY=sk-ant-...
# or OPENAI_API_KEY / GEMINI_API_KEY / OPENROUTER_API_KEY
```

### Manual configuration

<details>
<summary><strong>Claude Code</strong> (<code>.mcp.json</code>)</summary>

```json
{
  "mcpServers": {
    "brandon": {
      "command": "npx",
      "args": ["-y", "getbrandon"],
      "env": {
        "ANTHROPIC_API_KEY": "${ANTHROPIC_API_KEY:-}",
        "OPENAI_API_KEY": "${OPENAI_API_KEY:-}",
        "GEMINI_API_KEY": "${GEMINI_API_KEY:-}",
        "OPENROUTER_API_KEY": "${OPENROUTER_API_KEY:-}"
      }
    }
  }
}
```
</details>

<details>
<summary><strong>Cursor</strong> (<code>.cursor/mcp.json</code>)</summary>

```json
{
  "mcpServers": {
    "brandon": {
      "command": "npx",
      "args": ["-y", "getbrandon"],
      "env": {
        "ANTHROPIC_API_KEY": "${env:ANTHROPIC_API_KEY}",
        "OPENAI_API_KEY": "${env:OPENAI_API_KEY}",
        "GEMINI_API_KEY": "${env:GEMINI_API_KEY}",
        "OPENROUTER_API_KEY": "${env:OPENROUTER_API_KEY}"
      }
    }
  }
}
```
</details>

<details>
<summary><strong>GitHub Copilot</strong> (<code>.vscode/mcp.json</code>)</summary>

```json
{
  "servers": {
    "brandon": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "getbrandon"],
      "env": {
        "ANTHROPIC_API_KEY": "${env:ANTHROPIC_API_KEY}",
        "OPENAI_API_KEY": "${env:OPENAI_API_KEY}",
        "GEMINI_API_KEY": "${env:GEMINI_API_KEY}",
        "OPENROUTER_API_KEY": "${env:OPENROUTER_API_KEY}"
      }
    }
  }
}
```
</details>

<details>
<summary><strong>Codex</strong> (<code>.codex/config.toml</code>)</summary>

```toml
[mcp_servers.brandon]
command = "npx"
args = ["-y", "getbrandon"]
```
</details>

## MCP Tools

The server exposes exactly three focused tools:

### 1. `brandon_gates`

Fast, deterministic browser launch-gate check via headless Chrome. Zero API key, `$0` cost.

Checks:
- **Layout & geometry:** horizontal overflow (including clipped overflow masked by `overflow-x: clip` or `hidden`) and text/heading collisions under fixed headers
- **Accessibility & legibility:** WCAG AA contrast, missing `alt`, joined screen-reader words, reduced-motion visibility, no-JS visibility
- **Assets & runtime:** uncaught JS exceptions, broken images, unloaded webfonts (`require_webfonts: true`)
- **Unfinished copy:** `Lorem ipsum`, `TODO`, `href="#"`, leaked template placeholders (`{{...}}`, `[PLACEHOLDER]`, `[object Object]`, `undefined`/`NaN`)
- **Anti-Slop 2026 signals:** per-viewport type-scale bloat, micro type steps, repeated split section headers, CTA accent proliferation, accent-role overload, inline SVG UI mockups, decorative UI emojis
- **Deterministic brand rules (`--rules` / auto-discovered `brandon.md` & `DESIGN.md`):** catches banned fonts, banned hex colors, drop shadows, glass/blur, generic pill badges, and gradients directly in Chrome DOM geometry (`$0`, no LLM)
- **Optional site checks (`site: true`):** 404 status, legal/privacy pages, `robots.txt`, `sitemap.xml`, `og:image`, and pre-consent third-party requests

### 2. `brandon_audit`

Full visual + design-contract acceptance audit combining:
1. All deterministic `brandon_gates` checks (including deterministic `brandon.md`/`DESIGN.md` rule enforcement) plus desktop (`1440px`) and mobile (`390px`) deduplicated scroll filmstrips.
2. Calibrated band-first vision scoring via BYOK. It auto-detects any configured key (`OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, or `GEMINI_API_KEY` / `GOOGLE_API_KEY`, typically `~$0.05–$0.10` per run). Pass `provider` to pin one explicitly, or `ensemble: true` to average multiple independent vision models in parallel (via OpenRouter or 2+ direct provider keys).
3. **Block vs. Advise (`gate: "ship"` default, or `"award"`):** In default `ship` mode, `verdict` is `"FIX"` only on failed launch gates, critical brand-contract violations, or critical visual defects. Craft suggestions appear separately in `advisory_notes` without falsely blocking clean commercial pages. Use `gate: "award"` to also require `score >= threshold` (default `6.46`).

Output contract:
- `verdict`: `"PASS"` or `"FIX"` (`gate: "ship"` blocks on gates, critical brand rules, and critical defects; `gate: "award"` also requires `score >= threshold`, default `6.46`)
- `gate`, `score`, `threshold`, `tier`, `jury_band`, `craft_cap`, `pillars`, `dev_criteria`, `anti_slop_2026`, `summary`
- `gates_checked`, `gates_summary`, `gates_failed`, `brand_violations`, `blockers` (strictly capped at `max_blockers`, default `5`; empty on `PASS`, guaranteed non-empty on `FIX`), `advisory_notes`, `loop_guidance`, `usage`

Pass `dry_run: true` to test the full pipeline with real headless Chrome evidence and a local `$0` simulated critic.

### 3. `brandon_init_rules`

Scaffolds a compact (`< 10k` chars), testable starter `brandon.md` contract in `dir`. Refuses to overwrite an existing file unless `overwrite: true`.

## CLI Reference

See the full CLI, launch-gate, and troubleshooting reference at [getbrandon.io/docs](https://getbrandon.io/docs).

```bash
# Interactive wizard or non-interactive MCP + DESIGN.md + brandon.md installer
npx getbrandon install [--providers=claude,cursor,copilot,codex,all] [--scan] [--with-rules] [--yes] [--force] [--dry-run] [--json]

# Manage local BYOK vision API keys (masked prompt, chmod 600, zero shell history)
npx getbrandon auth [status|clear] [--provider=anthropic|openai|gemini|openrouter] [--stdin] [--json]

# Deterministic launch gates + brand-contract rules (free, no API key)
npx getbrandon gates https://yoursite.com [--widths=1440,390] [--region=eu|none] [--rules=./brandon.md] [--site] [--require-webfonts] [--json]

# Full visual + brand-rules acceptance audit (BYOK: Anthropic, OpenAI, Gemini, or OpenRouter; or add --dry-run)
npx getbrandon audit https://yoursite.com [--gate=ship|award] [--provider=auto|anthropic|openai|gemini|openrouter] [--model=...] [--rules=./brandon.md] [--threshold=6.46] [--max-blockers=5] [--ensemble] [--keep-evidence=./evidence] [--json]

# Zero-cost local dry run (real headless Chrome + simulated score, no vision API call)
npx getbrandon audit https://yoursite.com --dry-run --json

# Scaffold brandon.md (auto-creates compact policy if DESIGN.md exists; alias: init-rules)
npx getbrandon init [--dir=.] [--mode=auto|policy|full] [--overwrite] [--json]

# Start MCP stdio server explicitly
npx getbrandon serve
```

### Exit Codes

| Code | Meaning |
| --- | --- |
| `0` | `PASS` (or `install` / `init` succeeded) |
| `1` | `FIX` / `FAIL` (failed launch gate, critical brand-rule violation, or score below threshold) |
| `2` | Configuration, Chrome, network, or runtime error |

## Team Brand Rules (`DESIGN.md` & `brandon.md`)

Brandon uses a clean two-layer design contract so you never duplicate your design system:

- **`DESIGN.md`** *(visual system)*: Your palette, typography, spacing, and visual identity. Keep your existing `DESIGN.md` (from Dembrandt, Google Stitch, Refero.design, Impeccable, or hand-written) or generate one automatically from your repo's CSS/Tailwind tokens with `npx getbrandon install --scan`.
- **`brandon.md`** *(gate policy)*: Hard `MUST` / `NEVER` audit blockers, score threshold, and `## Intentional Exceptions` (`ALLOW:` / `EXCEPTION:`).

When both `DESIGN.md` and `brandon.md` (or `.brandon/rules.md`) exist, Brandon loads **both layers together** (`DESIGN.md` for visual truth, `brandon.md` for gate policy). Running `npx getbrandon init` in a repo that already has `DESIGN.md` automatically scaffolds a compact policy-only `brandon.md`. If only one file exists, Brandon uses it standalone.

Key capabilities:
- **32,000-char smart budget:** Full `DESIGN.md` specs load untouched; longer specs prioritize `Essentials`, `Do's and Don'ts`, `Enforcement`, `Intentional Exceptions`, `Colors`, `Typography`, and `Writing` instead of truncating trailing rules.
- **Enforcement levels:** `MUST`, `NEVER`, `Do not`, `Don't`, `Forbidden`, and explicit primary color/type contracts map to `critical` blockers; softer guidance maps to `major`/`minor`.
- **Viewport & page-type scoping:** Supports `Desktop only (1440px):`, `Mobile only (390px):`, and `Only for: pricing pages` qualifiers.
- **Intentional Exceptions (`ALLOW:` / `EXCEPTION:`):** Explicitly approve signature brand motifs so Brandon never flags deliberate craft as a defect while keeping hard launch gates active.

```markdown
## Palette
- MUST: Use #F7F5F0 for primary surface and #111111 for primary ink.
- NEVER: Use neon cyan (#00FFFF) or purple-to-pink SaaS hero gradients.

## Intentional Exceptions
- ALLOW: Subtle ambient ASCII mark in the hero background is a deliberate brand motif, not low-contrast body text.
- EXCEPTION: Interactive browser frame in the proof section is a real product demo, not a decorative UI mockup.
```

## GitHub Actions PR Gate

See the full CI guide and Hosted GitHub App beta at [getbrandon.io/github-actions](https://getbrandon.io/github-actions). Copy [`examples/brandon-pr-gate.yml`](https://github.com/gbo-studio/brandon-mcp/blob/main/examples/brandon-pr-gate.yml) to `.github/workflows/brandon-pr-gate.yml`. Add any one BYOK key (`OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, or `GEMINI_API_KEY`) as a repository secret if you want full vision audits in CI (omit all keys to run deterministic Launch Gates for free):

```yaml
name: Brandon PR Gate

on:
  pull_request:
    branches: [main]

jobs:
  brandon-acceptance:
    runs-on: ubuntu-latest
    env:
      OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}
      ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
      OPENAI_API_KEY: ${{ secrets.OPENAI_API_KEY }}
      GEMINI_API_KEY: ${{ secrets.GEMINI_API_KEY }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22

      - name: Build and start preview server
        run: |
          npm ci
          npm run build
          npx serve -s dist -l 4173 &
          npx wait-on http://localhost:4173

      - name: Run deterministic Launch Gates
        run: npx -y getbrandon gates http://localhost:4173 --widths=1440,390 --json

      - name: Run Brandon Acceptance Audit
        if: env.OPENROUTER_API_KEY != '' || env.ANTHROPIC_API_KEY != '' || env.OPENAI_API_KEY != '' || env.GEMINI_API_KEY != ''
        run: |
          npx -y getbrandon audit http://localhost:4173 \
            --threshold=6.46 \
            --max-blockers=5 \
            --keep-evidence=./brandon-evidence \
            --json > brandon-audit.json
```

## Current limitations

We prefer clear engineering boundaries over hype:

- **~6.6–7.0/10 craft ceiling without authentic brand assets:** Brandon stops broken layouts, contrast defects, placeholder leaks, and generic AI slop. It cannot substitute for real product photography, custom illustration, or bespoke art direction. Sites relying purely on stock imagery or procedural placeholders intentionally cap below award-tier scores.
- **Cookie walls & bot protection on live third-party sites:** Auditing unauthenticated third-party URLs behind strict EU/GDPR overlays or aggressive bot walls captures what a first-time headless browser sees. Brandon flags these explicitly via `capture_status` (`obscured` / `blocked`) and `warnings`, but cannot bypass WAFs or click through arbitrary consent flows automatically yet. For reliable gates, target your own staging, preview, or local build URLs.
- **Signature patterns need a contract (`brandon.md` / `DESIGN.md`):** Without a brand contract, strict anti-template heuristics can occasionally flag deliberate signature UI patterns (for example, an original SaaS bento showcase or subtle ambient background typography). Adding a 3-line `## Intentional Exceptions` section resolves this cleanly.
- **Local Chrome + BYOK key for visual scoring:** Deterministic `gates` runs offline for free with local Chrome/Chromium; full `audit` vision scoring requires one BYOK key (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, or `OPENROUTER_API_KEY`, `~$0.05–$0.10` per run) and sends captured screenshots only to your selected provider.
- **Web pages & scroll views today:** Brandon evaluates rendered web pages (`1440px` and `390px` by default) rather than native mobile apps or authenticated multi-step interactive flows.

## Open-Core & Brandon Cloud

`getbrandon` (`Apache-2.0`, frozen feature-complete at `v0.4.6`) gives every developer free local CLI/MCP launch gates, single-page BYOK visual audits, and `DESIGN.md` / `brandon.md` enforcement forever.

For engineering teams, SaaS founders, and EU agencies shipping production frontends every day, **Brandon Cloud** (commercial) removes local Chrome & BYOK setup and enforces automated merge protection across every PR:

| Capability | Local OSS (`getbrandon`, `Apache-2.0`) | Brandon Cloud (Hosted GitHub App) |
| --- | --- | --- |
| 21 Chrome Launch Gates + EAA / GDPR impact tags | Free forever (local Chrome) | Automated on every PR preview URL |
| Single-page BYOK vision critic & `brandon.md` | Free forever (bring your own API key) | Managed frontier escalation (no BYOK keys needed) |
| Sticky GitHub PR filmstrips & Check Runs | DIY GitHub Actions YAML | 1-click GitHub App (`$99/mo` Design Partner) |
| Multi-route crawling (`--routes`) & drift history | Single URL per invocation | Parallel multi-route verdict + commit history |
| EAA / WCAG 2.1 AA & GDPR Pre-Consent Certificates | Local JSON/CLI verdict | Signed per-release PDF/JSON compliance report |
| Team Taste Memory (`@brandon remember:`) & SARIF 2.1.0 | Manual `brandon.md` edits | Automated PR rule sync + GitHub Code Scanning |

Apply for the **$99/mo Hosted PR Gate Design Partner Pilot** or **$499/mo Agency Brand & EAA Shield** at [getbrandon.io/github-actions](https://getbrandon.io/github-actions) (or see [ROADMAP.md](https://github.com/gbo-studio/brandon-mcp/blob/main/ROADMAP.md)).

## Credentials & Environment Variables

Save a BYOK key once via `npx getbrandon auth` (masked prompt, written to `~/.config/getbrandon/credentials.json` with `0600` owner-only permissions), put it in a gitignored `.env.local`, or pass it as an environment variable in CI. Resolution order: `process.env` > `.env.local` > `.env` > `~/.config/getbrandon/credentials.json`. Auto-detection order across providers: OpenRouter -> Anthropic -> OpenAI -> Gemini (override with `--provider=`). Keys are never logged or printed in full.

- `ANTHROPIC_API_KEY`: Direct Anthropic API key (default model `claude-sonnet-5-5`)
- `OPENAI_API_KEY`: Direct OpenAI API key (default model `gpt-6.2-sol`)
- `GEMINI_API_KEY` (or `GOOGLE_API_KEY`): Direct Google Gemini API key (default model `gemini-4-neon`)
- `OPENROUTER_API_KEY`: OpenRouter API key (default model `anthropic/claude-sonnet-5.5`; also unlocks 3-model `--ensemble` with a single key)
- `BRANDON_PROVIDER`: optional default provider override (`auto` | `openrouter` | `anthropic` | `openai` | `gemini`)
- `BRANDON_MODEL`: optional default model ID override for the active provider
- `BRANDON_CREDENTIALS_PATH`: optional custom path for local credentials JSON
- `BRANDON_NO_CREDENTIALS`: set to `1` to disable `.env` and local credential-file fallback (strict env-only mode, useful in CI)
- `CHROME_PATH`: optional explicit path to Chrome or Chromium binary

## Security & Privacy

Zero telemetry, zero account required. Deterministic `gates` makes zero external network calls. See [SECURITY.md](https://github.com/gbo-studio/brandon-mcp/blob/main/SECURITY.md) for full details and vulnerability reporting.

## MCP Directory & Inspector

Brandon is published on the [Official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=gbo-studio) (`io.github.gbo-studio/brandon`) and listed on the [Glama MCP Server Directory](https://glama.ai/mcp/servers/gbo-studio/brandon-mcp):

- Browse Brandon's MCP tools (`brandon_gates`, `brandon_audit`, `brandon_init_rules`) and check its maintainer/quality score on [Glama](https://glama.ai/mcp/servers/gbo-studio/brandon-mcp)
- Inspect or test MCP tool schemas interactively via [Glama MCP Inspector](https://glama.ai/mcp/inspector)

## License

Apache-2.0. Copyright 2026 [gbo-studio](https://getbrandon.io). See [LICENSE](https://github.com/gbo-studio/brandon-mcp/blob/main/LICENSE) and [NOTICE](https://github.com/gbo-studio/brandon-mcp/blob/main/NOTICE).

---

### For Product Teams & Agencies

Need help turning your design system into an enforceable `brandon.md` contract and rolling out automated GitHub PR gates across client or product repositories?
Reach out at [hello@getbrandon.io](mailto:hello@getbrandon.io) or visit [getbrandon.io](https://getbrandon.io).
