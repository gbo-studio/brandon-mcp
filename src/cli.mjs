import {
  DEFAULT_MAX_BLOCKERS,
  DEFAULT_MODEL,
  DEFAULT_THRESHOLD,
  DEFAULT_WIDTHS,
  PACKAGE_NAME,
  PACKAGE_VERSION,
} from './constants.mjs';
import { runInstall } from './install.mjs';
import { startMcpStdioServer } from './mcp-server.mjs';
import { formatTargetLabel, startCliProgress } from './progress.mjs';
import { runAudit, runGates, runInitRules } from './tools.mjs';

const HELP_TEXT = `${PACKAGE_NAME} v${PACKAGE_VERSION}
The design gate for coding agents — open, free, BYOK MCP server and CLI PR gate.

USAGE:
  npx getbrandon install [options]         Wire Brandon MCP into Claude Code, Cursor, Copilot, or Codex
  npx getbrandon gates <url> [options]     Run deterministic Launch Gates (no API key)
  npx getbrandon audit <url> [options]     Run full visual + brandon.md / DESIGN.md acceptance audit
  npx getbrandon init [options]            Scaffold a starter brandon.md contract (alias: init-rules)
  npx getbrandon [serve]                   Start MCP stdio server (JSON-RPC 2.0)
  npx getbrandon --version | --help        Show version or help

INSTALL OPTIONS:
  --providers=claude,cursor  Comma-separated targets: claude,cursor,copilot,codex,all (default: auto-detect)
  --dir=.                    Target project directory (default: current dir)
  --with-rules               Also create a starter brandon.md if no brandon.md / DESIGN.md exists
  --force                    Overwrite an existing "brandon" MCP entry
  --dry-run                  Preview config changes without writing files
  --json                     Print structured JSON output

GATES OPTIONS:
  --widths=1440,390          Viewport widths in px (default: ${DEFAULT_WIDTHS.join(',')})
  --region=eu|none           Privacy consent region mode (default: eu)
  --site                     Also run site-wide gates (404, legal, robots, sitemap, og:image)
  --legal=auto|de|none       Legal page requirement for --site (default: auto)
  --require-webfonts         Fail if no custom webfont loads
  --max-blockers=5           Cap returned blockers (default: ${DEFAULT_MAX_BLOCKERS})
  --timeout=25000            Per-navigation timeout in ms (default: 25000)
  --chrome=/path/to/chrome   Explicit Chrome/Chromium binary path
  --json                     Print structured JSON output

AUDIT OPTIONS:
  --provider=auto            LLM provider: auto|openrouter|anthropic|openai|gemini (default: auto)
  --rules=path               Explicit brandon.md or DESIGN.md rules file (default: auto-discover)
  --cwd=dir                  Working directory for rules discovery (default: current dir)
  --model=id                 Model ID override (default: BRANDON_MODEL or provider default)
  --ensemble                 Run calibrated multi-model ensemble (OpenRouter or 2+ direct keys)
  --threshold=6.46           Minimum weighted score for PASS (default: ${DEFAULT_THRESHOLD})
  --max-blockers=5           Strict cap on returned blockers (default: ${DEFAULT_MAX_BLOCKERS})
  --widths=1440,390          Viewport widths in px (default: ${DEFAULT_WIDTHS.join(',')})
  --region=eu|none           Privacy consent region mode (default: eu)
  --site                     Include site-wide launch gates
  --legal=auto|de|none       Legal page requirement for --site (default: auto)
  --require-webfonts         Fail if no custom webfont loads
  --reasoning-effort=low     Reasoning effort (OpenRouter/OpenAI/Gemini): low|medium|high|none
  --dry-run                  Capture real Chrome evidence; simulate vision critic at $0 cost
  --keep-evidence=dir        Preserve captured screenshots & audit.json in dir
  --timeout=25000            Per-navigation timeout in ms (default: 25000)
  --chrome=/path/to/chrome   Explicit Chrome/Chromium binary path
  --json                     Print structured JSON output

API KEYS (BYOK for audit — gates need none):
  ANTHROPIC_API_KEY          Direct Anthropic API (default: claude-sonnet-5-5)
  OPENAI_API_KEY             Direct OpenAI API (default: gpt-6.2-sol)
  GEMINI_API_KEY             Direct Google Gemini API (or GOOGLE_API_KEY; default: gemini-4-neon)
  OPENROUTER_API_KEY         OpenRouter multi-model gateway (default: ${DEFAULT_MODEL})

INIT OPTIONS (init / init-rules):
  --dir=.                    Target directory for brandon.md (default: current dir)
  --overwrite                Replace an existing brandon.md file
  --json                     Print structured JSON output

EXIT CODES:
  0  PASS (or command succeeded)
  1  FIX / FAIL (gates failed, critical brand rule violation, or score < threshold)
  2  Configuration, network, Chrome, or runtime error
`;

