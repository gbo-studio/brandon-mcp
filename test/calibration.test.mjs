import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import http from 'node:http';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { AUDIT_SCRIPT_PATH } from '../src/constants.mjs';
import {
  AUTHORED_MARKERS,
  CRAFT_RED_FLAGS,
  TEMPLATE_MARKERS,
  applyArtDirectionBand,
  buildBrandonCriticPrompts,
  deriveArtDirectionBand,
  deriveJuryBand,
  deriveScoreTier,
  extractJsonObject,
  parseCriticResponse,
} from '../src/prompts.mjs';
import { buildAuditVerdict, mapGateToFailure } from '../src/verdict.mjs';

const run = promisify(execFile);

test('v1.3 scale: deriveScoreTier spans the full art-director scale without a top-end cap', () => {
  assert.equal(deriveScoreTier(2.4), 'Broken');
  assert.equal(deriveScoreTier(3.9), 'Template');
  assert.equal(deriveScoreTier(4.9), 'Template');
  assert.equal(deriveScoreTier(5.0), 'Commercial');
  assert.equal(deriveScoreTier(6.9), 'Honorable Mention');
  assert.equal(deriveScoreTier(8.0), 'SOTD');
  assert.equal(deriveScoreTier(9.1), 'Triple-A');
  assert.equal(deriveScoreTier(9.7), 'Historic');
  assert.equal(deriveScoreTier(null), null);
  // jury_band keeps its v1.2 vocabulary for existing consumers.
  assert.equal(deriveJuryBand(9.1), deriveJuryBand(8.0));
});

test('v1.3 prompt removes score anchoring and names the self-preference failure mode', () => {
  const { system, user } = buildBrandonCriticPrompts({ auditSummary: {}, images: [] });
  const all = `${system}\n${user}`;
  assert.doesNotMatch(all, /7\.06/);
  assert.doesNotMatch(all, /8\.0\+?:?\s*not observed/i);
  assert.match(system, /ANTI-SELF-PREFERENCE/);
  assert.match(system, /Triple-A/);
  assert.match(system, /3\.5\s*[-–]\s*4\.5/);
});

test('v1.3 verdict exposes additive tier; template-band scores stay FIX', () => {
  const base = {
    url: 'http://localhost/',
    auditReport: { gates: [] },
    brandRules: { active: false },
    threshold: 6.46,
    maxBlockers: 5,
  };
  const template = buildAuditVerdict({
    ...base,
    evaluation: { overall_score: 4.1, pillars: { design: 4, usability: 5, creativity: 3, content: 4 } },
  });
  assert.equal(template.verdict, 'FIX');
  assert.equal(template.gate_mode, 'award');
  assert.equal(template.tier, 'Template');
  assert.ok(template.blockers.length >= 1, 'FIX verdict must always include at least 1 actionable blocker');
  assert.equal(template.blockers[0].source, 'score_gap');
  const mint = buildAuditVerdict({
    ...base,
    evaluation: { overall_score: 9.0, pillars: { design: 9.3, usability: 8.8, creativity: 9.0, content: 8.6 } },
  });
  assert.equal(mint.verdict, 'PASS');
  assert.equal(mint.tier, 'Triple-A');
});

test('collision gate maps to a concrete layout fix', () => {
  const f = mapGateToFailure({ id: 'collision', scope: 'page', message: 'Text collides [1440px]: "1.0" overlaps "$0.05"' });
  assert.equal(f.severity, 'critical');
  assert.equal(f.screen, 'w1440-top.jpg');
  assert.doesNotMatch(f.fix, /Inspect the failing/);
});

