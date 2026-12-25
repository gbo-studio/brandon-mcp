# Contributing to getbrandon

Thank you for helping make coding-agent web output better.

## Core Principles

1. **Zero runtime dependencies:** `getbrandon` ships with zero npm runtime dependencies (`Node >= 22` built-ins + local Chrome/Chromium via CDP). Please keep `dependencies` empty in `package.json`.
2. **Evidence over noise:** Every new gate or heuristic must produce a concrete, code-actionable fix and avoid false positives on intentional design craft.
3. **Never leak local paths or secrets:** All JSON outputs must keep paths relative/redacted and never log BYOK API keys (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `OPENROUTER_API_KEY`) or saved credentials.

## Local Development

```bash
git clone https://github.com/gbo-studio/brandon-mcp.git
cd brandon-mcp
npm test
```

Requirements:
- Node.js 22+
- Local Chrome or Chromium binary (or set `CHROME_PATH`)

Run a zero-cost local audit dry run against any site:

```bash
node ./bin/brandon-mcp.mjs gates https://example.com --json
node ./bin/brandon-mcp.mjs audit https://example.com --dry-run --json
```

Verify tarball contents before opening a PR:

```bash
npm pack --dry-run
```

## Reporting False Positives or Bugs

When opening an issue for a gate or critic false positive, please include:
- The `getbrandon --version` output
- The target URL (or minimal HTML reproduction)
- The JSON output of `npx getbrandon gates <url> --json`
- Whether a `brandon.md` or `DESIGN.md` file was active

## Submitting Changes

- Open an issue first for new CLI flags, scoring rubric changes, or MCP tool schema updates.
- Add focused tests in `test/` covering the behavior you introduce or fix.
- Ensure `npm test` passes cleanly before submitting a pull request.