/**
 * Parses CLI flags supporting both `--key=value` and `--key value` forms.
 */
export function parseCliArgs(argv, { booleanFlags = new Set(), valueFlags = new Set() } = {}) {
  const positionals = [];
  const flags = {};

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (token === '-h' || token === '--help') {
      flags.help = true;
      continue;
    }
    if (token === '-v' || token === '--version') {
      flags.version = true;
      continue;
    }
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx !== -1) {
        const key = token.slice(2, eqIdx);
        const val = token.slice(eqIdx + 1);
        if (booleanFlags.has(key)) {
          flags[key] = val === 'true' || val === '1';
        } else if (valueFlags.has(key)) {
          flags[key] = val;
        } else {
          throw new Error(`Unknown option: --${key}`);
        }
      } else {
        const key = token.slice(2);
        if (booleanFlags.has(key)) {
          flags[key] = true;
        } else if (valueFlags.has(key)) {
          const next = argv[i + 1];
          if (next === undefined || next.startsWith('--')) {
            throw new Error(`Option --${key} requires a value`);
          }
          flags[key] = next;
          i++;
        } else {
          throw new Error(`Unknown option: --${key}`);
        }
      }
      continue;
    }
    positionals.push(token);
  }

  return { positionals, flags };
}

function parseOptionalInt(raw, name) {
  if (raw === undefined) return undefined;
  const n = Number.parseInt(String(raw), 10);
  if (!Number.isFinite(n)) throw new Error(`Invalid integer for --${name}: ${raw}`);
  return n;
}

function parseOptionalFloat(raw, name) {
  if (raw === undefined) return undefined;
  const n = Number.parseFloat(String(raw));
  if (!Number.isFinite(n)) throw new Error(`Invalid number for --${name}: ${raw}`);
  return n;
}

function canUseColor(stream, env = process.env) {
  if (!stream || !stream.isTTY) return false;
  if (env?.NO_COLOR !== undefined && env.NO_COLOR !== '') return false;
  if (String(env?.TERM || '').toLowerCase() === 'dumb') return false;
  return true;
}

function formatDuration(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return '0ms';
  if (n < 1000) return `${Math.round(n)}ms`;
  return `${(n / 1000).toFixed(1)}s`;
}