const FIXTURE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Collision fixture</title>
<meta name="description" content="Fixture"><style>
body{margin:0;font:16px/1.5 Arial,sans-serif;background:#fff;color:#111}
main{padding:40px}
.faded{opacity:.2;color:#eee}
.ghost{color:#fefefe}
.pair{position:relative;height:60px;width:300px}
.pair span{position:absolute;top:0;font-size:32px;font-weight:700}
.pair .a{left:0}.pair .b{left:24px}
.card{width:120px;border:1px solid #111;white-space:nowrap;overflow:visible;padding:4px}
</style></head><body><main>
<h1>Collision fixture</h1>
<p class="faded">Fading scroll reveal line that must not count as low contrast</p>
<p class="ghost">Truly invisible but visible-by-layout low contrast text</p>
<div class="pair"><span class="a">1.0</span><span class="b">$0.05</span></div>
<div class="card">trace: a-very-long-identifier-that-overflows-the-card</div>
</main></body></html>`;

test('audit.mjs: contrast skips faded ancestors, still fails real low contrast, and catches collisions/overflow', { timeout: 180000 }, async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(FIXTURE);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  try {
    const { stdout } = await run(process.execPath, [AUDIT_SCRIPT_PATH, url, '--json', '--profile=calibrate', '--widths=1440'], {
      maxBuffer: 64 * 1024 * 1024,
      timeout: 170000,
    });
    const report = JSON.parse(stdout);
    const ids = report.gates.map((g) => g.id);
    const contrast = report.gates.find((g) => g.id === 'contrast');
    assert.ok(contrast, `expected contrast gate, got ${ids.join(',')}`);
    assert.match(contrast.message, /Truly invisible/);
    assert.doesNotMatch(contrast.message, /Fading scroll reveal/);
    const collision = report.gates.find((g) => g.id === 'collision');
    assert.ok(collision, `expected collision gate, got ${ids.join(',')}`);
    assert.match(collision.message, /1\.0|\$0\.05/);
    assert.match(collision.message, /trace|overflow/i);
  } finally {
    server.close();
  }
});

test('v1.3 band-first: markers + telemetry derive the band and the score lands inside it', () => {
  const reply = (markers, p) => JSON.stringify({ art_direction_markers: markers, pillars: p, summary: 's' });
  const no = Object.fromEntries([...TEMPLATE_MARKERS, ...AUTHORED_MARKERS, 'placeholder_or_broken'].map((k) => [k, false]));
  const dense = { widths: [{ viewportWidth: 1440, choreography: { wordsPerViewport: { median: 114 }, stickyStages: { count: 0 } } }], gates: [] };
  const calm = { widths: [{ viewportWidth: 1440, choreography: { wordsPerViewport: { median: 60 }, stickyStages: { count: 3 } } }], gates: [] };

  // Neat SaaS template the judge over-scores at 5.42 raw -> template band (3.0-4.9).
  const tpl = parseCriticResponse(
    reply({ ...no, generic_card_grid: true, unmistakable_concept: true }, { design: 5.2, usability: 6.0, creativity: 4.6, content: 6.2 }),
    [],
    { auditSummary: dense }
  );
  assert.equal(tpl.art_direction_band, 'template');
  assert.ok(tpl.overall_score >= 3.0 && tpl.overall_score <= 4.9, String(tpl.overall_score));
  assert.ok(tpl.art_direction_markers.template.includes('dense_copy'));

  // Launch cinema the judge compresses to 7.92 raw -> triple_a band (8.5-9.5).
  const cinema = parseCriticResponse(
    reply(
      { ...no, monumental_display_type: true, product_or_material_hero: true, staged_scroll_reveal: true, unmistakable_concept: true, production_imagery: true },
      { design: 8.3, usability: 7.6, creativity: 7.7, content: 7.8 }
    ),
    [],
    { auditSummary: calm }
  );
  assert.equal(cinema.art_direction_band, 'triple_a');
  assert.ok(cinema.overall_score >= 8.5 && cinema.overall_score <= 9.5, String(cinema.overall_score));
  assert.equal(deriveScoreTier(cinema.overall_score), 'Triple-A');

  // Round-4 regressions: Apple's spec callouts (2 template markers) must not demote 6/6 authored
  // launch cinema, and an uncorroborated judge "placeholder" flag must not sink a gated template.
  const appleLike = deriveArtDirectionBand(
    { ...no, metric_stat_bar: true, icon_feature_list: true, monumental_display_type: true, product_or_material_hero: true, staged_scroll_reveal: true, unmistakable_concept: true, production_imagery: true },
    calm
  );
  assert.equal(appleLike.band, 'triple_a');
  // One flipped subjective marker is absorbed by objective calm density + sticky stages...
  const flipped = deriveArtDirectionBand(
    { ...no, metric_stat_bar: true, icon_feature_list: true, product_or_material_hero: true, staged_scroll_reveal: true, unmistakable_concept: true, production_imagery: true },
    calm
  );
  assert.equal(flipped.band, 'triple_a');
  // ...but not when a launch gate fails.
  assert.equal(deriveArtDirectionBand({ ...no, product_or_material_hero: true, staged_scroll_reveal: true, unmistakable_concept: true, production_imagery: true }, { ...calm, gates: [{ id: 'contrast' }] }).band, 'sotd');
  const stagingLike = deriveArtDirectionBand(
    { ...no, placeholder_or_broken: true, boxed_ui_mockup: true, metric_stat_bar: true, centered_hero_cta_pair: true, staged_scroll_reveal: true },
    { ...dense, widths: [{ viewportWidth: 1440, choreography: { wordsPerViewport: { median: 114 }, stickyStages: { count: 1 } } }], gates: [{ id: 'contrast' }, { id: 'collision' }] }
  );
  assert.equal(stagingLike.band, 'template');

  // Unfinished gate forces broken; staged reveal is not credited without sticky stages.
  const broken = deriveArtDirectionBand({ ...no, staged_scroll_reveal: true }, { ...dense, gates: [{ id: 'unfinished' }] });
  assert.equal(broken.band, 'broken');
  assert.ok(!broken.authored_markers.includes('staged_scroll_reveal'));

  // Without markers the parser stays backwards compatible.
  const legacy = parseCriticResponse(reply(undefined, { design: 6, usability: 6, creativity: 6, content: 6 }));
  assert.equal(legacy.art_direction_band, null);
  assert.equal(legacy.overall_score, 6);
  assert.equal(applyArtDirectionBand({ design: 6, usability: 6, creativity: 6, content: 6 }, 'nope').adjustment, 0);
});

test('v1.3.1 fake-craft cap: pastiche or procedural CG can never reach Triple-A or PASS', () => {
  const no = Object.fromEntries([...TEMPLATE_MARKERS, ...AUTHORED_MARKERS, ...CRAFT_RED_FLAGS, 'placeholder_or_broken'].map((k) => [k, false]));
  const calm = { widths: [{ viewportWidth: 1440, choreography: { wordsPerViewport: { median: 60 }, stickyStages: { count: 3 } } }], gates: [] };
  const cinema = { monumental_display_type: true, product_or_material_hero: true, staged_scroll_reveal: true, unmistakable_concept: true, calm_density: true };

  // Apple itself: photoreal product imagery, no flags -> still Triple-A.
  const apple = deriveArtDirectionBand({ ...no, ...cinema, production_imagery: true }, calm);
  assert.equal(apple.band, 'triple_a');
  assert.deepEqual(apple.capped_by, []);

  // FELD-like: a judge that wrongly ticks production_imagery but flags synthetic CG + pastiche.
  const feld = deriveArtDirectionBand({ ...no, ...cinema, production_imagery: true, synthetic_or_flat_cg: true, derivative_pastiche: true }, calm);
  assert.equal(feld.band, 'strong_authored');
  assert.deepEqual(feld.capped_by, ['synthetic_or_flat_cg', 'derivative_pastiche']);
  assert.ok(!feld.authored_markers.includes('synthetic_or_flat_cg'));

  // A product hero without production imagery is capped too, even with no explicit flag.
  assert.equal(deriveArtDirectionBand({ ...no, ...cinema }, calm).band, 'strong_authored');
  // No product hero and no production imagery: ceiling is SOTD, never Triple-A.
  const typeOnly = deriveArtDirectionBand({ ...no, ...cinema, product_or_material_hero: false, editorial_grid_or_asymmetry: true, signature_interaction: true }, calm);
  assert.notEqual(typeOnly.band, 'triple_a');

  // The judge's inflated 8.85 raw score lands below the PASS threshold.
  const parsed = parseCriticResponse(
    JSON.stringify({
      art_direction_markers: { ...no, ...cinema, production_imagery: true, synthetic_or_flat_cg: true },
      pillars: { design: 9.0, usability: 8.6, creativity: 8.9, content: 8.7 },
      summary: 's',
    }),
    [],
    { auditSummary: calm }
  );
  assert.equal(parsed.art_direction_band, 'strong_authored');
  assert.ok(parsed.overall_score >= 5.8 && parsed.overall_score < 6.46, String(parsed.overall_score));
  assert.deepEqual(parsed.art_direction_markers.capped_by, ['synthetic_or_flat_cg']);
  const v = buildAuditVerdict({
    url: 'http://localhost/',
    auditReport: { gates: [] },
    brandRules: { active: false },
    evaluation: parsed,
    threshold: 6.46,
  });
  assert.equal(v.verdict, 'FIX');
  assert.deepEqual(v.craft_cap, ['synthetic_or_flat_cg']);
  assert.ok(v.warnings.some((w) => /fake-craft/.test(w)));

  const { system } = buildBrandonCriticPrompts({ auditSummary: {}, images: [] });
  assert.match(system, /synthetic_or_flat_cg/);
  assert.match(system, /derivative_pastiche/);
});

test('v1.3.1 JSON extraction repairs common model slips and truncation', () => {
  assert.deepEqual(extractJsonObject('{"a":1,}'), { a: 1 });
  assert.deepEqual(extractJsonObject('Sure:\n```json\n{"a":1, // note\n "b":[1,2,],}\n```'), { a: 1, b: [1, 2] });
  assert.deepEqual(extractJsonObject('{"a":"line\nbreak","b":{"c":[1,2'), { a: 'line\nbreak', b: { c: [1, 2] } });
  assert.deepEqual(extractJsonObject('pre {"a":1} post {"z":2}'), { a: 1 });
  assert.deepEqual(extractJsonObject('{"a":"say \u201Chi\u201D"}'), { a: 'say \u201Chi\u201D' });
  assert.throws(() => extractJsonObject('no json here'), /Could not parse/);
});

const OCCLUSION_FIXTURE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Occlusion fixture</title>
<meta name="description" content="Fixture"><style>
body{margin:0;font:16px/1.5 Arial,sans-serif;background:#fff;color:#111}
.bar{position:fixed;top:0;left:0;right:0;height:60px;background:#111;color:#fff;z-index:10;display:flex;align-items:center;padding:0 24px}
.spacer{height:1800px;padding:100px 40px}
h2{margin:0;padding:0 40px;font-size:48px;line-height:58px}
.tail{height:calc(100vh - 88px)}
</style></head><body>
<header class="bar">Brand</header>
<div class="spacer"><h1>Occlusion fixture</h1><p>Body copy.</p></div>
<h2 id="last">Specifications.</h2>
<div class="tail"></div>
</body></html>`;

test('audit.mjs: a heading left cropped under an opaque fixed header at end of scroll fails collision', { timeout: 180000 }, async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(OCCLUSION_FIXTURE);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  try {
    const { stdout } = await run(process.execPath, [AUDIT_SCRIPT_PATH, url, '--json', '--profile=calibrate', '--widths=1440'], {
      maxBuffer: 64 * 1024 * 1024,
      timeout: 170000,
    });
    const report = JSON.parse(stdout);
    const collision = report.gates.find((g) => g.id === 'collision');
    assert.ok(collision, `expected collision gate, got ${report.gates.map((g) => g.id).join(',')}`);
    assert.match(collision.message, /occluded/);
    assert.match(collision.message, /Specifications/);
    assert.doesNotMatch(collision.message, /Occlusion fixture/);
  } finally {
    server.close();
  }
});

const V14_CLEAN_FIXTURE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>v1.4 Scanner Precision Fixture</title>
<meta name="description" content="Tests sticky-header rule occlusion, SplitText tight display lines, and CSS-module logo marquee."><style>
*, *::before, *::after { box-sizing: border-box; }
body { margin: 0; font: 16px/1.55 Arial, sans-serif; background: #000000; color: #FFFFFF; }
.nav {
  position: sticky; top: 0; height: 60px; background: #000000; z-index: 40;
  border-bottom: 1px solid #222222; display: flex; align-items: center; justify-content: space-between; padding: 0 24px;
}
.nav a { color: #FFFFFF; text-decoration: none; font-size: 14px; }
main { max-width: 1120px; margin: 0 auto; padding: 48px 24px 200px; }
.band { padding: 72px 0; border-bottom: 1px solid #333333; min-height: 460px; }
details table { width: 100%; border-collapse: collapse; }
details td { padding: 12px 0; border-bottom: 1px solid #444444; }
h1 { margin: 0 0 24px; font-size: 64px; line-height: 1.0; font-weight: 700; }
.QI8oKG_titleLine { display: block; }
/* CSS-module hashed marquee / logo strip inside viewport-bounded mask */
.MR81zG_logosMask { overflow: hidden; width: 100%; margin-top: 32px; }
.MR81zG_logosTrack { display: flex; flex-direction: row; flex-wrap: nowrap; gap: 24px; width: max-content; }
.MR81zG_logosLink { flex: 0 0 140px; height: 48px; display: inline-flex; align-items: center; justify-content: center; color: #FFFFFF; border: 1px solid #333333; text-decoration: none; }
</style></head><body>
<header class="nav"><a href="/">Brandon</a><nav aria-label="Primary"><a href="#s1">Overview</a><a href="#s2">Benchmarks</a></nav></header>
<main>
  <section id="s1" class="band">
    <h1><span class="QI8oKG_titleLine">Where</span><span class="QI8oKG_titleLine">build,</span><span class="QI8oKG_titleLine">ships.</span></h1>
    <p>Tight SplitText display headings, opaque sticky navigation, and CSS-module horizontal logo strips must not trigger false gate failures.</p>
    <div class="MR81zG_logosMask">
      <div class="MR81zG_logosTrack">
        <a class="MR81zG_logosLink" href="#s1">Acme</a>
        <a class="MR81zG_logosLink" href="#s1">Linear</a>
        <a class="MR81zG_logosLink" href="#s1">Stripe</a>
        <a class="MR81zG_logosLink" href="#s1">Vercel</a>
        <a class="MR81zG_logosLink" href="#s1">Raycast</a>
        <a class="MR81zG_logosLink" href="#s1">Figma</a>
      </div>
    </div>
  </section>
  <section id="s2" class="band">
    <h2>Second chapter</h2>
    <p>Scrolling past this section moves its bottom border directly behind the opaque sticky navigation bar.</p>
    <details>
      <summary>Collapsed benchmark table</summary>
      <table><tbody><tr><td>Hidden Site #01</td><td>8.80</td></tr><tr><td>Hidden Site #02</td><td>8.45</td></tr><tr><td>Hidden Site #03</td><td>8.12</td></tr></tbody></table>
    </details>
  </section>
  <section id="s3" class="band"><h2>Third chapter</h2><p>Additional vertical height to guarantee multi-frame scroll sweeping across section hairlines.</p></section>
</main></body></html>`;

const V14_BLOCKED_403_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Access Denied</title></head>
<body><h1>Access Denied</h1><p>You don't have permission to access "http://www.example.com/" on this server. Reference #18.deadbeef.1760000000.abc123</p></body></html>`;

const V14_CONSENT_WALL_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Consent Wall Fixture</title>
<meta name="description" content="Fixture with blocking EU cookie consent modal."><style>
body { margin: 0; font: 16px/1.5 Arial, sans-serif; background: #FFFFFF; color: #111111; padding: 48px; }
#onetrust-banner-sdk {
  position: fixed; inset: 0; background: rgba(0,0,0,0.72); z-index: 9999;
  display: flex; align-items: center; justify-content: center;
}
.consent-card { background: #FFFFFF; color: #111111; padding: 32px; max-width: 520px; }
</style></head><body>
<main><h1>Underlying storefront</h1><p>Main page content hidden behind EU cookie consent modal.</p></main>
<div id="onetrust-banner-sdk" role="dialog" aria-modal="true" aria-label="Cookie preferences">
  <div class="consent-card">
    <h2>We use cookies</h2>
    <p>Please manage your privacy preferences or accept all cookies under GDPR before continuing.</p>
    <button type="button">Accept all</button>
    <button type="button">Reject all</button>
  </div>
</div>
</body></html>`;

test('v1.4.0 audit.mjs: avoids sticky-header rule, SplitText overlap, and CSS-module marquee false positives while surfacing blocked/obscured captures', { timeout: 180000 }, async () => {
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    if (pathname === '/blocked') {
      res.writeHead(403, { 'content-type': 'text/html; charset=utf-8' });
      res.end(V14_BLOCKED_403_HTML);
      return;
    }
    if (pathname === '/consent') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(V14_CONSENT_WALL_HTML);
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(V14_CLEAN_FIXTURE);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    // 1. Clean v1.4 fixture passes at both 1440px and 390px with zero false-positive collisions or hscroll
    const cleanOut = await run(process.execPath, [AUDIT_SCRIPT_PATH, `${base}/`, '--json', '--profile=calibrate', '--widths=1440,390'], {
      maxBuffer: 64 * 1024 * 1024,
      timeout: 170000,
    });
    const clean = JSON.parse(cleanOut.stdout);
    assert.equal(clean.captureStatus, 'ok');
    assert.deepEqual(clean.captureIssues, []);
    const cleanGateIds = clean.gates.map((g) => g.id);
    assert.ok(!cleanGateIds.includes('collision'), `Unexpected collision false positive: ${JSON.stringify(clean.gates)}`);
    assert.ok(!cleanGateIds.includes('hscroll'), `Unexpected hscroll false positive: ${JSON.stringify(clean.gates)}`);

    // 2. HTTP 403 Akamai-like bot interstitial -> captureStatus === 'blocked' + warning
    const blockedOut = await run(process.execPath, [AUDIT_SCRIPT_PATH, `${base}/blocked`, '--json', '--profile=calibrate', '--widths=1440'], {
      maxBuffer: 64 * 1024 * 1024,
      timeout: 170000,
    });
    const blocked = JSON.parse(blockedOut.stdout);
    assert.equal(blocked.captureStatus, 'blocked');
    assert.ok(blocked.captureIssues.length >= 1);
    assert.ok(blocked.captureIssues.some((m) => /HTTP 403/i.test(m) && /bot-protection/i.test(m)));
    assert.ok(blocked.warnings.some((w) => /blocked automated capture/i.test(w)));

    // 3. Blocking EU consent overlay -> captureStatus === 'obscured' + warning
    const consentOut = await run(process.execPath, [AUDIT_SCRIPT_PATH, `${base}/consent`, '--json', '--profile=calibrate', '--widths=1440'], {
      maxBuffer: 64 * 1024 * 1024,
      timeout: 170000,
    });
    const consent = JSON.parse(consentOut.stdout);
    assert.equal(consent.captureStatus, 'obscured');
    assert.ok(consent.captureIssues.length >= 1);
    assert.ok(consent.captureIssues.some((m) => /consent\/cookie overlay/i.test(m)));
    assert.ok(consent.warnings.some((w) => /consent\/cookie overlay/i.test(w)));
  } finally {
    server.close();
  }
});
