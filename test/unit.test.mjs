import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { AUDIT_SCRIPT_PATH, DIRECTIONS_PATH, MAX_RULES_CHARS } from '../src/constants.mjs';
import {
  clearProviderKeys,
  getAuthStatus,
  maskApiKey,
  resolveProviderCredential,
  saveProviderKey,
} from '../src/credentials.mjs';
import { inspectEvidenceDir, selectEvidenceImages, summarizeAuditForPrompt } from '../src/evidence.mjs';
import { callOpenRouterVision, checkDeterministicBrandRules, estimateCostUsd, isUnexpandedEnvPlaceholder } from '../src/openrouter.mjs';
import { formatPublicPath } from '../src/paths.mjs';
import { buildBrandonCriticPrompts, parseCriticResponse } from '../src/prompts.mjs';
import {
  callVisionProvider,
  detectAvailableProviders,
  normalizeModelForProvider,
  normalizeProviderName,
  resolveAuditTargets,
} from '../src/providers.mjs';
import {
  BRANDON_POLICY_TEMPLATE,
  BRANDON_RULES_TEMPLATE,
  discoverBrandRules,
  initRules,
  normalizeInitMode,
  truncateRulesSmart,
} from '../src/rules.mjs';
import { formatNavigationError } from '../src/runner.mjs';
import { formatScanSummary, generateScannedDesignMd, scanRepoDesignTokens } from '../src/scanner.mjs';
import { handleJsonRpcMessage } from '../src/mcp-server.mjs';
import { MCP_TOOLS } from '../src/tools.mjs';
import { renderCallout, stripAnsi, visibleLength, wrapLines } from '../src/ui.mjs';
import {
  GATE_IMPACT_MAP,
  aggregateEnsembleEvaluations,
  buildAuditVerdict,
  buildBlockers,
  buildCheckedGates,
  buildLiabilitySummary,
  getGateImpact,
  mapAuditGates,
  normalizeGateMode,
} from '../src/verdict.mjs';

test('bundled assets resolve locally with zero parent-directory references', () => {
  const auditSource = fs.readFileSync(AUDIT_SCRIPT_PATH, 'utf8');
  assert.ok(fs.existsSync(DIRECTIONS_PATH), 'bundled directions.md must exist');
  const directionsDecl = auditSource.match(/const DIRECTIONS_MD\s*=\s*([^\n;]+)/);
  assert.ok(directionsDecl, 'audit.mjs must declare DIRECTIONS_MD');
  assert.equal(directionsDecl[1].includes('..'), false, 'DIRECTIONS_MD must not traverse outside assets/');
  assert.ok(auditSource.includes('./directions.md'), 'audit.mjs must resolve local ./directions.md');
});

test('buildBlockers prioritizes gates -> brand_rules -> visual defects and strictly caps at maxBlockers', () => {
  const gatesFailed = [
    { id: 'hscroll', scope: 'page', severity: 'critical', screen: 'w390-top.jpg', defect: 'Horizontal overflow 240px', fix: 'Fix overflow' },
    { id: 'contrast', scope: 'page', severity: 'critical', screen: 'w1440-top.jpg', defect: 'Low contrast 1.5:1', fix: 'Raise contrast' },
  ];
  const brandViolations = [
    { severity: 'minor', rule: 'PREFER tight headings', screen: 'w1440-top.jpg', observation: 'Wide tracking', fix: 'Tighten letter-spacing' },
    { severity: 'critical', rule: 'NEVER neon cyan', screen: 'w1440-top.jpg', observation: 'Neon cyan CTA', fix: 'Use #111111' },
  ];
  const visualDefects = [
    { rank: 1, severity: 'major', pillar: 'design', screen: 'w1440-top.jpg', defect: 'Defect A', fix: 'Fix A' },
    { rank: 2, severity: 'major', pillar: 'usability', screen: 'w390-top.jpg', defect: 'Defect B', fix: 'Fix B' },
    { rank: 3, severity: 'minor', pillar: 'content', screen: 'w1440-top.jpg', defect: 'Defect C', fix: 'Fix C' },
    { rank: 4, severity: 'minor', pillar: 'creativity', screen: 'w1440-top.jpg', defect: 'Defect D', fix: 'Fix D' },
  ];

  const defaultCapped = buildBlockers({ gatesFailed, brandViolations, visualDefects });
  assert.equal(defaultCapped.length, 5, 'default cap must be <= 5');
  assert.equal(defaultCapped[0].source, 'gate');
  assert.equal(defaultCapped[1].source, 'gate');
  assert.equal(defaultCapped[2].source, 'brand_rule');
  assert.equal(defaultCapped[2].severity, 'critical', 'critical brand rule must rank ahead of minor brand rule');
  assert.equal(defaultCapped[3].source, 'brand_rule');
  assert.equal(defaultCapped[4].source, 'visual');

  const tightCap = buildBlockers({ gatesFailed, brandViolations, visualDefects, maxBlockers: 3 });
  assert.equal(tightCap.length, 3);
  for (const item of tightCap) {
    assert.ok(item.severity && item.source && item.screen && item.defect && item.fix);
  }
});

test('buildAuditVerdict enforces PASS/FIX rules across gates, critical brand rules, and threshold', () => {
  const baseEval = {
    overall_score: 7.4,
    jury_band: 'Honorable Mention-ready',
    pillars: { design: 7.5, usability: 7.4, creativity: 7.2, content: 7.4 },
    dev_criteria: { functionality: 7.5, semantics: 7.5, standards: 7.5, performance: 7.5, animation_tech: 7.0, mobile: 7.5 },
    summary: 'Clean editorial layout.',
    brand_violations: [],
    top_defects: [{ rank: 1, severity: 'minor', pillar: 'creativity', screen: 'w1440-top.jpg', defect: 'Subtle polish opportunity', fix: 'Refine grid rhythm' }],
  };
  const common = {
    url: 'http://localhost:3000',
    brandRules: { active: true, source: 'auto', path: '/tmp/brandon.md' },
    usage: { models: ['anthropic/claude-sonnet-5.5'], prompt_tokens: 100, completion_tokens: 50, cost_usd: 0.01, latency_ms: 500 },
    evidence: { kept: false, dir: null, frames_analyzed: ['w1440-top.jpg'] },
  };

  // Case 1: Clean PASS
  const passRes = buildAuditVerdict({
    ...common,
    auditReport: { gates: [] },
    evaluation: baseEval,
  });
  assert.equal(passRes.verdict, 'PASS');
  assert.equal(passRes.blockers.length, 0);
  assert.match(passRes.loop_guidance, /Stop iterating/i);

  // Case 2: High score but failed launch gate => FIX
  const gateFailRes = buildAuditVerdict({
    ...common,
    auditReport: { gates: [{ id: 'hscroll', scope: 'page', message: '[390px] overflow 40px' }] },
    evaluation: { ...baseEval, overall_score: 8.2 },
  });
  assert.equal(gateFailRes.verdict, 'FIX');
  assert.equal(gateFailRes.gates_failed.length, 1);
  assert.equal(gateFailRes.blockers[0].source, 'gate');
  assert.match(gateFailRes.loop_guidance, /at most 2 fix iterations/i);

  // Case 3: High score, 0 gates, critical brand violation => FIX
  const brandFailRes = buildAuditVerdict({
    ...common,
    auditReport: { gates: [] },
    evaluation: {
      ...baseEval,
      overall_score: 8.1,
      brand_violations: [{ severity: 'critical', rule: 'NEVER cyan', screen: 'w1440-top.jpg', observation: 'Cyan hero', fix: 'Remove cyan' }],
    },
  });
  assert.equal(brandFailRes.verdict, 'FIX');
  assert.equal(brandFailRes.blockers[0].source, 'brand_rule');

  // Case 4: High score, 0 gates, minor brand violation => PASS
  const minorBrandRes = buildAuditVerdict({
    ...common,
    auditReport: { gates: [] },
    evaluation: {
      ...baseEval,
      brand_violations: [{ severity: 'minor', rule: 'PREFER short eyebrow', screen: 'w1440-top.jpg', observation: 'Slightly long eyebrow', fix: 'Shorten by 2 words' }],
    },
  });
  assert.equal(minorBrandRes.verdict, 'PASS');

  // Case 5a: Default ship mode: 0 gates, 0 critical brand rules, 0 critical visual defects, score 6.45 => PASS (score is advisory)
  const shipModeRes = buildAuditVerdict({
    ...common,
    auditReport: { gates: [] },
    evaluation: {
      ...baseEval,
      overall_score: 6.45,
      top_defects: [
        {
          rank: 1,
          severity: 'major',
          pillar: 'design',
          evidence_screen: 'w1440-top.jpg',
          defect: 'Hero display scale feels restrained',
          fix: 'Increase h1 clamp to 96px',
        },
      ],
    },
  });
  assert.equal(shipModeRes.gate_mode, 'ship');
  assert.equal(shipModeRes.verdict, 'PASS');
  assert.equal(shipModeRes.blockers.length, 0);
  assert.equal(shipModeRes.advisory_notes.length, 1);
  assert.equal(shipModeRes.advisory_notes[0].source, 'visual');

  // Case 5b: Award mode (explicit threshold or gateMode='award'): score 6.45 < 6.46 => FIX with >= 1 concrete blocker
  const awardModeRes = buildAuditVerdict({
    ...common,
    auditReport: { gates: [] },
    threshold: 6.46,
    evaluation: { ...baseEval, overall_score: 6.45, top_defects: [] },
  });
  assert.equal(awardModeRes.gate_mode, 'award');
  assert.equal(awardModeRes.verdict, 'FIX');
  assert.ok(awardModeRes.blockers.length >= 1, 'FIX verdict must never return 0 blockers');
  assert.equal(awardModeRes.blockers[0].source, 'score_gap');
});