function formatGatesChecklist(gatesChecked, { useColor = false } = {}) {
  if (!Array.isArray(gatesChecked) || gatesChecked.length === 0) return [];
  const c = useColor
    ? {
        reset: '\x1b[0m',
        dim: '\x1b[2m',
        bold: '\x1b[1m',
        green: '\x1b[32m',
        red: '\x1b[31m',
      }
    : { reset: '', dim: '', bold: '', green: '', red: '' };

  const groups = [
    { scope: 'page', title: 'Page Gates' },
    { scope: 'site', title: 'Site Gates' },
  ];

  const maxLabelLen = Math.max(
    24,
    ...gatesChecked.map((g) => String(g.label || g.id || '').length)
  );
  const padWidth = maxLabelLen + 2;

  const lines = [];
  for (const group of groups) {
    const items = gatesChecked.filter((g) => g.scope === group.scope);
    if (items.length === 0) continue;
    const passed = items.filter((g) => g.status === 'pass').length;
    const evaluated = items.filter((g) => g.status !== 'skipped').length;
    const skipped = items.length - evaluated;
    const headerCount =
      skipped > 0 ? `${passed}/${evaluated}, ${skipped} skipped` : `${passed}/${evaluated}`;

    lines.push('', `${c.bold}${group.title} (${headerCount}):${c.reset}`);
    for (const g of items) {
      const label = String(g.label || g.id).padEnd(padWidth);
      const detail = String(g.detail || '');
      if (g.status === 'pass') {
        lines.push(`  ${c.green}✓${c.reset} ${label}${c.dim}${detail}${c.reset}`);
      } else if (g.status === 'fail') {
        lines.push(`  ${c.red}✗${c.reset} ${label}${c.red}${detail}${c.reset}`);
      } else {
        lines.push(`  ${c.dim}– ${label}${detail}${c.reset}`);
      }
    }
  }
  return lines;
}

function formatGatesHuman(res, { useColor = false } = {}) {
  const c = useColor
    ? {
        reset: '\x1b[0m',
        bold: '\x1b[1m',
        green: '\x1b[32m',
        red: '\x1b[31m',
      }
    : { reset: '', bold: '', green: '', red: '' };

  const verdictColored =
    res.verdict === 'PASS'
      ? `${c.bold}${c.green}${res.verdict}${c.reset}`
      : `${c.bold}${c.red}${res.verdict}${c.reset}`;

  const summary = res.gates_summary;
  const countsPart = summary
    ? `Passed: ${summary.passed}/${summary.total}${summary.failed > 0 ? ` | Failed: ${summary.failed}` : ''}${summary.skipped > 0 ? ` | Skipped: ${summary.skipped}` : ''}`
    : `Failed gates: ${res.gates_failed.length}`;

  const lines = [
    `Brandon Launch Gates: ${verdictColored}`,
    `URL: ${res.url}`,
    `Widths: ${res.widths.join(', ')}px | ${countsPart} | Duration: ${formatDuration(res.duration_ms)}`,
  ];

  if (res.capture_status && res.capture_status !== 'ok') {
    lines.push(`Capture: ${res.capture_status.toUpperCase()}`);
  }

  const checklistLines = formatGatesChecklist(res.gates_checked, { useColor });
  if (checklistLines.length > 0) {
    lines.push(...checklistLines);
  }

  if (res.blockers.length > 0) {
    lines.push('', `Blockers (${res.blockers.length}):`);
    res.blockers.forEach((b, idx) => {
      lines.push(`  ${idx + 1}. [${b.severity.toUpperCase()}] (${b.gate_id || b.source} @ ${b.screen}) ${b.defect}`);
      lines.push(`     Fix: ${b.fix}`);
    });
  } else if (checklistLines.length === 0) {
    lines.push('', 'All Launch Gates passed.');
  }

  if (res.warnings?.length > 0) {
    lines.push('', 'Warnings:');
    for (const w of res.warnings) lines.push(`  - ${w}`);
  }

  const nextHint =
    res.verdict === 'PASS'
      ? `Run full visual & brand audit: npx getbrandon audit ${res.url} (BYOK: ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY, or OPENROUTER_API_KEY — or add --dry-run)`
      : `Fix ONLY the ${res.blockers.length} failed gate(s) above, then re-run: npx getbrandon gates ${res.url}`;
  lines.push('', `Next: ${nextHint}`);
  return `${lines.join('\n')}\n`;
}

