import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_LEGAL,
  DEFAULT_MAX_BLOCKERS,
  DEFAULT_MAX_DESKTOP_FRAMES,
  DEFAULT_MAX_MOBILE_FRAMES,
  DEFAULT_MODEL,
  DEFAULT_REASONING_EFFORT,
  DEFAULT_REGION,
  DEFAULT_THRESHOLD,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_WIDTHS,
  ENSEMBLE_MODELS,
  FALLBACK_PRICING_PER_M,
  SUPPORTED_GATE_MODES,
} from './constants.mjs';
import {
  encodeImageAsDataUrl,
  inspectEvidenceDir,
  selectEvidenceImages,
  summarizeAuditForPrompt,
} from './evidence.mjs';
import { checkDeterministicBrandRules, simulateDryRunVision } from './openrouter.mjs';
import { formatPublicPath } from './paths.mjs';
import { buildBrandonCriticPrompts, parseCriticResponse } from './prompts.mjs';
import { callVisionProvider, resolveAuditTargets } from './providers.mjs';
import { discoverBrandRules, initRules } from './rules.mjs';
import {
  cleanupTempEvidenceDir,
  createTempEvidenceDir,
  runBundledAudit,
} from './runner.mjs';
import {
  assertNotSymlink,
  atomicWriteFileSync,
  resolveConfinedPath,
} from './security.mjs';
import {
  aggregateEnsembleEvaluations,
  buildAuditVerdict,
  buildBlockers,
  buildCheckedGates,
  buildLiabilitySummary,
  mapAuditGates,
  normalizeGateMode,
} from './verdict.mjs';

/**
 * Exact 3 MCP tool definitions exposed by getbrandon.
 */