test('v0.4.4 Block vs Advise: ship mode separates blockers from craft advice and award mode eliminates 0-blocker FIX', () => {
  assert.equal(normalizeGateMode(undefined, undefined), 'ship');
  assert.equal(normalizeGateMode(undefined, 6.46), 'award');
  assert.equal(normalizeGateMode('ship', 6.46), 'ship');
  assert.equal(normalizeGateMode('award', undefined), 'award');
  assert.throws(() => normalizeGateMode('invalid', undefined), /Unsupported gate_mode/i);

  const common = {
    url: 'http://localhost:3000',
    brandRules: { active: false, source: 'none', path: null },
    maxBlockers: 5,
    usage: { models: ['m'], cost_usd: 0.05, latency_ms: 1000 },
    evidence: { dir: null, kept: false, images: ['w1440-top.jpg'], widths: [1440] },
    dryRun: false,
  };

  // Exact Investment Memo scenario: clean commercial site (6.40, 0 gates, 0 brand violations, 0 top_defects, craft_cap)
  const commercialEval = {
    overall_score: 6.4,
    pillars: { design: 6.3, usability: 6.8, creativity: 6.1, content: 6.5 },
    summary: 'Clean commercial agency page with zero broken gates.',
    brand_violations: [],
    top_defects: [],
    art_direction_markers: { capped_by: ['synthetic_or_flat_cg'] },
  };

  // Default ship mode: PASS cleanly without blocking a commercial client deploy
  const shipPass = buildAuditVerdict({
    ...common,
    auditReport: { gates: [] },
    evaluation: commercialEval,
  });
  assert.equal(shipPass.verdict, 'PASS');
  assert.equal(shipPass.gate_mode, 'ship');
  assert.equal(shipPass.blockers.length, 0);
  assert.match(shipPass.loop_guidance, /^PASS.*ship gate/i);

  // Award mode: FIX, and MUST synthesize 1 concrete score_gap blocker citing craft_cap — NEVER "0 listed blocker(s)"
  const awardFix = buildAuditVerdict({
    ...common,
    gateMode: 'award',
    auditReport: { gates: [] },
    evaluation: commercialEval,
  });
  assert.equal(awardFix.verdict, 'FIX');
  assert.equal(awardFix.gate_mode, 'award');
  assert.equal(awardFix.blockers.length, 1);
  assert.equal(awardFix.blockers[0].source, 'score_gap');
  assert.match(awardFix.blockers[0].defect, /6\.40\/10.*6\.46/);
  assert.match(awardFix.blockers[0].defect, /synthetic_or_flat_cg/);
  assert.doesNotMatch(awardFix.loop_guidance, /\b0\s+(?:blocking|listed)/i);

  // Ship mode with 1 failed gate + 2 major visual suggestions: ONLY the gate blocks; visual suggestions stay advisory
  const shipMixed = buildAuditVerdict({
    ...common,
    auditReport: { gates: [{ id: 'hscroll', scope: 'page', message: 'Horizontal overflow at 390px: 24px' }] },
    evaluation: {
      ...commercialEval,
      top_defects: [
        { rank: 1, severity: 'major', pillar: 'design', evidence_screen: 'w1440-top.jpg', defect: 'Hero headline feels modest', fix: 'Scale up h1' },
        { rank: 2, severity: 'minor', pillar: 'content', evidence_screen: 'w1440-top.jpg', defect: 'Footer spacing slightly tight', fix: 'Add 16px margin' },
      ],
    },
  });
  assert.equal(shipMixed.verdict, 'FIX');
  assert.equal(shipMixed.blockers.length, 1);
  assert.equal(shipMixed.blockers[0].source, 'gate');
  assert.equal(shipMixed.advisory_notes.length, 2);
  assert.equal(shipMixed.advisory_notes[0].source, 'visual');

  // Ship mode with 1 critical visual defect + 1 minor visual defect: only critical defect blocks
  const shipCriticalVisual = buildAuditVerdict({
    ...common,
    auditReport: { gates: [] },
    evaluation: {
      ...commercialEval,
      top_defects: [
        { rank: 1, severity: 'critical', pillar: 'usability', evidence_screen: 'w1440-top.jpg', defect: 'CTA completely occluded by modal backdrop', fix: 'Fix z-index stacking' },
        { rank: 2, severity: 'minor', pillar: 'design', evidence_screen: 'w1440-top.jpg', defect: 'Subtle letter-spacing polish', fix: 'Tighten tracking' },
      ],
    },
  });
  assert.equal(shipCriticalVisual.verdict, 'FIX');
  assert.equal(shipCriticalVisual.blockers.length, 1);
  assert.equal(shipCriticalVisual.blockers[0].severity, 'critical');
  assert.equal(shipCriticalVisual.advisory_notes.length, 1);
  assert.equal(shipCriticalVisual.advisory_notes[0].severity, 'minor');
});

test('aggregateEnsembleEvaluations averages pillars and merges violations across 3 models', () => {
  const m1 = parseCriticResponse(
    JSON.stringify({
      pillars: { design: 7.0, usability: 7.0, creativity: 7.0, content: 7.0 },
      overall_score: 7.0,
      summary: 'Model 1 summary.',
      brand_violations: [{ severity: 'blocker', rule: 'NEVER cyan', screen: 'w1440-top.jpg', observation: 'Cyan button', fix: 'Use ink' }],
      top_defects: [{ rank: 1, severity: 'major', pillar: 'design', evidence_screen: 'w1440-top.jpg', defect: 'Crowded header', fix: 'Increase spacing' }],
    })
  );
  const m2 = parseCriticResponse(
    JSON.stringify({
      pillars: { design: 8.0, usability: 7.0, creativity: 7.0, content: 8.0 },
      overall_score: 7.5,
      summary: 'Model 2 summary.',
      brand_violations: [{ severity: 'major', rule: 'NEVER cyan', screen: 'w1440-top.jpg', observation: 'Cyan button', fix: 'Use ink' }],
      top_defects: [{ rank: 1, severity: 'major', pillar: 'design', evidence_screen: 'w1440-top.jpg', defect: 'Crowded header', fix: 'Increase spacing' }],
    })
  );
  const m3 = parseCriticResponse(
    JSON.stringify({
      pillars: { design: 7.5, usability: 7.0, creativity: 7.0, content: 7.5 },
      overall_score: 7.25,
      summary: 'Model 3 summary.',
      brand_violations: [],
      top_defects: [],
    })
  );

  const agg = aggregateEnsembleEvaluations([m1, m2, m3]);
  assert.equal(agg.pillars.design, 7.5);
  assert.equal(agg.pillars.usability, 7.0);
  assert.equal(agg.overall_score, 7.25);
  assert.equal(agg.brand_violations.length, 1);
  assert.equal(agg.brand_violations[0].severity, 'critical', 'blocker normalized to critical and preserved');
});