function formatAuditHuman(res) {
  const p = res.pillars || {};
  const rulesLabel = res.rules_applied?.active
    ? `${res.rules_applied.source} (${res.rules_applied.path})`
    : 'none';
  const costLabel =
    res.usage?.cost_usd !== null && res.usage?.cost_usd !== undefined
      ? `$${res.usage.cost_usd.toFixed(4)}`
      : 'n/a';
  const providersLabel =
    Array.isArray(res.usage?.providers) && res.usage.providers.length > 0
      ? `Providers: ${res.usage.providers.join(', ')} | `
      : '';
  const gatesSummaryLine = res.gates_summary
    ? `Launch Gates: ${res.gates_summary.passed}/${res.gates_summary.total} passed${res.gates_summary.failed > 0 ? ` (${res.gates_summary.failed} failed)` : ''}`
    : null;

  const lines = [
    `Brandon Audit: ${res.verdict}${res.dry_run ? ' [DRY-RUN]' : ''}`,
    `URL: ${res.url}`,
    ...(res.capture_status && res.capture_status !== 'ok' ? [`Capture: ${res.capture_status.toUpperCase()}`] : []),
    `Score: ${res.score} / 10 (threshold ${res.threshold}) | Band: ${res.jury_band}`,
    `Pillars: Design ${p.design ?? '-'} | Usability ${p.usability ?? '-'} | Creativity ${p.creativity ?? '-'} | Content ${p.content ?? '-'}`,
    ...(gatesSummaryLine ? [gatesSummaryLine] : []),
    `Rules: ${rulesLabel}`,
    `${providersLabel}Models: ${(res.usage?.models || []).join(', ')} | Cost: ${costLabel} | Latency: ${formatDuration(res.usage?.latency_ms ?? 0)}`,
    '',
    `Summary: ${res.summary}`,
  ];

  if (res.gates_failed.length > 0) {
    lines.push('', `Failed Launch Gates (${res.gates_failed.length}):`);
    for (const g of res.gates_failed) {
      lines.push(`  - [${g.id}] (${g.screen}) ${g.defect}`);
    }
  }

  if (res.brand_violations.length > 0) {
    lines.push('', `Brand Rule Violations (${res.brand_violations.length}):`);
    for (const v of res.brand_violations) {
      lines.push(`  - [${v.severity.toUpperCase()}] (${v.screen}) ${v.rule}: ${v.observation}`);
    }
  }

  if (res.blockers.length > 0) {
    lines.push('', `Prioritized Blockers (capped at ${res.blockers.length}):`);
    res.blockers.forEach((b, idx) => {
      lines.push(`  ${idx + 1}. [${b.severity.toUpperCase()} / ${b.source}] (${b.screen}) ${b.defect}`);
      lines.push(`     Fix: ${b.fix}`);
    });
  }

  if (res.warnings?.length > 0) {
    lines.push('', 'Warnings:');
    for (const w of res.warnings) lines.push(`  - ${w}`);
  }

  const cliGuidance = String(res.loop_guidance || '').replace(
    /\bre-run brandon_audit\b/,
    `re-run "npx getbrandon audit ${res.url}"`
  );
  lines.push('', `Guidance: ${cliGuidance}`);
  return `${lines.join('\n')}\n`;
}

function formatInstallHuman(res) {
  const lines = [
    `Brandon MCP ${res.dry_run ? '(dry run)' : 'installed'} (${res.package})`,
    '',
  ];

  for (const item of res.results) {
    const tag = item.status.toUpperCase();
    const extra = item.reason ? ` — ${item.reason}` : '';
    lines.push(`  [${tag}] ${item.path} (${item.label})${extra}`);
  }

  lines.push('');
  if (res.rules_action) {
    lines.push(`Rules: ${res.rules_action.path} (${res.rules_action.status})`);
  } else if (res.rules_detected) {
    lines.push(`Rules: detected existing ${res.rules_detected} (Brandon will enforce it automatically).`);
  } else {
    lines.push('Rules: none yet — run "npx getbrandon init" to create a starter brandon.md, or keep using DESIGN.md.');
  }

  lines.push(
    '',
    'Next steps:',
    '  1. Reload your coding agent so it picks up the "brandon" MCP server.',
    '  2. Run free launch gates:  npx getbrandon gates https://yoursite.com',
    '  3. Optional visual audit:  export ANTHROPIC_API_KEY=... (or OPENAI_API_KEY / GEMINI_API_KEY / OPENROUTER_API_KEY) && npx getbrandon audit https://yoursite.com'
  );
  return `${lines.join('\n')}\n`;
}