export const MCP_TOOLS = [
  {
    name: 'brandon_gates',
    description:
      'Run fast, deterministic browser Launch Gates via headless Chrome with ZERO API key required, plus deterministic brand-contract checks when brandon.md or DESIGN.md is present. Checks horizontal overflow, uncaught JS exceptions, WCAG AA contrast, broken images, missing alt, unloaded webfonts, joined screen-reader words, reduced-motion and no-JS visibility, unfinished copy (Lorem ipsum, TODO, href="#"), and explicit NEVER font/hex/shadow/glass/pill/gradient rules. Works on http://localhost:* and https://*.',
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'Target http:// or https:// URL to check (e.g. http://localhost:3000).',
        },
        rules_path: {
          type: 'string',
          description:
            'Optional explicit path to a brandon.md or DESIGN.md file for deterministic NEVER font/hex/shadow/glass/pill/gradient checks. When omitted, auto-discovers ./brandon.md, ./.brandon/rules.md, or ./DESIGN.md relative to cwd.',
        },
        cwd: {
          type: 'string',
          description: 'Working directory for rules auto-discovery (defaults to server cwd).',
        },
        widths: {
          type: 'array',
          items: { type: 'integer', minimum: 240, maximum: 4096 },
          description: 'Viewport widths in pixels (default: [1440, 390]).',
        },
        region: {
          type: 'string',
          enum: ['eu', 'none'],
          description: 'Privacy consent region mode for --site checks (default: "eu").',
        },
        site: {
          type: 'boolean',
          description: 'Also run site-wide gates: 404 status, privacy/imprint, robots.txt, sitemap, og:image, and pre-consent trackers (default: false).',
        },
        legal: {
          type: 'string',
          enum: ['auto', 'de', 'none'],
          description: 'Legal page requirement when site=true (default: "auto").',
        },
        require_webfonts: {
          type: 'boolean',
          description: 'Fail if no custom webfont loads (default: false).',
        },
        max_blockers: {
          type: 'integer',
          minimum: 1,
          maximum: 20,
          description: 'Maximum blockers to return (default: 5).',
        },
        timeout_ms: {
          type: 'integer',
          minimum: 2000,
          maximum: 120000,
          description: 'Per-navigation timeout in milliseconds (default: 25000).',
        },
      },
      required: ['url'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'brandon_audit',
    description:
      'Run a full Brandon acceptance audit: headless Chrome launch gates + desktop/mobile scroll filmstrips + deterministic and vision-checked team brandon.md / DESIGN.md rule enforcement + calibrated Awwwards-jury vision critic (BYOK via ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY, or OPENROUTER_API_KEY). Separates blocking failures (blockers) from optional craft advice (advisory_notes). Default gate_mode "ship" blocks on failed gates, critical brand rules, and critical visual defects while reporting score & craft polish as advisory; pass gate_mode "award" (or an explicit threshold) to also gate on the calibrated score.',
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'Target http:// or https:// URL to audit.',
        },
        rules_path: {
          type: 'string',
          description:
            'Optional explicit path to a team brand/design-system rules file (brandon.md or full DESIGN.md from Refero.design, Google Stitch, awesome-design-md, or custom specs; 32k-char budget with smart section preservation). When omitted, auto-discovers ./brandon.md, ./.brandon/rules.md, or ./DESIGN.md relative to cwd.',
        },
        cwd: {
          type: 'string',
          description: 'Working directory for rules auto-discovery and relative paths (defaults to server cwd).',
        },
        gate_mode: {
          type: 'string',
          enum: SUPPORTED_GATE_MODES,
          description: `Verdict gating mode: "ship" (default when threshold is omitted — blocks on failed gates, critical brand rules, and critical visual defects; keeps craft score & taste notes advisory) or "award" (also fails below threshold; auto-selected when threshold is provided).`,
        },
        provider: {
          type: 'string',
          enum: ['auto', 'openrouter', 'anthropic', 'openai', 'gemini'],
          description:
            'Vision LLM provider (default: "auto", which selects from available BYOK env vars: OPENROUTER_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY, or GEMINI_API_KEY/GOOGLE_API_KEY; also respects BRANDON_PROVIDER).',
        },
        model: {
          type: 'string',
          description:
            'Model ID override (precedence: model param -> BRANDON_MODEL env -> provider default, e.g. claude-sonnet-5-5, gpt-6.2-sol, gemini-4-neon, or anthropic/claude-sonnet-5.5).',
        },
        ensemble: {
          type: 'boolean',
          description:
            'Run the calibrated multi-model ensemble (claude-sonnet-5-5, gemini-4-neon, gpt-6.2-sol) via OpenRouter OR via 2+ direct provider API keys, and average scores (default: false).',
        },
        threshold: {
          type: 'number',
          minimum: 1,
          maximum: 10,
          description: `Minimum weighted score required for PASS in award mode (default reference: ${DEFAULT_THRESHOLD}). Supplying an explicit threshold activates gate_mode="award" unless gate_mode="ship" is set.`,
        },
        max_blockers: {
          type: 'integer',
          minimum: 1,
          maximum: 20,
          description: 'Strict upper cap on returned blockers (default: 5).',
        },
        widths: {
          type: 'array',
          items: { type: 'integer', minimum: 240, maximum: 4096 },
          description: 'Viewport widths in pixels (default: [1440, 390]).',
        },
        region: {
          type: 'string',
          enum: ['eu', 'none'],
          description: 'Privacy consent region mode (default: "eu").',
        },
        site: {
          type: 'boolean',
          description: 'Include site-wide launch gates (default: false).',
        },
        legal: {
          type: 'string',
          enum: ['auto', 'de', 'none'],
          description: 'Legal page check mode when site=true (default: "auto").',
        },
        require_webfonts: {
          type: 'boolean',
          description: 'Fail if no custom webfont loads (default: false).',
        },
        max_desktop_frames: {
          type: 'integer',
          minimum: 0,
          maximum: 12,
          description: 'Max desktop scroll filmstrip frames sent to vision critic (default: 5).',
        },
        max_mobile_frames: {
          type: 'integer',
          minimum: 0,
          maximum: 8,
          description: 'Max mobile scroll filmstrip frames sent to vision critic (default: 3).',
        },
        reasoning_effort: {
          type: 'string',
          enum: ['low', 'medium', 'high', 'none'],
          description: 'Optional OpenRouter reasoning effort (default: "low"; pass "none" to disable).',
        },
        dry_run: {
          type: 'boolean',
          description:
            'Run real headless Chrome capture and gates, then simulate the vision critic locally at zero API cost (default: false).',
        },
        keep_evidence_dir: {
          type: 'string',
          description:
            'Optional directory path to preserve captured screenshots and audit.json. When omitted, temporary evidence in os.tmpdir() is automatically deleted.',
        },
        timeout_ms: {
          type: 'integer',
          minimum: 2000,
          maximum: 120000,
          description: 'Per-navigation timeout in milliseconds (default: 25000).',
        },
      },
      required: ['url'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'brandon_init_rules',
    description:
      'Scaffold a starter B2B-grade brandon.md design-system contract (<10k chars) with Enforcement Levels (MUST/NEVER, viewport and Only for: page-type scoping), Essentials, Color & Typography token tables, Layout/Surfaces/Elevation, Section Recipes (Observed/Transfer/Build/Avoid), Forbidden AI-Slop & Hard Do\'s/Don\'ts, Copy Voice, and Motion/Responsive/Unknown. Refuses to overwrite an existing file unless overwrite=true.',
    inputSchema: {
      type: 'object',
      properties: {
        dir: {
          type: 'string',
          description: 'Target directory where brandon.md will be created (defaults to cwd).',
        },
        mode: {
          type: 'string',
          enum: ['auto', 'policy', 'full'],
          description:
            'Template mode: "auto" (default — compact policy layer if DESIGN.md exists, full contract otherwise), "policy" (compact policy & exceptions layer), or "full" (standalone design & QA contract).',
        },
        overwrite: {
          type: 'boolean',
          description: 'Allow replacing an existing brandon.md (default: false).',
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
];

const MCP_RULES_EXTENSIONS = ['.md', '.markdown'];

function resolveMcpWorkspaceRoot(ctx = {}) {
  if (!ctx?.mcpMode) return null;
  return path.resolve(
    String(ctx.workspaceRoot || process.env.BRANDON_WORKSPACE_ROOT || process.cwd())
  );
}

function assertChromePathAllowed(chromePath, ctx = {}) {
  if (ctx?.mcpMode && chromePath !== undefined && chromePath !== null && String(chromePath).trim() !== '') {
    const err = new Error(
      'chrome_path cannot be supplied via MCP tool calls. Set CHROME_PATH in the server environment or pass --chrome-path from the CLI.'
    );
    err.code = 'CHROME_PATH_DISALLOWED';
    throw err;
  }
}

function resolveToolWorkingDir(rawDir, ctx = {}) {
  const workspaceRoot = resolveMcpWorkspaceRoot(ctx);
  if (!workspaceRoot) {
    return path.resolve(String(rawDir || process.cwd()));
  }
  const requested = rawDir && String(rawDir).trim() ? String(rawDir).trim() : workspaceRoot;
  return resolveConfinedPath(requested, {
    rootDir: workspaceRoot,
    baseDir: workspaceRoot,
    label: 'cwd',
  });
}

function persistStagedEvidence(stagingDir, destDir, persistedReport) {
  assertNotSymlink(destDir, 'keep_evidence_dir');
  fs.mkdirSync(destDir, { recursive: true });
  const entries = fs.readdirSync(stagingDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || entry.isSymbolicLink()) continue;
    const srcPath = path.join(stagingDir, entry.name);
    const dstPath = path.join(destDir, entry.name);
    assertNotSymlink(dstPath, `evidence file (${entry.name})`);
    const data = fs.readFileSync(srcPath);
    atomicWriteFileSync(dstPath, data);
  }
  const auditJsonPath = path.join(destDir, 'audit.json');
  assertNotSymlink(auditJsonPath, 'audit.json');
  atomicWriteFileSync(auditJsonPath, JSON.stringify(persistedReport, null, 2));
}

export async function runInitRules(args = {}, ctx = {}) {
  const workspaceRoot = resolveMcpWorkspaceRoot(ctx);
  const targetDir = workspaceRoot
    ? resolveConfinedPath(args.dir || workspaceRoot, {
        rootDir: workspaceRoot,
        baseDir: workspaceRoot,
        label: 'dir',
      })
    : args.dir || process.cwd();
  return initRules({
    dir: targetDir,
    overwrite: Boolean(args.overwrite),
    cwd: workspaceRoot || process.cwd(),
    mode: args.mode,
    workspaceRoot,
  });
}

function mergeBrandViolations(deterministic = [], modelViolations = []) {
  const merged = [];
  const seen = new Set();
  for (const v of [...deterministic, ...modelViolations]) {
    if (!v || typeof v !== 'object') continue;
    const key = `${String(v.rule || '').toLowerCase().trim()}|${String(v.observation || '')
      .toLowerCase()
      .trim()
      .slice(0, 90)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(v);
  }
  return merged;
}

function formatRulesAppliedMeta(brandRules, cwd) {
  return {
    active: Boolean(brandRules?.active),
    source: brandRules?.source || 'none',
    path: brandRules?.path ? formatPublicPath(brandRules.path, { cwd }) : null,
    files:
      Array.isArray(brandRules?.paths) && brandRules.paths.length > 0
        ? brandRules.paths.map((p) => formatPublicPath(p, { cwd }))
        : brandRules?.path
          ? [formatPublicPath(brandRules.path, { cwd })]
          : [],
    layered: Boolean(brandRules?.layered),
  };
}

export async function runGates(args = {}, ctx = {}) {
  assertChromePathAllowed(args.chrome_path, ctx);
  const workspaceRoot = resolveMcpWorkspaceRoot(ctx);
  const cwd = resolveToolWorkingDir(args.cwd, ctx);
  const maxBlockers = Number.isFinite(Number(args.max_blockers))
    ? Math.max(1, Math.min(20, Math.round(Number(args.max_blockers))))
    : DEFAULT_MAX_BLOCKERS;

  const legal = args.legal ?? DEFAULT_LEGAL;
  const region = args.region ?? DEFAULT_REGION;
  const requireWebfonts = Boolean(args.require_webfonts);

  // Discover brand rules before launching Chrome so an explicit missing rules_path fails fast
  const brandRules = discoverBrandRules({
    rulesPath: args.rules_path || null,
    cwd,
    workspaceRoot,
    requireExtensions: workspaceRoot ? MCP_RULES_EXTENSIONS : null,
  });

  const { report, durationMs, widths } = await runBundledAudit({
    url: args.url,
    widths: args.widths ?? DEFAULT_WIDTHS,
    region,
    site: Boolean(args.site),
    legal,
    requireWebfonts,
    evidenceDir: null,
    timeoutMs: args.timeout_ms ?? DEFAULT_TIMEOUT_MS,
    chromePath: ctx?.mcpMode ? null : (args.chrome_path ?? null),
  });

  const gatesFailed = mapAuditGates(report);
  const { gates_checked: gatesChecked, gates_summary: gatesSummary } = buildCheckedGates(report, {
    legal,
    region,
    requireWebfonts,
  });
  const primaryScreen = `w${widths[0] || DEFAULT_WIDTHS[0]}-top.jpg`;
  const brandViolations = checkDeterministicBrandRules(brandRules, report, primaryScreen);
  const verdict = gatesFailed.length === 0 && brandViolations.length === 0 ? 'PASS' : 'FIX';
  const blockers =
    verdict === 'FIX'
      ? buildBlockers({ gatesFailed, brandViolations, maxBlockers })
      : [];

  const wpo = report.dev?.wpo || {};
  const markup = report.dev?.markup || {};

  return {
    verdict,
    url: report.url,
    scope: report.scope,
    status: report.status,
    capture_status: report.captureStatus || 'ok',
    capture_issues: Array.isArray(report.captureIssues) ? report.captureIssues : [],
    widths,
    gates_checked: gatesChecked,
    gates_summary: gatesSummary,
    gates_failed: gatesFailed,
    brand_violations: brandViolations,
    rules_applied: formatRulesAppliedMeta(brandRules, cwd),
    blockers,
    liability_summary: buildLiabilitySummary({ gatesFailed, blockers }),
    anti_slop_2026: report.fingerprint?.antiSlop2026 ?? null,
    defects_count: Array.isArray(report.defects) ? report.defects.length : 0,
    defects_sample: (report.defects || []).slice(0, 12),
    metrics: {
      doc_lang: report.docLang || '',
      h1_to_body_ratio: report.h1ToBodyRatioDesktop ?? 0,
      has_skip_link: Boolean(report.hasSkipLink),
      loaded_fonts: report.loadedFonts || [],
      unloaded_webfonts: report.unloadedWebFonts || [],
      lcp_ms: wpo.lcp ?? null,
      cls: wpo.clsSession ?? null,
      tbt_ms: wpo.tbt ?? null,
      initial_kb: wpo.network?.initialKB ?? null,
      console_errors: markup.consoleErrors ?? 0,
      pending_assets: report.pendingAssetCount ?? 0,
    },
    warnings: report.warnings || [],
    loop_guidance:
      verdict === 'PASS'
        ? 'All deterministic Launch Gates passed. Run brandon_audit for calibrated visual and brand-rule evaluation.'
        : `FIX required. Resolve ONLY the ${blockers.length} blocking issue(s) listed in blockers and re-run brandon_gates (at most 2 fix iterations).`,
    duration_ms: durationMs,
  };
}

export function resolveModelsForAudit({ model, ensemble, env = process.env } = {}) {
  if (ensemble) return [...ENSEMBLE_MODELS];
  const explicit = typeof model === 'string' && model.trim() ? model.trim() : null;
  const fromEnv =
    typeof env?.BRANDON_MODEL === 'string' && env.BRANDON_MODEL.trim()
      ? env.BRANDON_MODEL.trim()
      : null;
  return [explicit || fromEnv || DEFAULT_MODEL];
}

export async function runAudit(
  args = {},
  {
    env = process.env,
    fetchImpl = globalThis.fetch,
    onProgress = null,
    mcpMode = false,
    workspaceRoot: explicitWorkspaceRoot = null,
  } = {}
) {
  const ctx = { mcpMode, workspaceRoot: explicitWorkspaceRoot };
  assertChromePathAllowed(args.chrome_path, ctx);
  const workspaceRoot = resolveMcpWorkspaceRoot(ctx);
  const cwd = resolveToolWorkingDir(args.cwd, ctx);
  const dryRun = Boolean(args.dry_run);
  const ensemble = Boolean(args.ensemble);
  const explicitThreshold =
    args.threshold !== undefined &&
    args.threshold !== null &&
    args.threshold !== '' &&
    Number.isFinite(Number(args.threshold))
      ? Number(args.threshold)
      : undefined;
  // Validate gate_mode before launching Chrome so invalid CLI flags fail fast
  const gateMode = normalizeGateMode(args.gate_mode, explicitThreshold);
  const maxBlockers = Number.isFinite(Number(args.max_blockers))
    ? Math.max(1, Math.min(20, Math.round(Number(args.max_blockers))))
    : DEFAULT_MAX_BLOCKERS;
  const maxDesktopFrames = Number.isFinite(Number(args.max_desktop_frames))
    ? Math.max(0, Math.round(Number(args.max_desktop_frames)))
    : DEFAULT_MAX_DESKTOP_FRAMES;
  const maxMobileFrames = Number.isFinite(Number(args.max_mobile_frames))
    ? Math.max(0, Math.round(Number(args.max_mobile_frames)))
    : DEFAULT_MAX_MOBILE_FRAMES;

  const reasoningEffortRaw = args.reasoning_effort ?? DEFAULT_REASONING_EFFORT;
  const reasoningEffort =
    reasoningEffortRaw && String(reasoningEffortRaw).toLowerCase() !== 'none'
      ? String(reasoningEffortRaw)
      : null;

  // Discover or load team brand rules before launching Chrome so invalid explicit paths fail fast
  const brandRules = discoverBrandRules({
    rulesPath: args.rules_path || null,
    cwd,
    workspaceRoot,
    requireExtensions: workspaceRoot ? MCP_RULES_EXTENSIONS : null,
  });

  // Resolve provider(s), model(s), and BYOK API key(s) BEFORE launching Chrome so misconfigurations fail fast
  const targets = resolveAuditTargets({
    provider: args.provider,
    model: args.model,
    ensemble,
    dryRun,
    env,
    cwd,
  });

  const keepEvidencePath =
    typeof args.keep_evidence_dir === 'string' && args.keep_evidence_dir.trim()
      ? workspaceRoot
        ? resolveConfinedPath(args.keep_evidence_dir.trim(), {
            rootDir: workspaceRoot,
            baseDir: cwd,
            label: 'keep_evidence_dir',
          })
        : path.isAbsolute(args.keep_evidence_dir.trim())
          ? path.resolve(args.keep_evidence_dir.trim())
          : path.resolve(cwd, args.keep_evidence_dir.trim())
      : null;
  if (keepEvidencePath) {
    assertNotSymlink(keepEvidencePath, 'keep_evidence_dir');
  }

  // Always capture into an isolated temporary staging dir so pre-existing files in
  // keep_evidence_dir can never be read or exfiltrated to a vision provider.
  const stagingDir = createTempEvidenceDir('brandon-mcp-');

  const startedAt = Date.now();
  const warnings = [];
  const legal = args.legal ?? DEFAULT_LEGAL;
  const region = args.region ?? DEFAULT_REGION;
  const requireWebfonts = Boolean(args.require_webfonts);

  try {
    onProgress?.({
      stage: 'capture',
      widths: args.widths ?? DEFAULT_WIDTHS,
      site: Boolean(args.site),
    });

    const { report: auditReport } = await runBundledAudit({
      url: args.url,
      widths: args.widths ?? DEFAULT_WIDTHS,
      region,
      site: Boolean(args.site),
      legal,
      requireWebfonts,
      evidenceDir: stagingDir,
      timeoutMs: args.timeout_ms ?? DEFAULT_TIMEOUT_MS,
      chromePath: mcpMode ? null : (args.chrome_path ?? null),
    });

    if (keepEvidencePath) {
      const publicEvidenceDir = formatPublicPath(keepEvidencePath, { cwd });
      const persistedReport =
        auditReport?.evidence && typeof auditReport.evidence === 'object'
          ? {
              ...auditReport,
              evidence: {
                ...auditReport.evidence,
                dir: publicEvidenceDir,
              },
            }
          : auditReport;
      persistStagedEvidence(stagingDir, keepEvidencePath, persistedReport);
    }

    const inspected = inspectEvidenceDir(stagingDir, auditReport);
    const selectedImages = selectEvidenceImages(inspected, {
      maxDesktopFrames,
      maxMobileFrames,
    });

    if (selectedImages.length === 0) {
      throw new Error(
        `No screenshots were captured for ${auditReport.url}. Confirm the page renders cleanly in headless Chrome.`
      );
    }

    const encodedImages = selectedImages.map((img) => ({
      ...img,
      dataUrl: encodeImageAsDataUrl(img.absPath),
    }));
    const allowedFilenames = encodedImages.map((i) => i.filename);
    const auditSummary = summarizeAuditForPrompt(auditReport, { redactUrl: true });
    const { system, userText } = buildBrandonCriticPrompts({
      images: encodedImages,
      auditSummary,
      brandRules,
    });

    onProgress?.({
      stage: 'critic',
      models: targets.map((t) => t.model),
      targets: targets.map((t) => ({ provider: t.provider, model: t.model })),
      dryRun,
    });

    const calls = await Promise.allSettled(
      targets.map(async (target) => {
        const callModel = (extraText = '') =>
          dryRun
            ? simulateDryRunVision({
                model: target.model,
                encodedImages,
                auditSummary,
                brandRules,
                system,
                userText,
                fallbackPricing: FALLBACK_PRICING_PER_M,
              })
            : callVisionProvider({
                provider: target.provider,
                model: target.model,
                system,
                userText: userText + extraText,
                encodedImages,
                reasoningEffort,
                fallbackPricing: FALLBACK_PRICING_PER_M,
                env,
                cwd,
                fetchImpl,
              });
        let res = await callModel();
        let parsed;
        try {
          parsed = parseCriticResponse(res.rawText, allowedFilenames, { auditSummary });
        } catch (err) {
          if (dryRun) throw err;
          // One structured retry when a model returns malformed or truncated JSON.
          const retry = await callModel(
            `\n\nYour previous answer was not valid JSON (${err.message}). Return ONLY one complete, valid JSON object matching the schema: no prose, no markdown fences, no comments, no trailing commas.`
          );
          parsed = parseCriticResponse(retry.rawText, allowedFilenames, { auditSummary });
          res = { ...retry, usage: mergeUsage(res.usage, retry.usage) };
        }
        return { provider: target.provider, modelId: target.model, res, parsed };
      })
    );

    const successes = [];
    const failures = [];
    for (let i = 0; i < calls.length; i++) {
      const outcome = calls[i];
      if (outcome.status === 'fulfilled') {
        successes.push(outcome.value);
      } else {
        failures.push({
          provider: targets[i].provider,
          modelId: targets[i].model,
          reason: outcome.reason?.message || String(outcome.reason),
        });
      }
    }

    if (successes.length === 0) {
      const details = failures.map((f) => `${f.provider}/${f.modelId}: ${f.reason}`).join('; ');
      throw new Error(`Vision critic evaluation failed: ${details}`);
    }

    if (failures.length > 0) {
      for (const f of failures) {
        warnings.push(
          `Ensemble model ${f.provider}/${f.modelId} failed and was excluded: ${f.reason}`
        );
      }
    }

    const aggregated = aggregateEnsembleEvaluations(successes.map((s) => s.parsed));
    const deterministicBrandViolations = checkDeterministicBrandRules(
      brandRules,
      auditSummary,
      allowedFilenames[0] || 'w1440-top.jpg'
    );
    const evaluation = {
      ...aggregated,
      brand_violations: mergeBrandViolations(
        deterministicBrandViolations,
        aggregated.brand_violations || []
      ),
    };

    let promptTokens = 0;
    let completionTokens = 0;
    let totalCostUsd = 0;
    let hasKnownCost = false;
    for (const s of successes) {
      promptTokens += s.res.usage.promptTokens || 0;
      completionTokens += s.res.usage.completionTokens || 0;
      if (s.res.usage.costUsd !== null && Number.isFinite(s.res.usage.costUsd)) {
        totalCostUsd += s.res.usage.costUsd;
        hasKnownCost = true;
      }
    }

    const providersUsed = [...new Set(successes.map((s) => s.provider))];

    const usage = {
      providers: providersUsed,
      models: successes.map((s) => s.modelId),
      per_model: successes.map((s) => ({
        provider: s.provider,
        model: s.modelId,
        score: s.parsed.overall_score,
        art_direction_band: s.parsed.art_direction_band ?? null,
        band_adjustment: s.parsed.band_adjustment ?? 0,
        art_direction_markers: s.parsed.art_direction_markers ?? null,
      })),
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      cost_usd: hasKnownCost ? Number(totalCostUsd.toFixed(6)) : null,
      latency_ms: Date.now() - startedAt,
    };

    const evidenceMeta = {
      kept: Boolean(keepEvidencePath),
      dir: keepEvidencePath ? formatPublicPath(keepEvidencePath, { cwd }) : null,
      frames_analyzed: allowedFilenames,
    };

    return buildAuditVerdict({
      url: auditReport.url,
      auditReport,
      evaluation,
      brandRules,
      cwd,
      threshold: explicitThreshold,
      gateMode,
      maxBlockers,
      usage,
      evidence: evidenceMeta,
      dryRun,
      warnings,
      gateOptions: { legal, region, requireWebfonts },
    });
  } finally {
    cleanupTempEvidenceDir(stagingDir);
  }
}

export async function dispatchToolCall(name, args = {}, ctx = {}) {
  switch (name) {
    case 'brandon_gates':
      return await runGates(args, ctx);
    case 'brandon_audit':
      return await runAudit(args, ctx);
    case 'brandon_init_rules':
      return await runInitRules(args, ctx);
    default: {
      const err = new Error(`Unknown tool: ${name}`);
      err.code = 'UNKNOWN_TOOL';
      throw err;
    }
  }
}

function mergeUsage(a = {}, b = {}) {
  const sum = (x, y) => (Number(x) || 0) + (Number(y) || 0);
  const cost =
    Number.isFinite(a?.costUsd) || Number.isFinite(b?.costUsd)
      ? sum(a?.costUsd, b?.costUsd)
      : null;
  return {
    ...b,
    promptTokens: sum(a?.promptTokens, b?.promptTokens),
    completionTokens: sum(a?.completionTokens, b?.completionTokens),
    costUsd: cost,
  };
}
