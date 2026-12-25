import path from 'node:path';
import {
  DEFAULT_GATE_MODE,
  DEFAULT_MAX_BLOCKERS,
  DEFAULT_MODEL,
  DEFAULT_THRESHOLD,
  DEFAULT_WIDTHS,
  PACKAGE_NAME,
  PACKAGE_VERSION,
} from './constants.mjs';
import {
  CREDENTIAL_PROVIDERS,
  clearProviderKeys,
  getAuthStatus,
  saveProviderKey,
} from './credentials.mjs';
import {
  PROVIDER_CONFIGS,
  SUPPORTED_PROVIDERS,
  detectDesignLayers,
  detectProviders,
  runInstall,
} from './install.mjs';
import { startMcpStdioServer } from './mcp-server.mjs';
import { formatTargetLabel, startCliProgress } from './progress.mjs';
import { formatScanSummary, scanRepoDesignTokens } from './scanner.mjs';
import { runAudit, runGates, runInitRules } from './tools.mjs';
import {
  createPalette,
  getLayoutWidth,
  renderCallout,
  renderHeader,
  renderMetaRows,
  renderNextSteps,
  renderPillarBars,
  renderSectionHeading,
  wrapLines,
} from './ui.mjs';
import {
  promptConfirm,
  promptMultiSelect,
  promptSecret,
  promptSelect,
} from './wizard.mjs';

const PROVIDER_DISPLAY_META = {
  anthropic: {
    name: 'Anthropic (Claude)',
    hint: 'Direct Anthropic API · default claude-sonnet-5-5',
  },
  openai: {
    name: 'OpenAI (GPT)',
    hint: 'Direct OpenAI API · default gpt-6.2-sol',
  },
  gemini: {
    name: 'Google Gemini',
    hint: 'Direct Gemini API · default gemini-4-neon',
  },
  openrouter: {
    name: 'OpenRouter (Multi-model)',
    hint: `One key for Claude, GPT & Gemini · default ${DEFAULT_MODEL}`,
  },
};

const HELP_TEXT = `${PACKAGE_NAME} v${PACKAGE_VERSION}
The design gate for coding agents — open, free, BYOK MCP server and CLI PR gate.

USAGE:
  npx getbrandon install [options]         Interactive setup wizard (MCP clients, DESIGN.md, brandon.md & auth)
  npx getbrandon auth [status|clear]       Save, inspect, or clear BYOK API keys safely (chmod 600, zero history)
  npx getbrandon gates <url> [options]     Run deterministic Launch Gates (no API key)
  npx getbrandon audit <url> [options]     Run full visual + DESIGN.md / brandon.md acceptance audit
  npx getbrandon init [options]            Scaffold brandon.md (auto-detects DESIGN.md for compact policy layer)
  npx getbrandon [serve]                   Start MCP stdio server (JSON-RPC 2.0)
  npx getbrandon --version | --help        Show version or help

INSTALL OPTIONS:
  --providers=claude,cursor  Comma-separated targets: claude,cursor,copilot,codex,all (default: auto-detect)
  --dir=.                    Target project directory (default: current dir)
  --scan                     Scan repo CSS/fonts/framework and generate DESIGN.md (zero API cost)
  --with-rules               Also create brandon.md (compact policy if DESIGN.md exists, full contract otherwise)
  --yes, -y                  Skip interactive prompts and apply defaults
  --force                    Overwrite an existing "brandon" MCP entry or contract file
  --dry-run                  Preview config & repo scan without writing files
  --json                     Print structured JSON output

AUTH OPTIONS:
  npx getbrandon auth                      Interactive masked key prompt (never enters shell history)
  npx getbrandon auth --provider=P --stdin Read key safely from stdin (e.g. pbpaste | npx getbrandon auth ...)
  npx getbrandon auth status [--json]      Show configured providers (masked) & credential sources
  npx getbrandon auth clear [--provider=P] Remove saved credentials from ~/.config/getbrandon/credentials.json

GATES OPTIONS:
  --widths=1440,390          Viewport widths in px (default: ${DEFAULT_WIDTHS.join(',')})
  --region=eu|none           Privacy consent region mode (default: eu)
  --rules=path               Explicit brandon.md or DESIGN.md for deterministic brand checks
  --cwd=dir                  Working directory for rules auto-discovery (default: current dir)
  --site                     Also run site-wide gates (404, legal, robots, sitemap, og:image)
  --legal=auto|de|none       Legal page requirement for --site (default: auto)
  --require-webfonts         Fail if no custom webfont loads
  --max-blockers=5           Cap returned blockers (default: ${DEFAULT_MAX_BLOCKERS})
  --timeout=25000            Per-navigation timeout in ms (default: 25000)
  --chrome=/path/to/chrome   Explicit Chrome/Chromium binary path
  --json                     Print structured JSON output

AUDIT OPTIONS:
  --gate=ship|award          Verdict mode: ship (default — blocks on gates & critical rules/defects;
                             score & craft notes are advisory) or award (also gates on --threshold)
  --provider=auto            LLM provider: auto|openrouter|anthropic|openai|gemini (default: auto)
  --rules=path               Explicit brandon.md or DESIGN.md rules file (default: auto-discover & layer)
  --cwd=dir                  Working directory for rules & .env discovery (default: current dir)
  --model=id                 Model ID override (default: BRANDON_MODEL or provider default)
  --ensemble                 Run calibrated multi-model ensemble (OpenRouter or 2+ direct keys)
  --threshold=6.46           Score cutoff for award mode (default reference: ${DEFAULT_THRESHOLD};
                             passing --threshold activates --gate=award unless --gate=ship is set)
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

API KEYS (BYOK for audit — gates need none; stored via "npx getbrandon auth" or .env.local):
  ANTHROPIC_API_KEY          Direct Anthropic API (default: claude-sonnet-5-5)
  OPENAI_API_KEY             Direct OpenAI API (default: gpt-6.2-sol)
  GEMINI_API_KEY             Direct Google Gemini API (or GOOGLE_API_KEY; default: gemini-4-neon)
  OPENROUTER_API_KEY         OpenRouter multi-model gateway (default: ${DEFAULT_MODEL})

INIT OPTIONS (init / init-rules):
  --dir=.                    Target directory for brandon.md (default: current dir)
  --mode=auto|policy|full    Template mode: auto (policy if DESIGN.md exists, else full), policy, or full
  --overwrite                Replace an existing brandon.md file
  --json                     Print structured JSON output

EXIT CODES:
  0  PASS (or command succeeded)
  1  FIX / FAIL (blocking gates, critical brand rule/visual defects, or score < threshold in award mode)
  2  Configuration, network, Chrome, or runtime error
`;