export async function runCli(
  argv,
  {
    stdout = process.stdout,
    stderr = process.stderr,
    stdin = process.stdin,
    env = process.env,
    fetchImpl = globalThis.fetch,
  } = {}
) {
  const cmd = argv[0];

  if (!cmd || cmd === 'serve') {
    await startMcpStdioServer({
      input: stdin,
      output: stdout,
      errStream: stderr,
      ctx: { env, fetchImpl },
    });
    return 0;
  }

  if (cmd === '--help' || cmd === '-h' || cmd === 'help') {
    stdout.write(HELP_TEXT);
    return 0;
  }

  if (cmd === '--version' || cmd === '-v' || cmd === 'version') {
    stdout.write(`${PACKAGE_VERSION}\n`);
    return 0;
  }

  try {
    if (cmd === 'install') {
      const { flags } = parseCliArgs(argv.slice(1), {
        booleanFlags: new Set(['with-rules', 'force', 'dry-run', 'json']),
        valueFlags: new Set(['providers', 'dir']),
      });
      if (flags.help) {
        stdout.write(HELP_TEXT);
        return 0;
      }
      const result = await runInstall({
        dir: flags.dir,
        providers: flags.providers,
        with_rules: Boolean(flags['with-rules']),
        force: Boolean(flags.force),
        dry_run: Boolean(flags['dry-run']),
      });
      stdout.write(flags.json ? `${JSON.stringify(result, null, 2)}\n` : formatInstallHuman(result));
      return 0;
    }

    if (cmd === 'gates') {
      const { positionals, flags } = parseCliArgs(argv.slice(1), {
        booleanFlags: new Set(['json', 'site', 'require-webfonts']),
        valueFlags: new Set(['widths', 'region', 'legal', 'max-blockers', 'timeout', 'chrome']),
      });
      if (flags.help) {
        stdout.write(HELP_TEXT);
        return 0;
      }
      const url = positionals[0];
      if (!url) {
        stderr.write('Error: missing <url>. Usage: npx getbrandon gates <url> [options]\n');
        return 2;
      }

      const targetLabel = formatTargetLabel(url);
      const widthsLabel = flags.widths || DEFAULT_WIDTHS.join(',');
      const siteTag = flags.site ? ', site' : '';
      const progress = startCliProgress({
        stream: stderr,
        env,
        enabled: !flags.json,
        initialLabel: `launch gates · ${targetLabel} (${widthsLabel}px${siteTag})`,
      });

      let result;
      try {
        result = await runGates({
          url,
          widths: flags.widths,
          region: flags.region,
          site: Boolean(flags.site),
          legal: flags.legal,
          require_webfonts: Boolean(flags['require-webfonts']),
          max_blockers: parseOptionalInt(flags['max-blockers'], 'max-blockers'),
          timeout_ms: parseOptionalInt(flags.timeout, 'timeout'),
          chrome_path: flags.chrome,
        });
      } finally {
        progress.stop();
      }

      stdout.write(
        flags.json
          ? `${JSON.stringify(result, null, 2)}\n`
          : formatGatesHuman(result, { useColor: canUseColor(stdout, env) })
      );
      return result.verdict === 'PASS' ? 0 : 1;
    }

    if (cmd === 'audit') {
      const { positionals, flags } = parseCliArgs(argv.slice(1), {
        booleanFlags: new Set(['json', 'ensemble', 'dry-run', 'site', 'require-webfonts']),
        valueFlags: new Set([
          'provider',
          'rules',
          'cwd',
          'model',
          'threshold',
          'max-blockers',
          'widths',
          'region',
          'legal',
          'keep-evidence',
          'reasoning-effort',
          'timeout',
          'chrome',
        ]),
      });
      if (flags.help) {
        stdout.write(HELP_TEXT);
        return 0;
      }
      const url = positionals[0];
      if (!url) {
        stderr.write('Error: missing <url>. Usage: npx getbrandon audit <url> [options]\n');
        return 2;
      }

      const targetLabel = formatTargetLabel(url);
      const widthsLabel = flags.widths || DEFAULT_WIDTHS.join(',');
      const siteTag = flags.site ? ', site' : '';
      let progress = null;

      let result;
      try {
        result = await runAudit(
          {
            url,
            provider: flags.provider,
            rules_path: flags.rules,
            cwd: flags.cwd,
            model: flags.model,
            ensemble: Boolean(flags.ensemble),
            threshold: parseOptionalFloat(flags.threshold, 'threshold'),
            max_blockers: parseOptionalInt(flags['max-blockers'], 'max-blockers'),
            widths: flags.widths,
            region: flags.region,
            site: Boolean(flags.site),
            legal: flags.legal,
            require_webfonts: Boolean(flags['require-webfonts']),
            dry_run: Boolean(flags['dry-run']),
            keep_evidence_dir: flags['keep-evidence'],
            reasoning_effort: flags['reasoning-effort'],
            timeout_ms: parseOptionalInt(flags.timeout, 'timeout'),
            chrome_path: flags.chrome,
          },
          {
            env,
            fetchImpl,
            onProgress(event) {
              if (event?.stage === 'capture' && !progress) {
                progress = startCliProgress({
                  stream: stderr,
                  env,
                  enabled: !flags.json,
                  initialLabel: `capturing evidence · ${targetLabel} (${widthsLabel}px${siteTag})`,
                });
              } else if (event?.stage === 'critic') {
                const targetList = Array.isArray(event.targets) ? event.targets : [];
                const modelList = Array.isArray(event.models) ? event.models : [];
                let modelTag;
                if (targetList.length > 1 || modelList.length > 1) {
                  modelTag = `${Math.max(targetList.length, modelList.length)}-model ensemble`;
                } else if (targetList.length === 1) {
                  const t = targetList[0];
                  const shortModel = String(t.model || DEFAULT_MODEL).split('/').pop();
                  modelTag = t.provider && t.provider !== 'openrouter'
                    ? `${t.provider}/${shortModel}`
                    : shortModel;
                } else {
                  modelTag = (modelList[0] || DEFAULT_MODEL).split('/').pop();
                }
                const label = `vision critic · ${modelTag}${event.dryRun ? ' (dry-run)' : ''}`;
                if (progress) {
                  progress.update(label);
                } else {
                  progress = startCliProgress({
                    stream: stderr,
                    env,
                    enabled: !flags.json,
                    initialLabel: label,
                  });
                }
              }
            },
          }
        );
      } finally {
        progress?.stop();
      }

      stdout.write(flags.json ? `${JSON.stringify(result, null, 2)}\n` : formatAuditHuman(result));
      return result.verdict === 'PASS' ? 0 : 1;
    }

    if (cmd === 'init' || cmd === 'init-rules') {
      const { flags } = parseCliArgs(argv.slice(1), {
        booleanFlags: new Set(['overwrite', 'json']),
        valueFlags: new Set(['dir']),
      });
      if (flags.help) {
        stdout.write(HELP_TEXT);
        return 0;
      }
      const result = await runInitRules({
        dir: flags.dir,
        overwrite: Boolean(flags.overwrite),
      });
      if (flags.json) {
        stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      } else {
        stdout.write(`Created ${result.path} (${result.bytes} bytes).\n`);
      }
      return 0;
    }

    stderr.write(`Unknown command: ${cmd}\nRun "npx getbrandon --help" for usage.\n`);
    return 2;
  } catch (err) {
    stderr.write(`Error: ${err?.message || String(err)}\n`);
    return 2;
  }
}