test('initRules and discoverBrandRules handle priority order, explicit path, and overwrite protection', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brandon-rules-test-'));
  try {
    // None present
    assert.equal(discoverBrandRules({ cwd: tmpDir }).active, false);

    // DESIGN.md fallback
    fs.writeFileSync(path.join(tmpDir, 'DESIGN.md'), '# Design fallback\n', 'utf8');
    let found = discoverBrandRules({ cwd: tmpDir });
    assert.equal(found.active, true);
    assert.equal(found.filename, 'DESIGN.md');

    // .brandon/rules.md takes priority over DESIGN.md
    fs.mkdirSync(path.join(tmpDir, '.brandon'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, '.brandon/rules.md'), '# Dot brandon rules\n', 'utf8');
    found = discoverBrandRules({ cwd: tmpDir });
    assert.equal(found.filename, '.brandon/rules.md');

    // initRules creates ./brandon.md which takes top priority
    const init1 = initRules({ dir: tmpDir });
    assert.equal(init1.created, true);
    found = discoverBrandRules({ cwd: tmpDir });
    assert.equal(found.filename, 'brandon.md');
    assert.equal(found.source, 'auto_discovered');

    // Refuses overwrite unless overwrite: true
    assert.throws(() => initRules({ dir: tmpDir }), /already exists/i);
    const init2 = initRules({ dir: tmpDir, overwrite: true });
    assert.equal(init2.created, true);

    // Explicit rules_path overrides auto-discovery and throws if missing
    const customPath = path.join(tmpDir, 'custom-rules.md');
    fs.writeFileSync(customPath, '# Custom rules\n', 'utf8');
    found = discoverBrandRules({ rulesPath: 'custom-rules.md', cwd: tmpDir });
    assert.equal(found.source, 'explicit');
    assert.equal(found.filename, 'custom-rules.md');

    assert.throws(() => discoverBrandRules({ rulesPath: 'does-not-exist.md', cwd: tmpDir }), /not found/i);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('OpenRouter client strips unsupported 400 params, computes fallback cost, and fails fast without key', async () => {
  await assert.rejects(
    () =>
      callOpenRouterVision({
        model: 'anthropic/claude-sonnet-5.5',
        system: 'sys',
        userText: 'user',
        encodedImages: [],
        env: {},
      }),
    /OPENROUTER_API_KEY/
  );

  let attempts = 0;
  const seenPayloads = [];
  const mockFetch = async (_url, opts) => {
    attempts++;
    const body = JSON.parse(opts.body);
    seenPayloads.push(body);
    if (attempts === 1) {
      return {
        ok: false,
        status: 400,
        headers: new Map(),
        text: async () => 'Provider rejected response_format json_object and reasoning',
      };
    }
    return {
      ok: true,
      status: 200,
      headers: new Map(),
      text: async () =>
        JSON.stringify({
          choices: [{ message: { content: '{"overall_score":7.5,"pillars":{"design":7.5,"usability":7.5,"creativity":7.5,"content":7.5}}' } }],
          usage: { prompt_tokens: 1000, completion_tokens: 500 },
        }),
    };
  };

  const res = await callOpenRouterVision({
    model: 'anthropic/claude-sonnet-5.5',
    system: 'sys',
    userText: 'user',
    encodedImages: [],
    reasoningEffort: 'low',
    env: { OPENROUTER_API_KEY: 'mock-openrouter-test-token' },
    fetchImpl: mockFetch,
  });

  assert.equal(attempts, 2);
  assert.ok(seenPayloads[0].response_format);
  assert.ok(seenPayloads[0].reasoning);
  assert.equal(seenPayloads[1].response_format, undefined);
  assert.equal(seenPayloads[1].reasoning, undefined);
  assert.equal(res.usage.costSource, 'estimated');
  assert.ok(res.usage.costUsd > 0);

  const native = estimateCostUsd({
    model: 'anthropic/claude-sonnet-5.5',
    promptTokens: 1000,
    completionTokens: 500,
    nativeCost: 0.012345,
  });
  assert.equal(native.costUsd, 0.012345);
  assert.equal(native.costSource, 'openrouter');
});

test('formatPublicPath and buildAuditVerdict relativize or redact local paths with zero home-dir leakage', () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brandon-path-cwd-'));
  const otherTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brandon-mcp-ev-'));
  const macUsersPrefix = path.posix.join('/', 'Users', '');
  try {
    const insideRules = path.join(workDir, '.brandon', 'rules.md');
    const insideEvidence = path.join(workDir, 'reports', 'evidence');
    const externalHomePath = path.join(os.homedir(), 'private-project', 'brandon.md');
    const syntheticUsersPath = path.posix.join('/', 'Users', 'example-dev', 'secret-repo', 'audit-evidence');

    assert.equal(formatPublicPath(insideRules, { cwd: workDir }), '.brandon/rules.md');
    assert.equal(formatPublicPath(insideEvidence, { cwd: workDir }), 'reports/evidence');
    assert.equal(formatPublicPath(otherTmpDir, { cwd: workDir }), '<temp>');
    assert.equal(
      formatPublicPath(path.join(os.tmpdir(), 'custom-evidence-dir'), { cwd: workDir }),
      '<temp>/custom-evidence-dir'
    );
    assert.equal(formatPublicPath(externalHomePath, { cwd: workDir }), 'brandon.md');
    assert.equal(formatPublicPath(syntheticUsersPath, { cwd: workDir }), 'audit-evidence');
    assert.equal(formatPublicPath(null, { cwd: workDir }), null);

    const verdict = buildAuditVerdict({
      url: 'http://localhost:3000',
      cwd: workDir,
      auditReport: { gates: [] },
      evaluation: {
        overall_score: 7.5,
        jury_band: 'Honorable Mention-ready',
        pillars: { design: 7.5, usability: 7.5, creativity: 7.5, content: 7.5 },
        dev_criteria: {},
        summary: 'Clean.',
        brand_violations: [],
        top_defects: [],
      },
      brandRules: { active: true, source: 'explicit', path: externalHomePath },
      usage: { models: ['dry-run'], prompt_tokens: 0, completion_tokens: 0, cost_usd: 0, latency_ms: 10 },
      evidence: { kept: true, dir: syntheticUsersPath, frames_analyzed: ['w1440-top.jpg'] },
    });

    assert.equal(verdict.rules_applied.path, 'brandon.md');
    assert.equal(verdict.evidence.dir, 'audit-evidence');
    const serialized = JSON.stringify(verdict);
    assert.equal(serialized.includes(os.homedir()), false, 'Serialized verdict must not contain os.homedir()');
    assert.equal(serialized.includes(macUsersPrefix), false, 'Serialized verdict must not contain host home prefix');
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
    fs.rmSync(otherTmpDir, { recursive: true, force: true });
  }
});

test('hscroll fix hint recommends layout root fixes rather than masking with overflow-x: clip', () => {
  const mapped = mapAuditGates({
    gates: [{ id: 'hscroll', scope: 'page', message: '[390px] clipped overflow past 390px' }],
  });
  assert.equal(mapped.length, 1);
  assert.match(mapped[0].fix, /min-width:\s*0/i);
  assert.match(mapped[0].fix, /max-width:\s*100%/i);
  assert.match(mapped[0].fix, /Do not mask/i);
});

test('buildBrandonCriticPrompts instructs critic to respect stated viewport scope for brand_violations and enforces Anti-Slop 2026 calibration', () => {
  const { system } = buildBrandonCriticPrompts({
    auditSummary: {},
    brandRules: {
      active: true,
      filename: 'brandon.md',
      content: '- Desktop only: Display primary nav links inline in one row.',
    },
    images: [
      { filename: 'w1440-top.jpg', role: 'desktop top' },
      { filename: 'w390-top.jpg', role: 'mobile top' },
    ],
  });
  assert.match(system, /Respect the stated viewport or breakpoint scope of each rule/i);
  assert.match(system, /desktop-only rules/i);
  assert.match(system, /w1440-\*/i);
  assert.match(system, /w390-\*/i);
  assert.match(system, /Never report a desktop-scoped rule as a violation on mobile/i);
  assert.match(system, /Anti-Slop 2026 Calibration/i);
  assert.match(system, /fingerprint\.antiSlop2026/);
  assert.match(system, /overloadedBands/);
  assert.match(system, /microTypeSteps/);
  assert.match(system, /repeatedSplitHeaders/);
  assert.match(system, /ctaPrimaryColors/);
  assert.match(system, /accentOverloadBands/);
  assert.match(system, /decorativeEmojisInUi/);
  assert.match(system, /unattributedHeroStats/);
  assert.match(system, /stripe\.com/i);
  assert.match(system, />=\s*6\.5/);
});

test('unfinished gate fix guidance covers leaked placeholders and deduplicates placeholder visual restatements', () => {
  const mapped = mapAuditGates({
    gates: [{ id: 'unfinished', scope: 'page', message: '[1440px] unfinished content: placeholders 2 ({{user_name}}, [object Object])' }],
  });
  assert.equal(mapped.length, 1);
  assert.match(mapped[0].fix, /\{\{\.\.\.\}\}/);
  assert.match(mapped[0].fix, /\[object Object\]/);
  assert.match(mapped[0].fix, /undefined\/NaN/);

  const blockers = buildBlockers({
    gatesFailed: mapped,
    visualDefects: [
      { rank: 1, severity: 'critical', pillar: 'content', screen: 'w1440-top.jpg', defect: 'Leaked template placeholder {{user_name}} in headline', fix: 'Bind real username' },
      { rank: 2, severity: 'major', pillar: 'design', screen: 'w1440-top.jpg', defect: 'Below-the-fold band mixes 7 distinct font sizes', fix: 'Consolidate scale' },
    ],
    maxBlockers: 5,
  });
  assert.equal(blockers.length, 2);
  assert.equal(blockers[0].gate_id, 'unfinished');
  assert.equal(blockers[1].source, 'visual');
  assert.match(blockers[1].defect, /7 distinct font sizes/i);
});

test('buildBlockers deduplicates visual restatements of failed gates so non-gate craft blockers stay in top 5', () => {
  const gatesFailed = [
    { id: 'contrast', scope: 'page', severity: 'critical', screen: 'w1440-top.jpg', defect: 'Low contrast 1.6:1', fix: 'Raise contrast to >= 4.5:1' },
    { id: 'hscroll', scope: 'page', severity: 'critical', screen: 'w390-top.jpg', defect: '[390px] overflow 180px', fix: 'Fix flex/grid min-width: 0' },
    { id: 'unfinished', scope: 'page', severity: 'critical', screen: 'w1440-top.jpg', defect: 'Placeholder href="#" links', fix: 'Replace placeholder links' },
  ];
  const visualDefects = [
    { rank: 1, severity: 'critical', pillar: 'usability', screen: 'w1440-top.jpg', defect: 'Light gray body copy fails WCAG AA text contrast ratio (1.6:1)', fix: 'Darken text color' },
    { rank: 2, severity: 'critical', pillar: 'usability', screen: 'w390-top.jpg', defect: 'Horizontal overflow at 390px causes sideways scroll past viewport width', fix: 'Constrain cards' },
    { rank: 3, severity: 'critical', pillar: 'content', screen: 'w1440-top.jpg', defect: 'Lorem ipsum placeholder text and dead href="#" buttons', fix: 'Write real copy' },
    { rank: 4, severity: 'major', pillar: 'design', screen: 'w1440-top.jpg', defect: 'Hand-drawn inline SVG fake dashboard mockup instead of real product UI', fix: 'Replace inline SVG with real product imagery' },
    { rank: 5, severity: 'major', pillar: 'design', screen: 'w1440-top.jpg', defect: '7 distinct font sizes above the fold and 4-line hero H1', fix: 'Consolidate to 3-4 type roles and 2-line H1' },
    { rank: 6, severity: 'minor', pillar: 'design', screen: 'w1440-top.jpg', defect: 'Weak typographic contrast between section H2 and lead copy', fix: 'Increase H2 scale' },
  ];

  const blockers = buildBlockers({ gatesFailed, brandViolations: [], visualDefects, maxBlockers: 5 });
  assert.equal(blockers.length, 5);
  assert.deepEqual(
    blockers.slice(0, 3).map((b) => b.gate_id),
    ['contrast', 'hscroll', 'unfinished']
  );
  assert.equal(blockers[3].source, 'visual');
  assert.match(blockers[3].defect, /inline SVG fake dashboard/i);
  assert.equal(blockers[4].source, 'visual');
  assert.match(blockers[4].defect, /7 distinct font sizes/i);

  const aliasBlockers = buildBlockers({
    gatesFailed: [
      { id: 'broken_img', scope: 'page', severity: 'critical', screen: 'w1440-top.jpg', defect: '2 broken images', fix: 'Fix img src' },
      { id: 'js_error', scope: 'page', severity: 'critical', screen: 'w1440-top.jpg', defect: 'Uncaught ReferenceError', fix: 'Fix JS error' },
      { id: 'contrast', scope: 'page', severity: 'critical', screen: 'w1440-top.jpg', defect: 'Contrast failure', fix: 'Fix color contrast' },
    ],
    visualDefects: [
      { rank: 1, severity: 'critical', pillar: 'dev', screen: 'w1440-top.jpg', defect: 'Broken image with naturalWidth 0 in hero', fix: 'Fix asset path' },
      { rank: 2, severity: 'critical', pillar: 'dev', screen: 'w1440-top.jpg', defect: 'Uncaught JS error logged in console', fix: 'Fix runtime bug' },
      { rank: 3, severity: 'major', pillar: 'design', screen: 'w1440-top.jpg', defect: 'Weak typographic contrast between section H2 and lead copy', fix: 'Increase H2 scale' },
    ],
    maxBlockers: 5,
  });
  assert.equal(aliasBlockers.length, 4);
  assert.equal(aliasBlockers[3].source, 'visual');
  assert.match(aliasBlockers[3].defect, /typographic contrast/i);
});

test('24k-char Refero-style DESIGN.md loads cleanly via discoverBrandRules without truncation', () => {
  assert.equal(MAX_RULES_CHARS, 32000);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brandon-design-md-24k-'));
  try {
    const sections = [
      '# Acme Refero DESIGN.md\n\nAuthoritative product design specification.\n',
      '## 1. Essentials\n- Lead with a single focal visual and tight 3-4 role type hierarchy.\n',
      '## 2. Colors\n| Token | Hex |\n| --- | --- |\n| bg | #FAF9F6 |\n| ink | #141413 |\n',
      '## 3. Typography\n- Display: Inter Tight 600, Body: Inter 400.\n',
      `## 4. Section Recipes\n${'- Observed / Transfer / Build / Avoid block for flagship sections.\n'.repeat(320)}`,
      '## 5. Do\'s and Don\'ts\n- NEVER: Ship fake inline SVG dashboards.\n- Do not: Use purple-cyan hero gradients.\n',
    ];
    const fullDoc = sections.join('\n\n');
    assert.ok(fullDoc.length > 21000 && fullDoc.length < 28000, `Expected ~24k fixture, got ${fullDoc.length}`);
    fs.writeFileSync(path.join(tmpDir, 'DESIGN.md'), fullDoc, 'utf8');

    const loaded = discoverBrandRules({ cwd: tmpDir });
    assert.equal(loaded.active, true);
    assert.equal(loaded.filename, 'DESIGN.md');
    assert.equal(loaded.truncated, false);
    assert.equal(loaded.content.length, fullDoc.trim().length);
    assert.match(loaded.content, /NEVER: Ship fake inline SVG dashboards/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('truncateRulesSmart preserves Essentials and trailing Do\'s and Don\'ts / NEVER rules on >32k specs', () => {
  const fillerGallery = '## 4. Component Showcase\n' + 'Card layout note and spacing rationale line.\n'.repeat(800);
  const hugeDoc = [
    '# Enterprise DESIGN.md\n\nCore specification header.\n\n```md\n## Not a real section inside code fence\n```',
    '## 1. Essentials\n- Opening stage must anchor brand and offer within 5 seconds.\n- Contrast chapter separates technical proof.',
    '## 2. Colors\n- Primary canvas #FAF9F6, Primary CTA #D9532F.',
    '## 3. Typography\n- H1 56px, Body 16px, <=5 distinct sizes per viewport.',
    fillerGallery,
    '## 5. Motion Details\n- Smooth 240ms cubic-bezier easing on drawer open.',
    '## 6. Do\'s and Don\'ts\n- NEVER: Use neon cyan buttons or fake inline SVG dashboards.\n- Do not: Repeat identical split headers across sections.',
  ].join('\n\n');

  assert.ok(hugeDoc.length > 32000, `Expected >32k fixture, got ${hugeDoc.length}`);

  const result = truncateRulesSmart(hugeDoc, MAX_RULES_CHARS);
  assert.equal(result.truncated, true);
  assert.ok(result.content.length <= MAX_RULES_CHARS, `Expected <= ${MAX_RULES_CHARS}, got ${result.content.length}`);
  assert.match(result.content, /## 1\. Essentials/);
  assert.match(result.content, /Opening stage must anchor brand/);
  assert.match(result.content, /## 6\. Do's and Don'ts/);
  assert.match(result.content, /NEVER: Use neon cyan buttons/);
  assert.match(result.content, /## 2\. Colors/);
  assert.match(result.content, /## 3\. Typography/);
  assert.match(result.content, /## Not a real section inside code fence/, 'fenced ## heading must stay inside preamble');
  assert.match(result.content, /Preserved sections:.*1\. Essentials.*6\. Do's and Don'ts/);
  assert.ok(result.preservedSections.includes('1. Essentials'));
  assert.ok(result.preservedSections.includes("6. Do's and Don'ts"));
  assert.ok(result.omittedSections.includes('4. Component Showcase'));

  // End-to-end check through discoverBrandRules
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brandon-design-md-35k-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'DESIGN.md'), hugeDoc, 'utf8');
    const loaded = discoverBrandRules({ cwd: tmpDir });
    assert.equal(loaded.truncated, true);
    assert.match(loaded.content, /NEVER: Use neon cyan buttons/);
    assert.ok(loaded.preservedSections.includes("6. Do's and Don'ts"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('buildBrandonCriticPrompts supports DESIGN.md Do/Don\'t mapping, Only for: page-type scoping, Unknown handling, and Section recipes', () => {
  const { system } = buildBrandonCriticPrompts({
    auditSummary: {},
    brandRules: {
      active: true,
      filename: 'DESIGN.md',
      content: '## Essentials\n- Clean editorial frame.\n## Do\'s and Don\'ts\n- Do not: Use neon gradients.\n- Only for: pricing pages: Show annual toggle.\n- Unknown: Dark mode tokens.',
    },
    images: [{ filename: 'w1440-top.jpg', role: 'desktop top' }],
  });

  assert.match(system, /Do not/i);
  assert.match(system, /Don't/i);
  assert.match(system, /Forbidden/i);
  assert.match(system, /Avoid:/i);
  assert.match(system, /Essentials/i);
  assert.match(system, /Only for: pricing pages/i);
  assert.match(system, /Only for: culture & recruitment pages/i);
  assert.match(system, /Page-type variants/i);
  assert.match(system, /never flag a pricing-only/i);
  assert.match(system, /marked `Unknown` as unspecified/i);
  assert.match(system, /Section recipes/i);
  assert.match(system, /`Build`/);
});

test('BRANDON_RULES_TEMPLATE stays under 10k chars and includes hybrid Refero + Brandon enforcement schema', () => {
  assert.ok(
    BRANDON_RULES_TEMPLATE.length < 10000,
    `Expected BRANDON_RULES_TEMPLATE < 10000 chars, got ${BRANDON_RULES_TEMPLATE.length}`
  );
  assert.match(BRANDON_RULES_TEMPLATE, /## Enforcement Levels/);
  assert.match(BRANDON_RULES_TEMPLATE, /## 1\. Essentials/);
  assert.match(BRANDON_RULES_TEMPLATE, /## 5\. Section Recipes/);
  assert.match(BRANDON_RULES_TEMPLATE, /\*\*Observed:\*\*/);
  assert.match(BRANDON_RULES_TEMPLATE, /\*\*Transfer:\*\*/);
  assert.match(BRANDON_RULES_TEMPLATE, /\*\*Build:\*\*/);
  assert.match(BRANDON_RULES_TEMPLATE, /\*\*Avoid:\*\*/);
  assert.match(BRANDON_RULES_TEMPLATE, /Only for:/);
  assert.match(BRANDON_RULES_TEMPLATE, /Unknown/);
  assert.match(BRANDON_RULES_TEMPLATE, /## 9\. Intentional Exceptions/);
  assert.match(BRANDON_RULES_TEMPLATE, /\*\*ALLOW:\*\*/);
  assert.match(BRANDON_RULES_TEMPLATE, /\*\*EXCEPTION:\*\*/);
  assert.match(BRANDON_RULES_TEMPLATE, /\*\*MUST:\*\*/);
  assert.match(BRANDON_RULES_TEMPLATE, /\*\*NEVER:\*\*/);
  assert.equal(BRANDON_RULES_TEMPLATE.includes('—'), false, 'template should avoid em-dashes');
});

test('Intentional Exceptions are preserved during truncation, honored in critic prompt, and skipped by deterministic parser', () => {
  const filler = '## 4. Component Showcase\n' + 'Spacing note line for layout catalog.\n'.repeat(900);
  const hugeDoc = [
    '# Brand Rules',
    '## 1. Essentials\n- Keep visual restraint.',
    filler,
    '## 9. Intentional Exceptions\n- ALLOW: Subtle ambient ASCII mark in hero background is intentional.\n- EXCEPTION: Interactive browser demo frame is intentional.',
  ].join('\n\n');
  assert.ok(hugeDoc.length > MAX_RULES_CHARS);

  const truncated = truncateRulesSmart(hugeDoc, MAX_RULES_CHARS);
  assert.equal(truncated.truncated, true);
  assert.ok(truncated.preservedSections.includes('9. Intentional Exceptions'));
  assert.match(truncated.content, /Subtle ambient ASCII mark in hero background/);

  const { system } = buildBrandonCriticPrompts({
    auditSummary: {},
    brandRules: {
      active: true,
      filename: 'brandon.md',
      content: '## Intentional Exceptions\n- ALLOW: Subtle hero ASCII mark.',
    },
    images: [{ filename: 'w1440-top.jpg', role: 'desktop_top' }],
  });
  assert.match(system, /Intentional Exceptions/);
  assert.match(system, /Creative Director sign-offs/i);
  assert.match(system, /never set negative `art_direction_markers`/i);

  // Deterministic parser: approved color before NEVER or after MUST must never trigger;
  // rules inside ## Intentional Exceptions or ALLOW/EXCEPTION lines must be skipped.
  const rulesContent = [
    '## Palette',
    '- **MUST:** Use #F7F8FA primary canvas — NEVER use #0D0A1A dark violet.',
    '- **NEVER:** Use #FF00FF neon pink (MUST use #111111 instead).',
    '## Intentional Exceptions',
    '- ALLOW: NEVER replace #F7F8FA or subtle ambient background texture.',
    '- EXCEPTION: #0D0A1A allowed inside archived historical specimen.',
  ].join('\n');

  const cleanRun = checkDeterministicBrandRules(
    { active: true, filename: 'brandon.md', content: rulesContent },
    { fingerprint: { palette: ['#F7F8FA', '#111111'] }, gates: [] },
    'w1440-top.jpg'
  );
  assert.deepEqual(cleanRun, [], 'Approved colors #F7F8FA and #111111 must not trigger false violations');

  const dirtyRun = checkDeterministicBrandRules(
    { active: true, filename: 'brandon.md', content: rulesContent },
    { fingerprint: { palette: ['#F7F8FA', '#0D0A1A', '#FF00FF'] }, gates: [] },
    'w1440-top.jpg'
  );
  assert.equal(dirtyRun.length, 2);
  assert.ok(dirtyRun.some((v) => v.observation.includes('#0D0A1A')));
  assert.ok(dirtyRun.some((v) => v.observation.includes('#FF00FF')));
});

test('selectEvidenceImages deduplicates identical scroll frames per viewport while preserving distinct scroll frames', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brandon-ev-dedupe-'));
  try {
    const topDesktop = Buffer.from('DESKTOP-TOP-FRAME-BYTES');
    const uniqueScroll1 = Buffer.from('DESKTOP-SCROLL-UNIQUE-1');
    const uniqueScroll2 = Buffer.from('DESKTOP-SCROLL-UNIQUE-2');
    const topMobile = Buffer.from('MOBILE-TOP-FRAME-BYTES');

    fs.writeFileSync(path.join(tmpDir, 'w1440-top.jpg'), topDesktop);
    // Scroll 1..2 identical to top, scroll 3 unique, scroll 4 duplicate of scroll 3, scroll 5 unique
    fs.writeFileSync(path.join(tmpDir, 'w1440-scroll-01.jpg'), topDesktop);
    fs.writeFileSync(path.join(tmpDir, 'w1440-scroll-02.jpg'), topDesktop);
    fs.writeFileSync(path.join(tmpDir, 'w1440-scroll-03.jpg'), uniqueScroll1);
    fs.writeFileSync(path.join(tmpDir, 'w1440-scroll-04.jpg'), uniqueScroll1);
    fs.writeFileSync(path.join(tmpDir, 'w1440-scroll-05.jpg'), uniqueScroll2);

    // Mobile page does not scroll at all: all scroll frames identical to w390-top
    fs.writeFileSync(path.join(tmpDir, 'w390-top.jpg'), topMobile);
    fs.writeFileSync(path.join(tmpDir, 'w390-scroll-01.jpg'), topMobile);
    fs.writeFileSync(path.join(tmpDir, 'w390-scroll-02.jpg'), topMobile);

    const inspected = inspectEvidenceDir(tmpDir);
    const selected = selectEvidenceImages(inspected);
    assert.deepEqual(
      selected.map((s) => s.filename),
      ['w1440-top.jpg', 'w390-top.jpg', 'w1440-scroll-03.jpg', 'w1440-scroll-05.jpg']
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('OpenRouter HTTP 401/403 and unreachable host errors return clean actionable messages', async () => {
  const mock401 = async () => ({
    ok: false,
    status: 401,
    headers: new Map(),
    text: async () => '{"error":{"message":"User not found.","code":401}}',
  });
  await assert.rejects(
    () =>
      callOpenRouterVision({
        model: 'anthropic/claude-sonnet-5.5',
        system: 'sys',
        userText: 'user',
        encodedImages: [],
        env: { OPENROUTER_API_KEY: 'invalid-key' },
        fetchImpl: mock401,
      }),
    /OpenRouter authentication failed \(HTTP 401\): invalid or revoked OPENROUTER_API_KEY/
  );

  const refused = formatNavigationError(
    'http://127.0.0.1:41999/',
    'file:///Users/dev/assets/audit.mjs:2579\nError: Navigation failed for http://127.0.0.1:41999/: net::ERR_CONNECTION_REFUSED'
  );
  assert.equal(refused, 'Could not connect to http://127.0.0.1:41999/ (ERR_CONNECTION_REFUSED) — is your dev server running?');
  assert.equal(refused.includes('audit.mjs'), false);

  const dnsErr = formatNavigationError('https://nope.invalid/', 'Audit error: Navigation failed for https://nope.invalid/: net::ERR_NAME_NOT_RESOLVED');
  assert.match(dnsErr, /ERR_NAME_NOT_RESOLVED/);
});

test('v1.4.0 capture_status and capture_issues propagate into prompt summary and verdict warnings', () => {
  const blockedAudit = {
    url: 'https://example.com/',
    profile: 'calibrate',
    scope: 'page',
    status: 'HARD_FAIL',
    captureStatus: 'blocked',
    captureIssues: ['Target blocked automated capture at 1440px (HTTP 403 + bot-protection interstitial); audit reflects the interstitial/error page, not the live site.'],
    gates: [],
    warnings: ['Target blocked automated capture at 1440px (HTTP 403 + bot-protection interstitial); audit reflects the interstitial/error page, not the live site.'],
    widths: [{ viewportWidth: 1440, httpStatus: 403, captureIntegrity: { botChallenge: true, botSignals: ['access_denied_text'] } }],
  };

  const summary = summarizeAuditForPrompt(blockedAudit, { redactUrl: true });
  assert.equal(summary.captureStatus, 'blocked');
  assert.equal(summary.captureIssues.length, 1);
  assert.equal(summary.widths[0].httpStatus, 403);

  const verdict = buildAuditVerdict({
    url: 'https://example.com/',
    auditReport: blockedAudit,
    brandRules: { active: false },
    evaluation: {
      overall_score: 3.49,
      pillars: { design: 3.2, usability: 4.0, creativity: 2.5, content: 4.5 },
      dev_criteria: {},
      summary: 'Blocked page.',
      brand_violations: [],
      top_defects: [],
    },
    threshold: 6.46,
    warnings: [],
  });
  assert.equal(verdict.capture_status, 'blocked');
  assert.equal(verdict.capture_issues.length, 1);
  assert.ok(verdict.warnings.some((w) => /blocked automated capture/i.test(w)));
});

test('v0.4.2 buildCheckedGates enumerates 14 page gates + 7 site gates with pass/fail/skipped states', () => {
  const report = {
    widths: [
      { viewportWidth: 1440, contrastChecked: 24, loadedFonts: ['Geist', 'Geist Mono'], usesRevealGate: true },
      { viewportWidth: 390, contrastChecked: 12, loadedFonts: ['Geist'], usesRevealGate: false },
    ],
    loadedFonts: ['Geist', 'Geist Mono'],
    dev: { accessibility: { contrastChecked: 24 } },
    gates: [
      { id: 'contrast', scope: 'page', message: 'Low contrast 2.1:1 on muted label [1440px]' },
    ],
    site: {
      notFound: { status: 404, redirectedTo: null },
      robots: { status: 200, sitemapRefs: ['https://example.com/sitemap.xml'] },
      sitemap: { ok: true, url: 'https://example.com/sitemap.xml' },
      ogImage: { url: 'https://example.com/og.png', status: 200, isImage: true },
      legal: {
        privacy: { href: 'https://example.com/privacy', status: 200 },
        imprint: null,
      },
      imprintRequired: false,
      trackersBeforeInteraction: [],
    },
  };

  const { gates_checked: checked, gates_summary: summary } = buildCheckedGates(report, {
    legal: 'auto',
    region: 'eu',
  });
  assert.equal(checked.filter((g) => g.scope === 'page').length, 14);
  assert.equal(checked.filter((g) => g.scope === 'site').length, 7);
  assert.equal(summary.passed, 19);
  assert.equal(summary.failed, 1);
  assert.equal(summary.skipped, 1);
  assert.equal(summary.total, 20);

  const byKey = Object.fromEntries(checked.map((g) => [`${g.scope}:${g.id}`, g]));
  assert.equal(byKey['page:contrast'].status, 'fail');
  assert.match(byKey['page:contrast'].detail, /2\.1:1/);
  assert.equal(byKey['page:fonts'].detail, 'Loaded: Geist, Geist Mono');
  assert.equal(byKey['site:imprint'].status, 'skipped');
  assert.equal(byKey['site:sitemap'].detail, 'Found /sitemap.xml');
  assert.equal(byKey['site:privacy'].detail, 'Reachable (/privacy)');
});

test('v0.4.2 multi-provider routing auto-detects keys, ignores ${...} templates, and supports direct multi-key ensemble', () => {
  assert.equal(isUnexpandedEnvPlaceholder('${OPENROUTER_API_KEY}'), true);
  assert.equal(isUnexpandedEnvPlaceholder('${env:ANTHROPIC_API_KEY}'), true);
  assert.equal(isUnexpandedEnvPlaceholder('sk-ant-real-key'), false);

  // Unexpanded .mcp.json placeholders must NEVER shadow a real direct key
  const envWithTemplate = {
    OPENROUTER_API_KEY: '${OPENROUTER_API_KEY}',
    ANTHROPIC_API_KEY: 'sk-ant-test',
  };
  assert.deepEqual(detectAvailableProviders({ env: envWithTemplate }), ['anthropic']);
  assert.deepEqual(resolveAuditTargets({ env: envWithTemplate }), [
    { provider: 'anthropic', model: 'claude-sonnet-5-5' },
  ]);

  // Model ID normalization between OpenRouter dot notation and Anthropic hyphen notation
  assert.equal(normalizeModelForProvider('anthropic/claude-sonnet-5.5', 'anthropic'), 'claude-sonnet-5-5');
  assert.equal(normalizeModelForProvider('claude-sonnet-5-5', 'openrouter'), 'anthropic/claude-sonnet-5.5');
  assert.equal(normalizeModelForProvider('openai/gpt-6.2-sol', 'openai'), 'gpt-6.2-sol');
  assert.equal(normalizeModelForProvider('google/gemini-4-neon', 'gemini'), 'gemini-4-neon');

  // Model auto-routing picks the right direct provider when multiple direct keys exist
  const multiDirectEnv = {
    ANTHROPIC_API_KEY: 'sk-ant-test',
    OPENAI_API_KEY: 'sk-openai-test',
    GOOGLE_API_KEY: 'AIza-test',
  };
  assert.deepEqual(resolveAuditTargets({ model: 'gpt-6.2-sol', env: multiDirectEnv }), [
    { provider: 'openai', model: 'gpt-6.2-sol' },
  ]);
  assert.deepEqual(resolveAuditTargets({ model: 'gemini-4-neon', env: multiDirectEnv }), [
    { provider: 'gemini', model: 'gemini-4-neon' },
  ]);
  // Direct multi-key --ensemble runs across all configured direct providers without OpenRouter
  assert.deepEqual(resolveAuditTargets({ ensemble: true, env: multiDirectEnv }), [
    { provider: 'anthropic', model: 'claude-sonnet-5-5' },
    { provider: 'gemini', model: 'gemini-4-neon' },
    { provider: 'openai', model: 'gpt-6.2-sol' },
  ]);

  // --ensemble with only a single direct key gives a clear actionable error
  assert.throws(
    () => resolveAuditTargets({ ensemble: true, env: { ANTHROPIC_API_KEY: 'sk-ant-test' } }),
    /at least two direct provider keys/i
  );

  // Missing all keys names all 4 supported env vars
  assert.throws(
    () => resolveAuditTargets({ env: {} }),
    /ANTHROPIC_API_KEY.*OPENAI_API_KEY.*GEMINI_API_KEY.*OPENROUTER_API_KEY/
  );
});

test('v0.4.2 direct Anthropic, OpenAI, and Gemini vision clients send native payloads, parse output, and surface auth errors', async () => {
  const sampleImage = [
    { filename: 'w1440-top.jpg', dataUrl: 'data:image/jpeg;base64,AAAA' },
  ];

  // 1. Anthropic Messages API
  let anthropicReq = null;
  const anthropicRes = await callVisionProvider({
    provider: 'anthropic',
    model: 'claude-sonnet-5-5',
    system: 'SYS',
    userText: 'USER',
    encodedImages: sampleImage,
    env: { ANTHROPIC_API_KEY: 'sk-ant-mock' },
    fetchImpl: async (url, init) => {
      anthropicReq = { url, headers: init.headers, body: JSON.parse(init.body) };
      return new Response(
        JSON.stringify({
          model: 'claude-sonnet-5-5',
          content: [{ type: 'text', text: '{"overall_score": 7.1}' }],
          usage: { input_tokens: 1200, output_tokens: 300 },
        }),
        { status: 200 }
      );
    },
  });
  assert.equal(anthropicReq.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(anthropicReq.headers['x-api-key'], 'sk-ant-mock');
  assert.equal(anthropicReq.headers['anthropic-version'], '2023-06-01');
  assert.equal(anthropicReq.body.messages[0].content[1].source.type, 'base64');
  assert.equal(anthropicRes.provider, 'anthropic');
  assert.equal(anthropicRes.rawText, '{"overall_score": 7.1}');
  assert.ok(anthropicRes.usage.costUsd > 0);

  // 2. OpenAI Chat Completions API (including max_completion_tokens -> max_tokens 400 fallback)
  const openaiBodies = [];
  const openaiRes = await callVisionProvider({
    provider: 'openai',
    model: 'gpt-6.2-sol',
    system: 'SYS',
    userText: 'USER',
    encodedImages: sampleImage,
    env: { OPENAI_API_KEY: 'sk-openai-mock' },
    fetchImpl: async (_url, init) => {
      const parsed = JSON.parse(init.body);
      openaiBodies.push(parsed);
      if (openaiBodies.length === 1) {
        return new Response(
          JSON.stringify({ error: { message: 'Unsupported parameter: max_completion_tokens' } }),
          { status: 400 }
        );
      }
      return new Response(
        JSON.stringify({
          model: 'gpt-6.2-sol',
          choices: [{ message: { content: '{"overall_score": 6.8}' } }],
          usage: { prompt_tokens: 1500, completion_tokens: 400, total_tokens: 1900 },
        }),
        { status: 200 }
      );
    },
  });
  assert.equal(openaiBodies.length, 2);
  assert.ok('max_completion_tokens' in openaiBodies[0]);
  assert.ok('max_tokens' in openaiBodies[1]);
  assert.equal(openaiRes.provider, 'openai');
  assert.equal(openaiRes.rawText, '{"overall_score": 6.8}');
  assert.ok(openaiRes.usage.costUsd > 0);

  // 3. Google Gemini generateContent API (header key, skips thought parts, counts thoughtsTokenCount)
  let geminiReq = null;
  const geminiRes = await callVisionProvider({
    provider: 'gemini',
    model: 'gemini-4-neon',
    system: 'SYS',
    userText: 'USER',
    encodedImages: sampleImage,
    env: { GOOGLE_API_KEY: 'AIza-mock-key' },
    fetchImpl: async (url, init) => {
      geminiReq = { url, headers: init.headers, body: JSON.parse(init.body) };
      return new Response(
        JSON.stringify({
          modelVersion: 'gemini-4-neon',
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: 'internal chain of thought' },
                  { text: '{"overall_score": 7.4}' },
                ],
              },
            },
          ],
          usageMetadata: {
            promptTokenCount: 1400,
            candidatesTokenCount: 250,
            thoughtsTokenCount: 150,
            totalTokenCount: 1800,
          },
        }),
        { status: 200 }
      );
    },
  });
  assert.equal(geminiReq.url.includes('AIza-mock-key'), false, 'Gemini API key must never be in URL query');
  assert.equal(geminiReq.headers['x-goog-api-key'], 'AIza-mock-key');
  assert.equal(geminiReq.body.contents[0].parts[1].inlineData.mimeType, 'image/jpeg');
  assert.equal(geminiRes.provider, 'gemini');
  assert.equal(geminiRes.rawText, '{"overall_score": 7.4}');
  assert.equal(geminiRes.usage.completionTokens, 400);
  assert.ok(geminiRes.usage.costUsd > 0);

  // 4. Clean 401 auth errors across direct providers
  await assert.rejects(
    () =>
      callVisionProvider({
        provider: 'anthropic',
        model: 'claude-sonnet-5-5',
        system: 'S',
        userText: 'U',
        encodedImages: sampleImage,
        env: { ANTHROPIC_API_KEY: 'bad' },
        fetchImpl: async () => new Response('{"error":{"message":"invalid x-api-key"}}', { status: 401 }),
      }),
    /Anthropic authentication failed \(HTTP 401\): invalid or revoked ANTHROPIC_API_KEY/
  );
  await assert.rejects(
    () =>
      callVisionProvider({
        provider: 'gemini',
        model: 'gemini-4-neon',
        system: 'S',
        userText: 'U',
        encodedImages: sampleImage,
        env: { GEMINI_API_KEY: 'bad' },
        fetchImpl: async () => new Response('{"error":{"message":"API key not valid"}}', { status: 403 }),
      }),
    /Gemini authentication failed \(HTTP 403\): invalid or revoked GEMINI_API_KEY/
  );
});

test('v0.4.3 credentials: chmod 600 persistence, .env.local > .env > credentials.json precedence, masking, and BRANDON_NO_CREDENTIALS', () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brandon-creds-unit-'));
  const credPath = path.join(workDir, 'config', 'credentials.json');
  try {
    // Save key to isolated credentials.json
    const saved = saveProviderKey('openrouter', 'sk-or-v1-supersecret9999', {
      env: { BRANDON_CREDENTIALS_PATH: credPath },
    });
    assert.equal(saved.provider, 'openrouter');
    assert.equal(saved.masked, maskApiKey('sk-or-v1-supersecret9999'));
    assert.equal(saved.masked.includes('supersecret'), false, 'masked key must never contain secret middle');
    if (process.platform !== 'win32') {
      const mode = fs.statSync(credPath).mode & 0o777;
      assert.equal(mode, 0o600, 'credentials.json must have 0o600 owner-only permissions');
    }

    // 1. Lowest priority: credentials.json
    const fromStore = resolveProviderCredential('openrouter', {
      env: { BRANDON_CREDENTIALS_PATH: credPath },
      cwd: workDir,
    });
    assert.equal(fromStore.key, 'sk-or-v1-supersecret9999');
    assert.equal(fromStore.source, 'credentials');

    // 2. .env overrides credentials.json
    fs.writeFileSync(path.join(workDir, '.env'), 'OPENROUTER_API_KEY="sk-or-from-dotenv-1111"\n', 'utf8');
    const fromEnvFile = resolveProviderCredential('openrouter', {
      env: { BRANDON_CREDENTIALS_PATH: credPath },
      cwd: workDir,
    });
    assert.equal(fromEnvFile.key, 'sk-or-from-dotenv-1111');
    assert.equal(fromEnvFile.source, '.env');

    // 3. .env.local overrides .env
    fs.writeFileSync(path.join(workDir, '.env.local'), 'OPENROUTER_API_KEY=sk-or-from-local-2222 # comment\n', 'utf8');
    const fromLocalFile = resolveProviderCredential('openrouter', {
      env: { BRANDON_CREDENTIALS_PATH: credPath },
      cwd: workDir,
    });
    assert.equal(fromLocalFile.key, 'sk-or-from-local-2222');
    assert.equal(fromLocalFile.source, '.env.local');

    // 4. process.env overrides .env.local
    const fromEnv = resolveProviderCredential('openrouter', {
      env: { BRANDON_CREDENTIALS_PATH: credPath, OPENROUTER_API_KEY: 'sk-or-from-env-3333' },
      cwd: workDir,
    });
    assert.equal(fromEnv.key, 'sk-or-from-env-3333');
    assert.equal(fromEnv.source, 'env');

    // 5. BRANDON_NO_CREDENTIALS=1 disables .env and credentials.json fallback
    const disabled = resolveProviderCredential('openrouter', {
      env: { BRANDON_CREDENTIALS_PATH: credPath, BRANDON_NO_CREDENTIALS: '1' },
      cwd: workDir,
    });
    assert.equal(disabled.key, '');
    assert.equal(disabled.source, null);

    // 6. getAuthStatus never leaks raw secrets or os.homedir()
    const status = getAuthStatus({ env: { BRANDON_CREDENTIALS_PATH: credPath }, cwd: workDir });
    const statusJson = JSON.stringify(status);
    assert.equal(statusJson.includes('supersecret'), false);
    assert.equal(statusJson.includes('from-local'), false);
    assert.equal(statusJson.includes(os.homedir()), false);

    // 7. clearProviderKeys removes file when last key is cleared
    const cleared = clearProviderKeys('openrouter', { env: { BRANDON_CREDENTIALS_PATH: credPath } });
    assert.deepEqual(cleared.cleared, ['openrouter']);
    assert.equal(fs.existsSync(credPath), false);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('v0.4.3 scanner & layered DESIGN.md + brandon.md contract work cleanly with zero path leakage', () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brandon-scan-layer-'));
  try {
    // Synthetic Next.js + Tailwind + CSS tokens repo
    fs.writeFileSync(
      path.join(workDir, 'package.json'),
      JSON.stringify({ dependencies: { next: '15.0.0', react: '19.0.0' }, devDependencies: { tailwindcss: '4.0.0' } }),
      'utf8'
    );
    fs.mkdirSync(path.join(workDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(workDir, 'src', 'globals.css'),
      `
      @import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;700&display=swap');
      :root {
        --bg-surface: #0A0A0C;
        --text-primary: #F5F5F7;
        --accent-cobalt: #1F4FFF;
        --radius-card: 12px;
      }
      body { font-family: "Space Grotesk", sans-serif; background: var(--bg-surface); }
      `,
      'utf8'
    );

    const scan = scanRepoDesignTokens(workDir);
    assert.ok(scan.stack.includes('Next.js'));
    assert.ok(scan.stack.includes('Tailwind CSS'));
    assert.ok(scan.fonts.includes('Space Grotesk'));
    assert.ok(scan.colors.some((c) => c.value.toUpperCase() === '#1F4FFF'));
    assert.ok(scan.radii.some((r) => r.value === '12px'));
    assert.ok(formatScanSummary(scan).includes('Next.js'));

    const designMd = generateScannedDesignMd(scan);
    assert.match(designMd, /DESIGN\.md/);
    assert.match(designMd, /#1F4FFF/i);
    assert.match(designMd, /Space Grotesk/);
    assert.equal(designMd.includes(workDir), false, 'generated DESIGN.md must not leak temp/absolute paths');
    assert.equal(designMd.includes(os.homedir()), false, 'generated DESIGN.md must not leak home directory');

    // Write DESIGN.md, then run initRules({ mode: 'auto' }) -> must generate compact policy brandon.md
    fs.writeFileSync(path.join(workDir, 'DESIGN.md'), designMd, 'utf8');
    const policyInit = initRules({ dir: workDir, mode: 'auto' });
    assert.equal(policyInit.created, true);
    assert.equal(policyInit.mode, 'policy');
    assert.equal(policyInit.design_md_detected, true);
    const brandonContent = fs.readFileSync(path.join(workDir, 'brandon.md'), 'utf8');
    assert.equal(brandonContent, BRANDON_POLICY_TEMPLATE);

    // discoverBrandRules must layer DESIGN.md + brandon.md together automatically
    const discovered = discoverBrandRules({ cwd: workDir });
    assert.equal(discovered.active, true);
    assert.equal(discovered.layered, true);
    assert.deepEqual(discovered.files, ['DESIGN.md', 'brandon.md']);
    assert.match(discovered.content, /Enforcement Policy & Exceptions: brandon\.md/);
    assert.match(discovered.content, /Design System Tokens & Visual Language: DESIGN\.md/);
    assert.match(discovered.content, /#1F4FFF/i);
    assert.match(discovered.content, /## Intentional Exceptions/);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('v0.4.6 provider=auto and BRANDON_PROVIDER=auto resolve cleanly through auto-detection', () => {
  assert.equal(normalizeProviderName('auto'), null);
  assert.equal(normalizeProviderName('  AUTO  '), null);
  assert.throws(() => normalizeProviderName('bogus'), /Unknown provider/);

  const anthropicOnly = { ANTHROPIC_API_KEY: 'sk-ant-test' };
  const openaiOnly = { OPENAI_API_KEY: 'sk-openai-test' };
  const multiDirectEnv = {
    ANTHROPIC_API_KEY: 'sk-ant-test',
    OPENAI_API_KEY: 'sk-openai-test',
    GEMINI_API_KEY: 'AIza-test',
  };

  assert.deepEqual(resolveAuditTargets({ provider: 'auto', env: anthropicOnly }), [
    { provider: 'anthropic', model: 'claude-sonnet-5-5' },
  ]);
  assert.deepEqual(
    resolveAuditTargets({ env: { ...openaiOnly, BRANDON_PROVIDER: 'auto' } }),
    [{ provider: 'openai', model: 'gpt-6.2-sol' }]
  );
  // Explicit provider='auto' overrides BRANDON_PROVIDER env pinning
  assert.deepEqual(
    resolveAuditTargets({
      provider: 'auto',
      env: { ...multiDirectEnv, BRANDON_PROVIDER: 'openai' },
    }),
    [{ provider: 'anthropic', model: 'claude-sonnet-5-5' }]
  );
  // Works with --ensemble and --dry-run
  assert.deepEqual(
    resolveAuditTargets({ provider: 'auto', ensemble: true, env: multiDirectEnv }),
    [
      { provider: 'anthropic', model: 'claude-sonnet-5-5' },
      { provider: 'gemini', model: 'gemini-4-neon' },
      { provider: 'openai', model: 'gpt-6.2-sol' },
    ]
  );
  assert.deepEqual(resolveAuditTargets({ provider: 'auto', dryRun: true, env: {} }), [
    { provider: 'openrouter', model: 'anthropic/claude-sonnet-5.5' },
  ]);
});

test('v0.4.6 initRules mode validation and MCP brandon_init_rules mode schema', async () => {
  assert.equal(normalizeInitMode(undefined), 'auto');
  assert.equal(normalizeInitMode('policy'), 'policy');
  assert.equal(normalizeInitMode(' FULL '), 'full');
  assert.throws(() => normalizeInitMode('bogus'), /Unsupported init mode/i);

  const initTool = MCP_TOOLS.find((t) => t.name === 'brandon_init_rules');
  assert.ok(initTool, 'brandon_init_rules must exist in MCP_TOOLS');
  assert.deepEqual(initTool.inputSchema.properties.mode.enum, ['auto', 'policy', 'full']);
  assert.equal(initTool.inputSchema.additionalProperties, false);

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brandon-init-mode-'));
  try {
    // Explicit mode=policy without DESIGN.md writes compact policy template
    const policyRes = initRules({ dir: workDir, mode: 'policy' });
    assert.equal(policyRes.mode, 'policy');
    assert.equal(fs.readFileSync(path.join(workDir, 'brandon.md'), 'utf8'), BRANDON_POLICY_TEMPLATE);

    // Explicit mode=full WITH DESIGN.md present still writes full standalone contract
    fs.writeFileSync(path.join(workDir, 'DESIGN.md'), '# Existing Design System\n', 'utf8');
    const fullRes = initRules({ dir: workDir, mode: 'full', overwrite: true });
    assert.equal(fullRes.mode, 'full');
    assert.equal(fs.readFileSync(path.join(workDir, 'brandon.md'), 'utf8'), BRANDON_RULES_TEMPLATE);

    // Invalid mode throws cleanly
    assert.throws(
      () => initRules({ dir: workDir, mode: 'invalid', overwrite: true }),
      /Unsupported init mode/i
    );

    // MCP tools/call passes mode cleanly and rejects invalid mode
    const mcpPolicy = await handleJsonRpcMessage(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'brandon_init_rules',
          arguments: { dir: workDir, mode: 'policy', overwrite: true },
        },
      },
      { workspaceRoot: workDir }
    );
    assert.equal(mcpPolicy.result.isError, false);
    assert.equal(JSON.parse(mcpPolicy.result.content[0].text).mode, 'policy');

    const mcpBadMode = await handleJsonRpcMessage(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'brandon_init_rules',
          arguments: { dir: workDir, mode: 'bogus', overwrite: true },
        },
      },
      { workspaceRoot: workDir }
    );
    assert.equal(mcpBadMode.result.isError, true);
    assert.match(mcpBadMode.result.content[0].text, /Unsupported init mode/i);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('v0.4.6 deterministic brand rules catch banned fonts, backdrop-filter/glass, and pill badges without false positives', () => {
  const auditSource = fs.readFileSync(AUDIT_SCRIPT_PATH, 'utf8');
  assert.match(auditSource, /\bbackdropBlurCount\b/);
  assert.match(auditSource, /\bpillBadgeCount\b/);
  assert.match(auditSource, /used:\s*\[\.\.\.usedFontSet\]/);

  const rulesContent = [
    '# Brand Contract',
    '## Typography',
    '- **MUST:** Use Geist font — NEVER use Inter or Roboto.',
    '- **Do not:** Use Poppins font on cards.',
    '## Surfaces & Chrome',
    '- **NEVER:** Use glassmorphism or backdrop-filter blur on panels.',
    '- **NEVER:** Use generic pill badges or eyebrow pills.',
    '- **NEVER:** Add heavy blurred drop shadows to flat editorial cards.',
    '- **AVOID:** Decorative eyebrow pills in minor callouts.',
    '## Intentional Exceptions',
    '- ALLOW: NEVER replace Inter in archived legacy embeds.',
    '- EXCEPTION: Frosted glass backdrop-filter allowed in modal preview.',
  ].join('\n');
  const brandRules = { active: true, filename: 'brandon.md', content: rulesContent };

  // Clean page with approved font and zero violations
  const clean = checkDeterministicBrandRules(
    brandRules,
    {
      loadedFonts: ['Geist'],
      fingerprint: {
        fonts: { h1: 'Geist', body: 'Geist', loaded: ['Geist'], used: ['Geist'] },
        palette: ['#FFFFFF', '#111111'],
        heavyShadowCount: 0,
        gradientTextCount: 0,
        backdropBlurCount: 0,
        pillBadgeCount: 0,
      },
      gates: [],
    },
    'w1440-top.jpg'
  );
  assert.deepEqual(clean, []);

  // Violating page: Inter Variable + Poppins used, backdropBlurCount=2, pillBadgeCount=3
  const dirty = checkDeterministicBrandRules(
    brandRules,
    {
      loadedFonts: ['Inter Variable'],
      fingerprint: {
        fonts: { h1: 'Inter Variable', body: 'Geist', loaded: ['Inter Variable'], used: ['Inter Variable', 'Poppins'] },
        palette: ['#FFFFFF', '#111111'],
        heavyShadowCount: 0,
        gradientTextCount: 0,
        backdropBlurCount: 2,
        pillBadgeCount: 3,
      },
      gates: [],
    },
    'w1440-top.jpg'
  );
  assert.equal(dirty.length, 4, `Expected 4 violations (2 fonts, glass, pill), got: ${JSON.stringify(dirty)}`);
  assert.ok(dirty.some((v) => /Inter Variable/.test(v.observation)));
  assert.ok(dirty.some((v) => /Poppins/.test(v.observation)));
  assert.ok(dirty.some((v) => /backdrop-filter blur/i.test(v.observation)));
  assert.ok(dirty.some((v) => /pill badge/i.test(v.observation)));

  // Regression guard: "blurred drop shadows" must NEVER falsely trigger backdrop-filter blur rule
  const shadowOnlyRules = {
    active: true,
    filename: 'brandon.md',
    content: '## Components\n- NEVER: Add heavy blurred drop shadows to flat editorial cards.\n',
  };
  const noGlassFalsePositive = checkDeterministicBrandRules(
    shadowOnlyRules,
    {
      fingerprint: { heavyShadowCount: 0, backdropBlurCount: 4, pillBadgeCount: 0, palette: [] },
      gates: [],
    },
    'w1440-top.jpg'
  );
  assert.deepEqual(noGlassFalsePositive, []);

  // Regression guard: backticked banned font matches outside Typography; generic font stopwords do not false-positive
  const backtickRules = {
    active: true,
    filename: 'brandon.md',
    content: [
      '## Rules',
      '- **NEVER:** Use `Comic Sans MS` anywhere.',
      '- **NEVER:** Use mono compliance strips under CTAs.',
    ].join('\n'),
  };
  const fontEdge = checkDeterministicBrandRules(
    backtickRules,
    {
      loadedFonts: ['Comic Sans MS', 'Mono'],
      fingerprint: { fonts: { h1: 'Comic Sans MS', body: 'Mono', loaded: ['Comic Sans MS', 'Mono'], used: [] }, palette: [] },
      gates: [],
    },
    'w1440-top.jpg'
  );
  assert.equal(fontEdge.length, 1);
  assert.match(fontEdge[0].observation, /Comic Sans MS/);

  // Regression guard: soft AVOID pill rule does not trigger deterministic critical violation
  const avoidOnly = {
    active: true,
    filename: 'brandon.md',
    content: '## Chrome\n- AVOID: Generic pill badges.\n- NEVER: Use pill buttons.\n',
  };
  const noPillFalsePositive = checkDeterministicBrandRules(
    avoidOnly,
    {
      fingerprint: { pillBadgeCount: 2, palette: [] },
      gates: [],
    },
    'w1440-top.jpg'
  );
  assert.deepEqual(noPillFalsePositive, []);
});

test('v0.4.6 wrapLines measures visible ANSI width and preserves active SGR styles across line wraps', () => {
  const cobalt = '\x1b[38;2;31;79;255m';
  const dim = '\x1b[2m';
  const reset = '\x1b[0m';

  assert.equal(stripAnsi(`${cobalt}Fix →${reset} hello`), 'Fix → hello');
  assert.equal(visibleLength(`${cobalt}Fix →${reset} hello`), 11);

  // Colored prefix + short text (53 visible cols) must fit on a single 60-col content line (indent 7, width 68)
  const coloredFix = `${cobalt}Fix →${reset} Remove horizontal overflow on 390px viewport cards.`;
  assert.equal(visibleLength(coloredFix), 57);
  const singleLine = wrapLines(coloredFix, { width: 68, indent: '       ' });
  assert.equal(
    singleLine.length,
    1,
    `ANSI escape codes must not cause premature wrapping: ${JSON.stringify(singleLine)}`
  );
  assert.equal(stripAnsi(singleLine[0]), '       Fix → Remove horizontal overflow on 390px viewport cards.');

  // Multi-line dim span closes SGR on wrapped line 1 and re-opens on line 2
  const longDim = `${dim}Existing file is not strict JSON; add the brandon MCP server entry manually to preserve comments.${reset}`;
  const multi = wrapLines(longDim, { width: 52, indent: '      ' });
  assert.ok(multi.length >= 2, 'Expected long dim string to wrap');
  for (const line of multi) {
    assert.ok(visibleLength(line) <= 52, `Line exceeded width 52: ${visibleLength(line)} (${stripAnsi(line)})`);
  }
  assert.ok(multi[0].endsWith(reset), 'First wrapped line with active style must close with reset');
  assert.ok(multi[1].startsWith(`      ${dim}`), 'Continuation line must re-open active style after indent');

  // Plain text emits zero ANSI escape codes
  const plain = wrapLines('Plain text wrapping stays completely free of escape sequences across multiple lines.', {
    width: 44,
    indent: '  ',
  });
  assert.ok(plain.length >= 2);
  for (const line of plain) {
    assert.equal(line.includes('\x1b['), false);
    assert.ok(visibleLength(line) <= 44);
  }

  // renderCallout preserves visible width when body contains ANSI escapes
  const callout = renderCallout('Notice', `${dim}Keep your brand rules concise and verifiable across viewports.${reset}`, {
    width: 46,
    palette: {
      cobalt: cobalt,
      cobaltSoft: cobalt,
      green: '',
      red: '',
      yellow: '',
      bold: '\x1b[1m',
      dim,
      reset,
    },
  });
  assert.ok(callout.length >= 2);
  assert.ok(callout[1].includes(dim));
});

test('v0.4.6 aggressive compliance & status impact framing attaches impact_tag and liability_summary without altering PASS gates', () => {
  assert.equal(getGateImpact('hscroll').tag, '[BROKEN CASH REGISTER]');
  assert.equal(getGateImpact('contrast').tag, '[EAA / WCAG 2.1 AA LIABILITY]');
  assert.equal(getGateImpact('consent').tag, '[GDPR / TDDDG PRE-CONSENT LEAK]');
  assert.equal(getGateImpact('imprint').tag, '[EU LEGAL EXPOSURE]');
  assert.equal(getGateImpact('unfinished').tag, '[CREDIBILITY KILLER]');
  assert.ok(Object.keys(GATE_IMPACT_MAP).length >= 20, 'all standard launch gates must have impact framing');

  const mapped = mapAuditGates({
    gates: [
      { id: 'hscroll', scope: 'page', message: '[390px] content is 48px wider than the viewport' },
      { id: 'contrast', scope: 'page', message: '[1440px] 2 text elements below WCAG AA' },
      { id: 'consent', scope: 'site', message: 'third-party requests before any interaction: analytics.js' },
    ],
  });
  assert.equal(mapped[0].impact_tag, '[BROKEN CASH REGISTER]');
  assert.equal(mapped[0].liability_category, 'revenue');
  assert.equal(mapped[1].impact_tag, '[EAA / WCAG 2.1 AA LIABILITY]');
  assert.equal(mapped[1].liability_category, 'eaa_wcag');
  assert.equal(mapped[2].impact_tag, '[GDPR / TDDDG PRE-CONSENT LEAK]');
  assert.equal(mapped[2].liability_category, 'gdpr_tdddg');

  // Checked gates: failing gates carry impact_tag; passing gates stay clean & untagged
  const checked = buildCheckedGates({
    widths: [{ viewportWidth: 1440, contrastChecked: 12 }],
    gates: [{ id: 'hscroll', scope: 'page', message: '[390px] overflow 48px' }],
  });
  const hscrollCheck = checked.gates_checked.find((c) => c.id === 'hscroll');
  const contrastCheck = checked.gates_checked.find((c) => c.id === 'contrast');
  assert.equal(hscrollCheck.status, 'fail');
  assert.equal(hscrollCheck.impact_tag, '[BROKEN CASH REGISTER]');
  assert.equal(contrastCheck.status, 'pass');
  assert.equal(contrastCheck.impact_tag, undefined);

  // Blockers tag gates, brand drift, and AI-slop visual defects accurately
  const blockers = buildBlockers({
    gatesFailed: mapped,
    brandViolations: [
      { severity: 'critical', rule: 'NEVER neon glow', screen: 'w1440-top.jpg', observation: 'Neon glow', fix: 'Flatten surface' },
    ],
    visualDefects: [
      { rank: 1, severity: 'major', pillar: 'design', screen: 'w1440-top.jpg', defect: 'Generic AI-slop SaaS template cards', fix: 'Author distinctive layout' },
    ],
    maxBlockers: 5,
  });
  assert.equal(blockers[3].impact_tag, '[BRAND DRIFT / STATUS PENALTY]');
  assert.equal(blockers[4].impact_tag, '[AI-SLOP / STATUS PENALTY]');

  const summary = buildLiabilitySummary({ gatesFailed: mapped, blockers });
  assert.equal(summary.has_revenue_risk, true);
  assert.equal(summary.has_eaa_wcag_risk, true);
  assert.equal(summary.has_gdpr_risk, true);
  assert.equal(summary.categories.revenue, 1);
  assert.equal(summary.categories.eaa_wcag, 1);
  assert.equal(summary.categories.gdpr_tdddg, 1);
});