/**
 * Parses CLI flags supporting `--key=value`, `--key value`, and `-y` / `-h` / `-v`.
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
    if (token === '-y' && booleanFlags.has('yes')) {
      flags.yes = true;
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

function formatDuration(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return '0ms';
  if (n < 1000) return `${Math.round(n)}ms`;
  return `${(n / 1000).toFixed(1)}s`;
}

function readStreamText(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))));
    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    stream.on('error', reject);
  });
}

function formatSourceLabel(source) {
  if (source === 'env') return 'environment';
  if (source === 'credentials') return 'saved credentials';
  if (source === '.env.local' || source === '.env') return source;
  return source || 'not configured';
}

function formatGatesChecklist(gatesChecked, { palette } = {}) {
  if (!Array.isArray(gatesChecked) || gatesChecked.length === 0) return [];
  const p = palette || createPalette({ forceColor: false });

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

    lines.push(
      '',
      `  ${p.cobalt}▪${p.reset} ${p.bold}${group.title} (${headerCount}):${p.reset}`
    );
    for (const g of items) {
      const label = String(g.label || g.id).padEnd(padWidth);
      const detail = String(g.detail || '');
      if (g.status === 'pass') {
        lines.push(`    ${p.green}✓${p.reset} ${label}${p.dim}${detail}${p.reset}`);
      } else if (g.status === 'fail') {
        const tag = g.impact_tag ? `${p.bold}${p.red}${g.impact_tag}${p.reset} ` : '';
        lines.push(`    ${p.red}✗${p.reset} ${label}${tag}${p.red}${detail}${p.reset}`);
      } else {
        lines.push(`    ${p.dim}– ${label}${detail}${p.reset}`);
      }
    }
  }
  return lines;
}

function formatGatesHuman(res, { stream = process.stdout, env = process.env } = {}) {
  const p = createPalette({ stream, env });
  const width = getLayoutWidth(stream);
  const summary = res.gates_summary;
  const countsPart = summary
    ? `${summary.passed}/${summary.total} passed${summary.failed > 0 ? ` · ${summary.failed} failed` : ''}${summary.skipped > 0 ? ` · ${summary.skipped} skipped` : ''}`
    : `${res.gates_failed.length} failed`;

  let rulesLabel = null;
  if (res.rules_applied?.active) {
    if (
      res.rules_applied.layered &&
      Array.isArray(res.rules_applied.files) &&
      res.rules_applied.files.length > 1
    ) {
      rulesLabel = `${p.green}${res.rules_applied.files.join(' + ')}${p.reset} ${p.dim}(deterministic)${p.reset}`;
    } else {
      rulesLabel = `${p.green}${res.rules_applied.path}${p.reset} ${p.dim}(deterministic)${p.reset}`;
    }
  }

  const lines = [
    ...renderHeader({
      title: 'launch gates',
      badge: res.verdict,
      badgeTone: res.verdict === 'PASS' ? 'pass' : 'fail',
      palette: p,
      width,
    }),
    ...renderMetaRows(
      [
        ['URL', res.url],
        ['Viewports', `${res.widths.join(', ')}px`],
        ['Result', `${countsPart}  ${p.dim}·  ${formatDuration(res.duration_ms)}${p.reset}`],
        rulesLabel ? ['Rules', rulesLabel] : null,
        res.capture_status && res.capture_status !== 'ok'
          ? ['Capture', `${p.yellow}${res.capture_status.toUpperCase()}${p.reset}`]
          : null,
      ],
      { palette: p }
    ),
  ];

  const checklistLines = formatGatesChecklist(res.gates_checked, { palette: p });
  if (checklistLines.length > 0) {
    lines.push(...checklistLines);
  }

  if (Array.isArray(res.brand_violations) && res.brand_violations.length > 0) {
    lines.push(
      '',
      renderSectionHeading(`Brand Rule Violations (${res.brand_violations.length})`, '(deterministic)', {
        palette: p,
      })
    );
    for (const v of res.brand_violations) {
      const sevColor = v.severity === 'critical' ? p.red : p.yellow;
      lines.push(
        ...wrapLines(
          `${sevColor}[${String(v.severity || 'critical').toUpperCase()}]${p.reset} ${p.bold}${p.red}[BRAND DRIFT]${p.reset} ${p.dim}(${v.screen})${p.reset} ${v.rule}: ${v.observation}`,
          { width, indent: '    ' }
        )
      );
    }
  }

  if (res.blockers.length > 0) {
    lines.push('', renderSectionHeading(`Blocking Issues (${res.blockers.length})`, '', { palette: p }));
    res.blockers.forEach((b, idx) => {
      const sev = `${p.red}${b.severity.toUpperCase()}${p.reset}`;
      const impactTag = b.impact_tag ? ` ${p.bold}${p.red}${b.impact_tag}${p.reset}` : '';
      lines.push(
        `    ${p.bold}${idx + 1}.${p.reset} [${sev}]${impactTag} ${p.dim}(${b.gate_id || b.source} @ ${b.screen})${p.reset}`
      );
      lines.push(...wrapLines(b.defect, { width, indent: '       ' }));
      if (b.impact_summary) {
        lines.push(
          ...wrapLines(`${p.yellow}Risk →${p.reset} ${b.impact_summary}`, {
            width,
            indent: '       ',
          })
        );
      }
      lines.push(
        ...wrapLines(`${p.cobalt}Fix →${p.reset} ${b.fix}`, {
          width,
          indent: '       ',
        })
      );
    });
  } else if (checklistLines.length === 0) {
    lines.push('', `  ${p.green}✓${p.reset} All Launch Gates passed.`);
  }

  if (res.warnings?.length > 0) {
    lines.push('', renderSectionHeading('Warnings', '', { palette: p }));
    for (const w of res.warnings) {
      lines.push(...wrapLines(`• ${w}`, { width, indent: '    ' }));
    }
  }

  const nextHint =
    res.verdict === 'PASS'
      ? `Run full visual & brand audit: npx getbrandon audit ${res.url} (save a key via "npx getbrandon auth" — BYOK: ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY, or OPENROUTER_API_KEY — or add --dry-run)`
      : `Fix ONLY the ${res.blockers.length} blocking issue(s) above, then re-run: npx getbrandon gates ${res.url}`;

  lines.push('', `  ${p.cobalt}Next:${p.reset} ${nextHint}`, '');
  return `${lines.join('\n')}\n`;
}

function formatAuditHuman(res, { stream = process.stdout, env = process.env } = {}) {
  const p = createPalette({ stream, env });
  const width = getLayoutWidth(stream);
  const isDry = Boolean(res.dry_run);
  const gateMode = res.gate_mode || DEFAULT_GATE_MODE;
  const badge = isDry ? 'DRY RUN · SIMULATED' : res.verdict;
  const badgeTone = isDry ? 'warn' : res.verdict === 'PASS' ? 'pass' : 'fail';

  let rulesLabel;
  if (res.rules_applied?.active) {
    if (res.rules_applied.layered && Array.isArray(res.rules_applied.files) && res.rules_applied.files.length > 1) {
      rulesLabel = `${p.green}${res.rules_applied.files.join(' + ')}${p.reset} ${p.dim}(layered)${p.reset}`;
    } else {
      rulesLabel = `${p.green}${res.rules_applied.path}${p.reset} ${p.dim}(${res.rules_applied.source})${p.reset}`;
    }
  } else {
    rulesLabel = `${p.yellow}none${p.reset} ${p.dim}(generic craft baseline)${p.reset}`;
  }

  const costLabel =
    res.usage?.cost_usd !== null && res.usage?.cost_usd !== undefined
      ? `$${res.usage.cost_usd.toFixed(4)}`
      : 'n/a';
  const providersLabel =
    Array.isArray(res.usage?.providers) && res.usage.providers.length > 0
      ? `${res.usage.providers.join(', ')} · `
      : '';
  const modelsLabel = (res.usage?.models || []).join(', ');
  const gatesLabel = res.gates_summary
    ? res.gates_summary.failed > 0
      ? `${p.red}${res.gates_summary.passed}/${res.gates_summary.total} passed (${res.gates_summary.failed} failed)${p.reset}`
      : `${p.green}${res.gates_summary.passed}/${res.gates_summary.total} passed${p.reset}`
    : null;

  const scoreTone = isDry
    ? p.yellow
    : res.score >= res.threshold
      ? p.green
      : gateMode === 'award'
        ? p.red
        : p.cobalt;
  const bandText = isDry
    ? 'simulated · not a real jury score'
    : gateMode === 'award'
      ? `award gate >= ${res.threshold} · ${res.jury_band}`
      : `advisory craft score · ${res.jury_band}`;
  const gateModeLabel =
    gateMode === 'award'
      ? `${p.cobalt}award${p.reset} ${p.dim}(blocks on gates, critical rules & score < ${res.threshold})${p.reset}`
      : `${p.cobalt}ship${p.reset} ${p.dim}(blocks on gates & critical rules/defects · craft score advisory)${p.reset}`;

  const lines = [
    ...renderHeader({
      title: 'audit',
      badge,
      badgeTone,
      palette: p,
      width,
    }),
    ...renderMetaRows(
      [
        ['URL', res.url],
        ['Gate', gateModeLabel],
        res.capture_status && res.capture_status !== 'ok'
          ? ['Capture', `${p.yellow}${res.capture_status.toUpperCase()}${p.reset}`]
          : null,
        ['Score', `${p.bold}${scoreTone}${res.score} / 10${p.reset}  ${p.dim}(${bandText})${p.reset}`],
        gatesLabel ? ['Launch Gates', gatesLabel] : null,
        ['Rules', rulesLabel],
        ['Critic', `${providersLabel}${modelsLabel}`],
        ['Usage', `${costLabel}  ${p.dim}·  ${formatDuration(res.usage?.latency_ms ?? 0)}${p.reset}`],
      ],
      { palette: p }
    ),
    '',
    renderSectionHeading('Pillars', isDry ? '(simulated)' : '', { palette: p }),
    ...renderPillarBars(res.pillars, { palette: p }),
    '',
    renderSectionHeading('Summary', '', { palette: p }),
    ...wrapLines(res.summary, { width, indent: '    ' }),
  ];

  if (res.gates_failed.length > 0) {
    lines.push(
      '',
      renderSectionHeading(`Failed Launch Gates (${res.gates_failed.length})`, '', { palette: p })
    );
    for (const g of res.gates_failed) {
      const impactTag = g.impact_tag ? ` ${p.bold}${p.red}${g.impact_tag}${p.reset}` : '';
      lines.push(
        ...wrapLines(`${p.red}✗${p.reset} [${g.id}]${impactTag} ${p.dim}(${g.screen})${p.reset} ${g.defect}`, {
          width,
          indent: '    ',
        })
      );
    }
  }

  if (res.brand_violations.length > 0) {
    lines.push(
      '',
      renderSectionHeading(`Brand Rule Violations (${res.brand_violations.length})`, '', { palette: p })
    );
    for (const v of res.brand_violations) {
      const sevColor = v.severity === 'critical' ? p.red : p.yellow;
      lines.push(
        ...wrapLines(
          `${sevColor}[${v.severity.toUpperCase()}]${p.reset} ${p.bold}${p.red}[BRAND DRIFT]${p.reset} ${p.dim}(${v.screen})${p.reset} ${v.rule}: ${v.observation}`,
          { width, indent: '    ' }
        )
      );
    }
  }

  if (res.blockers.length > 0) {
    lines.push(
      '',
      renderSectionHeading(`Blocking Issues`, `(${res.blockers.length}, must fix)`, { palette: p })
    );
    res.blockers.forEach((b, idx) => {
      const sevColor = b.severity === 'critical' ? p.red : b.severity === 'major' ? p.yellow : p.dim;
      const impactTag = b.impact_tag ? ` ${p.bold}${p.red}${b.impact_tag}${p.reset}` : '';
      lines.push(
        '',
        `    ${p.bold}${idx + 1}.${p.reset} ${sevColor}[${b.severity.toUpperCase()} · ${b.source}]${p.reset}${impactTag}  ${p.dim}${b.screen}${p.reset}`
      );
      lines.push(...wrapLines(b.defect, { width, indent: '       ' }));
      if (b.impact_summary) {
        lines.push(
          ...wrapLines(`${p.yellow}Risk →${p.reset} ${b.impact_summary}`, {
            width,
            indent: '       ',
          })
        );
      }
      lines.push(
        ...wrapLines(`${p.cobalt}Fix →${p.reset} ${b.fix}`, {
          width,
          indent: '       ',
        })
      );
    });
  }

  if (Array.isArray(res.advisory_notes) && res.advisory_notes.length > 0) {
    lines.push(
      '',
      renderSectionHeading(
        `Design & Craft Advice`,
        `(${res.advisory_notes.length}, non-blocking)`,
        { palette: p }
      )
    );
    res.advisory_notes.forEach((n, idx) => {
      const sevColor = n.severity === 'major' ? p.cobalt : p.dim;
      lines.push(
        '',
        `    ${p.dim}${idx + 1}.${p.reset} ${sevColor}[${n.severity.toUpperCase()} · ${n.source}]${p.reset}  ${p.dim}${n.screen}${p.reset}`
      );
      lines.push(...wrapLines(n.defect, { width, indent: '       ' }));
      lines.push(
        ...wrapLines(`${p.dim}Suggestion →${p.reset} ${n.fix}`, {
          width,
          indent: '       ',
        })
      );
    });
  }

  if (res.warnings?.length > 0) {
    lines.push('', renderSectionHeading('Warnings', '', { palette: p }));
    for (const w of res.warnings) {
      lines.push(...wrapLines(`• ${w}`, { width, indent: '    ' }));
    }
  }

  if (isDry) {
    lines.push(
      '',
      ...renderCallout(
        'Dry run · Simulated visual critique (no API call)',
        'Launch Gates ran in real headless Chrome, while the score and pillars above are synthetic fixtures for pipeline verification. Run "npx getbrandon auth" to save a BYOK key safely (chmod 600), then re-run without --dry-run for a real critique (~$0.05–$0.08/audit).',
        { palette: p, tone: 'warn', width }
      )
    );
  } else if (!res.rules_applied?.active) {
    lines.push(
      '',
      ...renderCallout(
        'Running without design rules',
        'Without a DESIGN.md or brandon.md, Brandon evaluates against generic craft standards and may penalize intentional brand motifs (e.g. custom chrome or experimental layout). Run "npx getbrandon install" or "npx getbrandon init" to add your design contract.',
        { palette: p, tone: 'cobalt', width }
      )
    );
  }

  const cliGuidance = String(res.loop_guidance || '').replace(
    /\bre-run brandon_audit\b/,
    `re-run "npx getbrandon audit ${res.url}"`
  );
  lines.push(
    '',
    renderSectionHeading('Guidance', '', { palette: p }),
    ...wrapLines(cliGuidance, { width, indent: '    ' }),
    ''
  );
  return `${lines.join('\n')}\n`;
}

function formatStatusChip(status, { dryRun, palette }) {
  const p = palette;
  if (status === 'created') {
    return dryRun
      ? { icon: `${p.cobalt}+${p.reset}`, text: `${p.cobalt}would create${p.reset}` }
      : { icon: `${p.green}✓${p.reset}`, text: `${p.green}created${p.reset}` };
  }
  if (status === 'merged') {
    return dryRun
      ? { icon: `${p.cobalt}~${p.reset}`, text: `${p.cobalt}would merge${p.reset}` }
      : { icon: `${p.green}✓${p.reset}`, text: `${p.green}merged${p.reset}` };
  }
  if (status === 'updated') {
    return dryRun
      ? { icon: `${p.cobalt}↻${p.reset}`, text: `${p.cobalt}would update${p.reset}` }
      : { icon: `${p.green}✓${p.reset}`, text: `${p.green}updated${p.reset}` };
  }
  if (status === 'unchanged') {
    return { icon: `${p.dim}·${p.reset}`, text: `${p.dim}unchanged${p.reset}` };
  }
  return { icon: `${p.yellow}!${p.reset}`, text: `${p.yellow}${status}${p.reset}` };
}

function formatInstallHuman(res, { stream = process.stdout, env = process.env, authStatus = null } = {}) {
  const p = createPalette({ stream, env });
  const width = getLayoutWidth(stream);
  const dryRun = Boolean(res.dry_run);

  const lines = [
    ...renderHeader({
      title: 'setup',
      badge: dryRun ? 'DRY RUN' : 'READY',
      badgeTone: dryRun ? 'warn' : 'pass',
      palette: p,
      width,
    }),
    ...renderMetaRows(
      [
        ['Package', `${res.package} ${p.dim}v${PACKAGE_VERSION}${p.reset}`],
        ['Mode', dryRun ? `${p.yellow}preview only (no files written)${p.reset}` : 'applied to workspace'],
        res.scan_summary?.summary_line
          ? ['Repo scan', res.scan_summary.summary_line]
          : null,
      ],
      { palette: p }
    ),
    '',
    renderSectionHeading(
      'MCP Clients',
      res.auto_detected ? '(auto-detected)' : '(selected)',
      { palette: p }
    ),
  ];

  const pathPad = Math.max(20, ...res.results.map((r) => String(r.path).length + 2));
  const labelPad = Math.max(22, ...res.results.map((r) => String(r.label.split(' (')[0]).length + 2));

  for (const item of res.results) {
    const { icon, text } = formatStatusChip(item.status, { dryRun, palette: p });
    const shortLabel = item.label.split(' (')[0];
    lines.push(
      `    ${icon} ${p.bold}${item.path.padEnd(pathPad)}${p.reset}${p.dim}${shortLabel.padEnd(labelPad)}${p.reset}${text}`
    );
    if (item.reason) {
      lines.push(...wrapLines(`${p.dim}${item.reason}${p.reset}`, { width, indent: '      ' }));
    }
  }

  // Design Contract section — makes DESIGN.md vs brandon.md roles crystal clear
  lines.push('', renderSectionHeading('Design Contract', '(DESIGN.md + brandon.md)', { palette: p }));

  if (res.design_action) {
    const label =
      res.design_action.status === 'would_create'
        ? `${p.cobalt}would generate from repo scan${p.reset}`
        : res.design_action.status === 'created'
          ? `${p.green}generated from repo scan${p.reset} ${p.dim}(${res.design_action.bytes} bytes)${p.reset}`
          : `${p.dim}${res.design_action.status}${p.reset}`;
    lines.push(`    ${p.green}✓${p.reset} ${p.bold}${'DESIGN.md'.padEnd(14)}${p.reset}${label}`);
  } else if (res.design_detected) {
    lines.push(
      `    ${p.green}✓${p.reset} ${p.bold}${'DESIGN.md'.padEnd(14)}${p.reset}detected ${p.dim}— visual tokens, typography & layout${p.reset}`
    );
  } else {
    lines.push(
      `    ${p.dim}○${p.reset} ${'DESIGN.md'.padEnd(14)}${p.dim}not found — run "npx getbrandon install --scan" to generate from repo${p.reset}`
    );
  }

  if (res.rules_action) {
    const modeNote =
      res.rules_action.mode === 'policy'
        ? 'compact QA policy layer'
        : 'full design & QA contract';
    const statusText =
      res.rules_action.status === 'would_create'
        ? `${p.cobalt}would create${p.reset} ${p.dim}(${modeNote})${p.reset}`
        : res.rules_action.status === 'created'
          ? `${p.green}created${p.reset} ${p.dim}(${modeNote}, ${res.rules_action.bytes} bytes)${p.reset}`
          : `${p.dim}${res.rules_action.status}${p.reset}`;
    lines.push(`    ${p.green}✓${p.reset} ${p.bold}${res.rules_action.path.padEnd(14)}${p.reset}${statusText}`);
  } else if (res.policy_detected) {
    lines.push(
      `    ${p.green}✓${p.reset} ${p.bold}${res.policy_detected.padEnd(14)}${p.reset}detected ${p.dim}— QA policy, MUST/NEVER rules & exceptions${p.reset}`
    );
  } else {
    lines.push(
      `    ${p.dim}○${p.reset} ${'brandon.md'.padEnd(14)}${p.dim}not set — QA policy, MUST/NEVER constraints & intentional exceptions${p.reset}`
    );
  }

  if (!res.policy_detected && !res.rules_action) {
    lines.push(
      '',
      ...renderCallout(
        'Why DESIGN.md + brandon.md?',
        'DESIGN.md describes how your product looks (tokens, fonts, surfaces). brandon.md layers Brandon QA policy on top (score threshold, MUST/NEVER guardrails, and intentional exceptions). When both exist, Brandon enforces them together automatically.',
        { palette: p, tone: 'cobalt', width }
      )
    );
  }

  // Vision API Key status (safe & masked — zero shell history `export` advice)
  if (authStatus) {
    lines.push('', renderSectionHeading('Vision API Key', '(optional BYOK)', { palette: p }));
    const active = authStatus.providers.filter((item) => item.configured);
    if (active.length > 0) {
      for (const item of active) {
        lines.push(
          `    ${p.green}✓${p.reset} ${p.bold}${item.provider.padEnd(12)}${p.reset}${item.masked}  ${p.dim}(${formatSourceLabel(item.source)})${p.reset}`
        );
      }
    } else {
      lines.push(
        `    ${p.dim}○ None configured yet — Launch Gates are free; full visual audit uses your BYOK key.${p.reset}`
      );
      lines.push(
        `      ${p.dim}Save securely (chmod 600, never in shell history):${p.reset} ${p.bold}npx getbrandon auth${p.reset}`
      );
    }
  }

  const nextSteps = [];
  if (dryRun) {
    nextSteps.push({
      command: 'npx getbrandon install',
      note: 'run interactive setup (or add --yes to apply immediately)',
    });
    if (!authStatus || authStatus.configured_count === 0) {
      nextSteps.push({
        command: 'npx getbrandon auth',
        note: 'save a BYOK key safely (never in shell history)',
      });
    }
    nextSteps.push({
      command: 'npx getbrandon gates https://yoursite.com',
      note: 'run free deterministic Launch Gates',
    });
  } else {
    nextSteps.push('Reload your coding agent so it picks up the "brandon" MCP server.');
    if (!authStatus || authStatus.configured_count === 0) {
      nextSteps.push({
        command: 'npx getbrandon auth',
        note: 'save a BYOK key safely (chmod 600, never in shell history)',
      });
    }
    nextSteps.push({
      command: 'npx getbrandon gates https://yoursite.com',
      note: 'run free deterministic Launch Gates',
    });
    nextSteps.push({
      command: 'npx getbrandon audit https://yoursite.com',
      note: 'run full visual & design-contract audit',
    });
  }

  lines.push('', ...renderNextSteps(nextSteps, { palette: p }), '');
  return `${lines.join('\n')}\n`;
}

function formatAuthStatusHuman(status, { stream = process.stdout, env = process.env } = {}) {
  const p = createPalette({ stream, env });
  const width = getLayoutWidth(stream);
  const badge = status.configured_count > 0 ? `${status.configured_count}/4 READY` : 'NO KEY SAVED';
  const badgeTone = status.configured_count > 0 ? 'pass' : 'warn';

  const lines = [
    ...renderHeader({
      title: 'auth',
      badge,
      badgeTone,
      palette: p,
      width,
    }),
    ...renderMetaRows(
      [
        ['Store', `${status.credentials_path} ${p.dim}(chmod 600, user-only)${p.reset}`],
        ['Lookup', `env ${p.dim}→${p.reset} .env.local ${p.dim}→${p.reset} .env ${p.dim}→${p.reset} credentials.json`],
      ],
      { palette: p }
    ),
    '',
    renderSectionHeading('Providers', '', { palette: p }),
  ];

  for (const item of status.providers) {
    if (item.configured) {
      lines.push(
        `    ${p.green}✓${p.reset} ${p.bold}${item.provider.padEnd(12)}${p.reset}${item.masked.padEnd(18)}${p.dim}${formatSourceLabel(item.source)} (${item.env_var})${p.reset}`
      );
    } else {
      lines.push(
        `    ${p.dim}○ ${item.provider.padEnd(12)}${'not configured'.padEnd(18)}${item.env_var}${p.reset}`
      );
    }
  }

  const nextSteps = [
    {
      command: 'npx getbrandon auth',
      note: 'save or update a key interactively (masked, zero shell history)',
    },
    {
      command: 'pbpaste | npx getbrandon auth --provider=openrouter --stdin',
      note: 'pipe a key directly from clipboard or 1Password',
    },
  ];
  if (status.configured_count > 0) {
    nextSteps.push({
      command: 'npx getbrandon audit https://yoursite.com',
      note: 'run a full visual & brand audit',
    });
  }

  lines.push('', ...renderNextSteps(nextSteps, { palette: p }), '');
  return `${lines.join('\n')}\n`;
}

function formatInitRulesHuman(res, { stream = process.stdout, env = process.env } = {}) {
  const p = createPalette({ stream, env });
  const width = getLayoutWidth(stream);
  const modeLabel =
    res.mode === 'policy'
      ? 'compact QA policy layer (layered on top of DESIGN.md)'
      : 'standalone design & QA contract';

  const lines = [
    ...renderHeader({
      title: 'init',
      badge: 'CREATED',
      badgeTone: 'pass',
      palette: p,
      width,
    }),
    ...renderMetaRows(
      [
        ['File', `${p.bold}${res.path}${p.reset} ${p.dim}(${res.bytes} bytes)${p.reset}`],
        ['Mode', modeLabel],
      ],
      { palette: p }
    ),
    '',
    ...renderNextSteps(
      [
        `Edit ${res.path} to customize your MUST/NEVER rules, threshold, and intentional exceptions.`,
        {
          command: 'npx getbrandon audit https://yoursite.com',
          note: 'verify your site against the contract',
        },
      ],
      { palette: p }
    ),
    '',
  ];
  return `${lines.join('\n')}\n`;
}

function isInteractiveTty({ stdin, stdout, env }) {
  return Boolean(
    stdin?.isTTY &&
      stdout?.isTTY &&
      String(env?.CI || '').toLowerCase() !== 'true' &&
      env?.CI !== '1'
  );
}

async function runAuthCommand(argv, { stdout, stderr, stdin, env }) {
  const { positionals, flags } = parseCliArgs(argv, {
    booleanFlags: new Set(['json', 'stdin']),
    valueFlags: new Set(['provider', 'cwd']),
  });
  if (flags.help) {
    stdout.write(HELP_TEXT);
    return 0;
  }

  const sub = (positionals[0] || '').toLowerCase();
  const cwd = flags.cwd ? path.resolve(flags.cwd) : process.cwd();

  if (sub === 'status') {
    const status = getAuthStatus({ env, cwd });
    stdout.write(
      flags.json ? `${JSON.stringify(status, null, 2)}\n` : formatAuthStatusHuman(status, { stream: stdout, env })
    );
    return 0;
  }

  if (sub === 'clear' || sub === 'logout') {
    const result = clearProviderKeys(flags.provider || null, { env });
    if (flags.json) {
      stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    } else {
      const p = createPalette({ stream: stdout, env });
      const width = getLayoutWidth(stdout);
      const msg =
        result.cleared.length > 0
          ? `Removed saved key(s): ${result.cleared.join(', ')}`
          : 'No saved keys found to clear.';
      stdout.write(
        `${[
          ...renderHeader({ title: 'auth', badge: 'CLEARED', badgeTone: 'cobalt', palette: p, width }),
          `  ${p.green}✓${p.reset} ${msg}`,
          `  ${p.dim}Store: ${result.path}${p.reset}`,
          '',
        ].join('\n')}\n`
      );
    }
    return 0;
  }

  if (sub && sub !== 'set' && sub !== 'login') {
    stderr.write(`Unknown auth subcommand: ${sub}\nUsage: npx getbrandon auth [status|clear] [--provider=<p>] [--stdin]\n`);
    return 2;
  }

  // Non-interactive stdin pipe mode (safe: never enters shell history)
  if (flags.stdin) {
    const provider = flags.provider ? String(flags.provider).trim().toLowerCase() : '';
    if (!provider) {
      stderr.write(
        `Error: --stdin requires --provider=<${CREDENTIAL_PROVIDERS.join('|')}>.\nExample: pbpaste | npx getbrandon auth --provider=openrouter --stdin\n`
      );
      return 2;
    }
    const rawKey = (await readStreamText(stdin)).trim();
    const saved = saveProviderKey(provider, rawKey, { env });
    if (flags.json) {
      stdout.write(`${JSON.stringify(saved, null, 2)}\n`);
    } else {
      const p = createPalette({ stream: stdout, env });
      const width = getLayoutWidth(stdout);
      stdout.write(
        `${[
          ...renderHeader({ title: 'auth', badge: 'SAVED', badgeTone: 'pass', palette: p, width }),
          ...renderMetaRows(
            [
              ['Provider', saved.provider],
              ['Key', saved.masked],
              ['Store', `${saved.path} ${p.dim}(chmod 600)${p.reset}`],
            ],
            { palette: p }
          ),
          '',
        ].join('\n')}\n`
      );
    }
    return 0;
  }

  // Interactive TTY flow
  if (!isInteractiveTty({ stdin, stdout, env })) {
    const status = getAuthStatus({ env, cwd });
    if (flags.json) {
      stdout.write(`${JSON.stringify(status, null, 2)}\n`);
      return 0;
    }
    stdout.write(formatAuthStatusHuman(status, { stream: stdout, env }));
    return 0;
  }

  const p = createPalette({ stream: stdout, env });
  const width = getLayoutWidth(stdout);
  stdout.write(
    `${renderHeader({
      title: 'auth',
      badge: 'BYOK SETUP',
      badgeTone: 'cobalt',
      palette: p,
      width,
    }).join('\n')}\n`
  );

  let provider = flags.provider ? String(flags.provider).trim().toLowerCase() : '';
  if (!provider) {
    const current = getAuthStatus({ env, cwd });
    const statusByProvider = Object.fromEntries(current.providers.map((item) => [item.provider, item]));
    provider = await promptSelect({
      question: 'Choose a vision provider to configure:',
      options: CREDENTIAL_PROVIDERS.map((id) => {
        const meta = PROVIDER_DISPLAY_META[id];
        const existing = statusByProvider[id];
        const statusNote = existing?.configured ? ` · active (${existing.masked})` : '';
        return {
          value: id,
          label: meta.name,
          hint: `${meta.hint}${statusNote}`,
        };
      }),
      defaultIndex: 0,
      stdin,
      stdout,
      env,
    });
  }

  stdout.write('\n');
  const apiKey = await promptSecret({
    label: `Paste ${PROVIDER_DISPLAY_META[provider]?.name || provider} API key`,
    hint: 'Input is masked (•), stored with chmod 600, and never written to shell history or git.',
    stdin,
    stdout,
    env,
  });

  const saved = saveProviderKey(provider, apiKey, { env });
  stdout.write(
    `\n  ${p.green}✓${p.reset} Saved ${p.bold}${saved.provider}${p.reset} key (${saved.masked}) to ${p.dim}${saved.path} (chmod 600)${p.reset}\n`
  );
  stdout.write(
    `\n${renderNextSteps(
      [
        {
          command: 'npx getbrandon audit https://yoursite.com',
          note: 'run your first full visual & brand audit',
        },
        {
          command: 'npx getbrandon auth status',
          note: 'verify configured providers anytime',
        },
      ],
      { palette: p }
    ).join('\n')}\n\n`
  );
  return 0;
}

async function runInteractiveInstallWizard({ targetDir, force, stdout, stdin, env }) {
  const p = createPalette({ stream: stdout, env });
  const width = getLayoutWidth(stdout);

  const scan = scanRepoDesignTokens(targetDir);
  const scanLine = formatScanSummary(scan);
  const layers = detectDesignLayers(targetDir);
  const detectedClients = detectProviders(targetDir);
  const authBefore = getAuthStatus({ env, cwd: targetDir });

  stdout.write(
    `${[
      ...renderHeader({
        title: 'setup wizard',
        badge: `v${PACKAGE_VERSION}`,
        badgeTone: 'cobalt',
        palette: p,
        width,
      }),
      ...renderMetaRows(
        [
          ['Workspace', path.basename(targetDir) || '.'],
          scanLine ? ['Repo scan', scanLine] : null,
        ],
        { palette: p }
      ),
      '',
    ].join('\n')}\n`
  );

  // Step 1: MCP clients
  const selectedProviders = await promptMultiSelect({
    question: 'Step 1/3 · Wire Brandon MCP into which coding agents?',
    options: SUPPORTED_PROVIDERS.map((id) => {
      const spec = PROVIDER_CONFIGS[id];
      const detected = detectedClients.includes(id);
      return {
        value: id,
        label: spec.label.split(' (')[0],
        hint: `${spec.relPath}${detected ? ' · detected' : ''}`,
        checked: detected,
      };
    }),
    stdin,
    stdout,
    env,
  });

  if (selectedProviders.length === 0) {
    stdout.write(`\n  ${p.yellow}!${p.reset} No coding agents selected — setup cancelled.\n\n`);
    return null;
  }

  stdout.write('\n');

  // Step 2: DESIGN.md + brandon.md contract
  let scanDesign = false;
  let withRules = false;
  let rulesMode = 'auto';

  if (layers.design_detected && layers.policy_detected) {
    stdout.write(
      `  ${p.green}✓${p.reset} ${p.bold}Step 2/3 · Design Contract:${p.reset} ${layers.design_detected} + ${layers.policy_detected} ${p.dim}(already layered)${p.reset}\n`
    );
  } else if (layers.design_detected) {
    stdout.write(
      `  ${p.green}✓${p.reset} Found ${p.bold}${layers.design_detected}${p.reset} ${p.dim}— Brandon enforces your visual tokens automatically.${p.reset}\n`
    );
    const addPolicy = await promptConfirm({
      question:
        'Step 2/3 · Add a compact brandon.md policy layer (QA rules, MUST/NEVER constraints & exceptions)?',
      defaultValue: true,
      stdin,
      stdout,
      env,
    });
    if (addPolicy) {
      withRules = true;
      rulesMode = 'policy';
    }
  } else {
    const scanHint = scanLine
      ? `Pre-fills ${scanLine} + compact brandon.md policy`
      : 'Scans CSS & fonts into DESIGN.md + compact brandon.md policy';
    const contractChoice = await promptSelect({
      question: 'Step 2/3 · Set up your Design Contract (DESIGN.md + brandon.md):',
      options: [
        {
          value: 'scan_both',
          label: 'Scan repo → create DESIGN.md + compact brandon.md policy (Recommended)',
          hint: scanHint,
        },
        {
          value: 'brandon_only',
          label: 'Create standalone brandon.md template only',
          hint: 'Single-file design & QA rules contract',
        },
        {
          value: 'skip',
          label: 'Skip for now',
          hint: 'Run "npx getbrandon init" anytime',
        },
      ],
      defaultIndex: 0,
      stdin,
      stdout,
      env,
    });

    if (contractChoice === 'scan_both') {
      scanDesign = true;
      withRules = true;
      rulesMode = 'policy';
    } else if (contractChoice === 'brandon_only') {
      withRules = true;
      rulesMode = 'full';
    }
  }

  stdout.write('\n');

  // Step 3: Optional BYOK Vision API Key
  if (authBefore.configured_count > 0) {
    const active = authBefore.providers
      .filter((item) => item.configured)
      .map((item) => `${item.provider} (${item.masked})`)
      .join(', ');
    stdout.write(
      `  ${p.green}✓${p.reset} ${p.bold}Step 3/3 · Vision API Key:${p.reset} ${active} ${p.dim}(ready)${p.reset}\n`
    );
  } else {
    const authChoice = await promptSelect({
      question: 'Step 3/3 · Save a Vision API key for full visual audits? (Optional BYOK)',
      options: [
        ...CREDENTIAL_PROVIDERS.map((id) => ({
          value: id,
          label: PROVIDER_DISPLAY_META[id].name,
          hint: PROVIDER_DISPLAY_META[id].hint,
        })),
        {
          value: 'skip',
          label: 'Skip for now (Launch Gates are free)',
          hint: 'Configure later via "npx getbrandon auth"',
        },
      ],
      defaultIndex: 4,
      stdin,
      stdout,
      env,
    });

    if (authChoice !== 'skip') {
      const apiKey = await promptSecret({
        label: `Paste ${PROVIDER_DISPLAY_META[authChoice].name} API key`,
        hint: 'Masked input · saved to ~/.config/getbrandon/credentials.json (chmod 600)',
        stdin,
        stdout,
        env,
      });
      if (apiKey) {
        const saved = saveProviderKey(authChoice, apiKey, { env });
        stdout.write(
          `  ${p.green}✓${p.reset} Saved ${p.bold}${saved.provider}${p.reset} (${saved.masked}) to ${p.dim}${saved.path}${p.reset}\n`
        );
      }
    }
  }

  return {
    providers: selectedProviders.join(','),
    scan_design: scanDesign,
    with_rules: withRules,
    rules_mode: rulesMode,
    force,
  };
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
    if (cmd === 'auth') {
      return await runAuthCommand(argv.slice(1), { stdout, stderr, stdin, env });
    }

    if (cmd === 'install') {
      const { flags } = parseCliArgs(argv.slice(1), {
        booleanFlags: new Set(['with-rules', 'scan', 'yes', 'force', 'dry-run', 'json']),
        valueFlags: new Set(['providers', 'dir']),
      });
      if (flags.help) {
        stdout.write(HELP_TEXT);
        return 0;
      }

      const targetDir = path.resolve(flags.dir || process.cwd());
      const shouldRunWizard =
        isInteractiveTty({ stdin, stdout, env }) &&
        !flags.json &&
        !flags['dry-run'] &&
        !flags.yes &&
        !flags.providers &&
        !flags.dir &&
        !flags['with-rules'] &&
        !flags.scan;

      let installOpts = {
        dir: flags.dir,
        providers: flags.providers,
        with_rules: Boolean(flags['with-rules']),
        scan_design: Boolean(flags.scan),
        force: Boolean(flags.force),
        dry_run: Boolean(flags['dry-run']),
      };

      if (shouldRunWizard) {
        const wizardChoice = await runInteractiveInstallWizard({
          targetDir,
          force: Boolean(flags.force),
          stdout,
          stdin,
          env,
        });
        if (!wizardChoice) return 0;
        installOpts = {
          dir: targetDir,
          ...wizardChoice,
          dry_run: false,
        };
      }

      const result = await runInstall(installOpts);
      if (flags.json) {
        stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      } else {
        const authStatus = getAuthStatus({ env, cwd: targetDir });
        stdout.write(formatInstallHuman(result, { stream: stdout, env, authStatus }));
      }
      return 0;
    }

    if (cmd === 'gates') {
      const { positionals, flags } = parseCliArgs(argv.slice(1), {
        booleanFlags: new Set(['json', 'site', 'require-webfonts']),
        valueFlags: new Set([
          'widths',
          'region',
          'rules',
          'cwd',
          'legal',
          'max-blockers',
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
          rules_path: flags.rules,
          cwd: flags.cwd,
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
          : formatGatesHuman(result, { stream: stdout, env })
      );
      return result.verdict === 'PASS' ? 0 : 1;
    }

    if (cmd === 'audit') {
      const { positionals, flags } = parseCliArgs(argv.slice(1), {
        booleanFlags: new Set(['json', 'ensemble', 'dry-run', 'site', 'require-webfonts']),
        valueFlags: new Set([
          'gate',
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
            gate_mode: flags.gate,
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
                  modelTag =
                    t.provider && t.provider !== 'openrouter'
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

      stdout.write(
        flags.json
          ? `${JSON.stringify(result, null, 2)}\n`
          : formatAuditHuman(result, { stream: stdout, env })
      );
      return result.verdict === 'PASS' ? 0 : 1;
    }

    if (cmd === 'init' || cmd === 'init-rules') {
      const { flags } = parseCliArgs(argv.slice(1), {
        booleanFlags: new Set(['overwrite', 'json']),
        valueFlags: new Set(['dir', 'mode']),
      });
      if (flags.help) {
        stdout.write(HELP_TEXT);
        return 0;
      }
      const result = await runInitRules({
        dir: flags.dir,
        mode: flags.mode,
        overwrite: Boolean(flags.overwrite),
      });
      if (flags.json) {
        stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      } else {
        stdout.write(formatInitRulesHuman(result, { stream: stdout, env }));
      }
      return 0;
    }

    stderr.write(`Unknown command: ${cmd}\nRun "npx getbrandon --help" for usage.\n`);
    return 2;
  } catch (err) {
    if (err?.code === 'BRANDON_CANCELLED') {
      stderr.write('\nCancelled.\n');
      return 130;
    }
    stderr.write(`Error: ${err?.message || String(err)}\n`);
    return 2;
  }
}
