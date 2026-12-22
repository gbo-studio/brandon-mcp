import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FIXTURE_BRAND_RULES, startFixtureServer } from './fixtures.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BIN_PATH = path.resolve(__dirname, '../bin/brandon-mcp.mjs');

class McpStdioClient {
  constructor(child) {
    this.child = child;
    this.nextId = 1;
    this.pending = new Map();
    this.stderr = '';
    this.buffer = '';

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      this.buffer += chunk;
      let idx;
      while ((idx = this.buffer.indexOf('\n')) !== -1) {
        const line = this.buffer.slice(0, idx).replace(/\r$/, '');
        this.buffer = this.buffer.slice(idx + 1);
        if (!line.trim()) continue;
        // Every stdout line MUST be valid JSON-RPC
        const msg = JSON.parse(line);
        if (Object.prototype.hasOwnProperty.call(msg, 'id') && this.pending.has(msg.id)) {
          const { resolve } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          resolve(msg);
        }
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      this.stderr += chunk;
    });
  }

  request(method, params = {}) {
    const id = this.nextId++;
    const frame = { jsonrpc: '2.0', id, method, params };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request timed out: ${method} (stderr: ${this.stderr})`));
      }, 90000);
      this.pending.set(id, {
        resolve: (msg) => {
          clearTimeout(timer);
          resolve(msg);
        },
      });
      this.child.stdin.write(`${JSON.stringify(frame)}\n`);
    });
  }

  notify(method, params = {}) {
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  }

  async close() {
    this.child.stdin.end();
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.child.kill('SIGTERM');
        resolve();
      }, 3000);
      this.child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}

test('MCP stdio end-to-end: initialize (2024-11-05 & 2025-03-26), tools/list, and all 3 tools', async () => {
  const fixture = await startFixtureServer();
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brandon-e2e-work-'));
  const serverTmpDir = path.join(workDir, 'server-tmp');
  fs.mkdirSync(serverTmpDir, { recursive: true });
  const keptEvidenceDir = path.join(workDir, 'kept-evidence');

  const child = spawn(process.execPath, [BIN_PATH], {
    cwd: workDir,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      ...process.env,
      BRANDON_NO_CREDENTIALS: '1',
      TMPDIR: serverTmpDir,
      TEMP: serverTmpDir,
      TMP: serverTmpDir,
      OPENROUTER_API_KEY: '',
      ANTHROPIC_API_KEY: '',
      OPENAI_API_KEY: '',
      GEMINI_API_KEY: '',
      GOOGLE_API_KEY: '',
    },
  });
  const client = new McpStdioClient(child);

  try {
    // 1. Negotiate 2025-03-26 and 2024-11-05
    const initNew = await client.request('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '1.0.0' },
    });
    assert.equal(initNew.result.protocolVersion, '2025-03-26');
    assert.equal(initNew.result.serverInfo.name, 'getbrandon');

    const initOld = await client.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'test-client-old', version: '1.0.0' },
    });
    assert.equal(initOld.result.protocolVersion, '2024-11-05');

    // Notification must not break stream or emit a response
    client.notify('notifications/initialized');
    const pingRes = await client.request('ping');
    assert.deepEqual(pingRes.result, {});

    // 2. tools/list returns exact 3 tools
    const listRes = await client.request('tools/list');
    const toolNames = listRes.result.tools.map((t) => t.name).sort();
    assert.deepEqual(toolNames, ['brandon_audit', 'brandon_gates', 'brandon_init_rules']);

    // 3. brandon_init_rules creates brandon.md and refuses overwrite unless requested
    const initRulesRes = await client.request('tools/call', {
      name: 'brandon_init_rules',
      arguments: { dir: workDir },
    });
    assert.equal(initRulesRes.result.isError, false);
    const initRulesPayload = JSON.parse(initRulesRes.result.content[0].text);
    assert.equal(initRulesPayload.created, true);
    assert.ok(fs.existsSync(path.join(workDir, 'brandon.md')));

    const initRulesDup = await client.request('tools/call', {
      name: 'brandon_init_rules',
      arguments: { dir: workDir },
    });
    assert.equal(initRulesDup.result.isError, true);

    // Replace brandon.md with fixture rules for brandon_audit tests
    fs.writeFileSync(path.join(workDir, 'brandon.md'), FIXTURE_BRAND_RULES, 'utf8');

    // 4. brandon_gates real headless Chrome smoke test (PASS & FIX)
    const gatesPassRes = await client.request('tools/call', {
      name: 'brandon_gates',
      arguments: { url: fixture.passUrl, widths: [1440, 390] },
    });
    assert.equal(gatesPassRes.result.isError, false);
    const gatesPass = JSON.parse(gatesPassRes.result.content[0].text);
    assert.equal(gatesPass.verdict, 'PASS');
    assert.equal(gatesPass.gates_failed.length, 0);

    const gatesBrokenRes = await client.request('tools/call', {
      name: 'brandon_gates',
      arguments: { url: fixture.brokenUrl, widths: [1440, 390] },
    });
    assert.equal(gatesBrokenRes.result.isError, false);
    const gatesBroken = JSON.parse(gatesBrokenRes.result.content[0].text);
    assert.equal(gatesBroken.verdict, 'FIX');
    const failedIds = new Set(gatesBroken.gates_failed.map((g) => g.id));
    assert.ok(failedIds.has('hscroll'), `Expected hscroll gate failure, got: ${[...failedIds]}`);
    assert.ok(failedIds.has('contrast'), `Expected contrast gate failure, got: ${[...failedIds]}`);
    assert.ok(failedIds.has('unfinished'), `Expected unfinished gate failure, got: ${[...failedIds]}`);

    // 5. brandon_audit with dry_run + auto-discovered brandon.md + temp dir cleanup check
    const auditPassRes = await client.request('tools/call', {
      name: 'brandon_audit',
      arguments: {
        url: fixture.passUrl,
        cwd: workDir,
        dry_run: true,
      },
    });
    assert.equal(auditPassRes.result.isError, false);
    const auditPass = JSON.parse(auditPassRes.result.content[0].text);
    assert.equal(auditPass.verdict, 'PASS');
    assert.equal(auditPass.rules_applied.active, true);
    assert.equal(auditPass.rules_applied.source, 'auto_discovered');
    assert.equal(auditPass.rules_applied.path, 'brandon.md');
    assert.equal(auditPass.blockers.length, 0);
    assert.equal(auditPass.evidence.kept, false);
    assert.equal(auditPass.evidence.dir, null);
    assert.ok(auditPass.evidence.frames_analyzed.length >= 2);
    const homeDir = os.homedir();
    const macUsersPrefix = path.posix.join('/', 'Users', '');
    assert.equal(auditPassRes.result.content[0].text.includes(homeDir), false, 'auditPass JSON must not leak home dir');
    assert.equal(auditPassRes.result.content[0].text.includes(macUsersPrefix), false, 'auditPass JSON must not leak host home prefix');

    const remainingTmp = fs.readdirSync(serverTmpDir).filter((d) => d.startsWith('brandon-mcp-'));
    assert.deepEqual(remainingTmp, [], 'Temp evidence dir must be cleaned up automatically');

    // 6. brandon_audit against brand-violator triggers brand_violations + FIX + keep_evidence_dir
    const auditViolatorRes = await client.request('tools/call', {
      name: 'brandon_audit',
      arguments: {
        url: fixture.brandViolatorUrl,
        cwd: workDir,
        dry_run: true,
        keep_evidence_dir: keptEvidenceDir,
      },
    });
    assert.equal(auditViolatorRes.result.isError, false);
    const auditViolator = JSON.parse(auditViolatorRes.result.content[0].text);
    assert.equal(auditViolator.verdict, 'FIX');
    assert.ok(auditViolator.brand_violations.length >= 1, 'Expected brand_violations from fixture brandon.md');
    assert.ok(auditViolator.blockers.length >= 1 && auditViolator.blockers.length <= 5);
    assert.equal(auditViolator.rules_applied.path, 'brandon.md');
    assert.equal(auditViolator.evidence.kept, true);
    assert.equal(auditViolator.evidence.dir, 'kept-evidence');
    assert.equal(auditViolatorRes.result.content[0].text.includes(homeDir), false, 'auditViolator JSON must not leak home dir');
    assert.equal(auditViolatorRes.result.content[0].text.includes(macUsersPrefix), false, 'auditViolator JSON must not leak host home prefix');
    assert.ok(fs.existsSync(path.join(keptEvidenceDir, 'audit.json')));
    assert.ok(fs.existsSync(path.join(keptEvidenceDir, 'w1440-top.jpg')));

    // 7. overflow-x: clip regression at 390px: real clipped child fails hscroll, safe carousel/fixed/sr-only passes
    const gatesClippedFailRes = await client.request('tools/call', {
      name: 'brandon_gates',
      arguments: { url: fixture.clippedOverflowUrl, widths: [390] },
    });
    assert.equal(gatesClippedFailRes.result.isError, false);
    const gatesClippedFail = JSON.parse(gatesClippedFailRes.result.content[0].text);
    assert.equal(gatesClippedFail.verdict, 'FIX');
    const clippedGate = gatesClippedFail.gates_failed.find((g) => g.id === 'hscroll');
    assert.ok(clippedGate, `Expected hscroll gate failure under overflow-x: clip, got: ${JSON.stringify(gatesClippedFail.gates_failed)}`);
    assert.match(clippedGate.fix, /min-width:\s*0/i);
    assert.match(clippedGate.fix, /max-width:\s*100%/i);
    assert.match(clippedGate.fix, /Do not mask/i);

    const gatesClippedSafeRes = await client.request('tools/call', {
      name: 'brandon_gates',
      arguments: { url: fixture.clippedSafeUrl, widths: [390] },
    });
    assert.equal(gatesClippedSafeRes.result.isError, false);
    const gatesClippedSafe = JSON.parse(gatesClippedSafeRes.result.content[0].text);
    assert.equal(
      gatesClippedSafe.verdict,
      'PASS',
      `Safe overflow-x: clip page with scrollable carousel, fixed drawer, and sr-only should PASS, got: ${JSON.stringify(gatesClippedSafe.gates_failed)}`
    );

    // 8. Anti-Slop 2026 deterministic Chrome telemetry: fires on Slop-2026 fixture and stays clean on PASS fixture
    assert.ok(gatesPass.anti_slop_2026, 'PASS fixture gates response should include anti_slop_2026 at 1440px');
    assert.ok(
      gatesPass.anti_slop_2026.heroFontSizeCount <= 5,
      `Clean PASS fixture should have <=5 hero font sizes, got ${gatesPass.anti_slop_2026.heroFontSizeCount}: ${gatesPass.anti_slop_2026.heroFontSizes}`
    );
    assert.ok(
      gatesPass.anti_slop_2026.h1LinesDesktop >= 1 && gatesPass.anti_slop_2026.h1LinesDesktop <= 3,
      `Clean PASS fixture H1 should be 1-3 lines, got ${gatesPass.anti_slop_2026.h1LinesDesktop}`
    );
    assert.equal(gatesPass.anti_slop_2026.fakeSvgMockups.count, 0);
    assert.equal(gatesPass.anti_slop_2026.heroEyebrowDetected, false);
    assert.equal(gatesPass.anti_slop_2026.h1MixedItalicSerif, false);
    assert.equal(gatesPass.anti_slop_2026.heroMonoTrustUnderCta, false);
    assert.equal(gatesPass.anti_slop_2026.heroSplit5050, false);

    const gatesSlopRes = await client.request('tools/call', {
      name: 'brandon_gates',
      arguments: { url: fixture.slop2026Url, widths: [1440, 390] },
    });
    assert.equal(gatesSlopRes.result.isError, false);
    const gatesSlop = JSON.parse(gatesSlopRes.result.content[0].text);
    const slop = gatesSlop.anti_slop_2026;
    assert.ok(slop, 'Slop-2026 fixture should emit anti_slop_2026 measurements');
    assert.ok(slop.heroFontSizeCount > 5, `Expected >5 hero font sizes, got ${slop.heroFontSizeCount} (${slop.heroFontSizes})`);
    assert.ok(slop.h1LinesDesktop >= 4, `Expected >=4 H1 lines on desktop, got ${slop.h1LinesDesktop}`);
    assert.equal(slop.fakeSvgMockups.count, 1, `Expected 1 fake inline SVG UI mockup, got ${JSON.stringify(slop.fakeSvgMockups)}`);
    assert.equal(slop.heroEyebrowDetected, true, 'Expected heroEyebrowDetected=true');
    assert.equal(slop.h1MixedItalicSerif, true, 'Expected h1MixedItalicSerif=true');
    assert.equal(slop.heroMonoTrustUnderCta, true, 'Expected heroMonoTrustUnderCta=true');
    assert.equal(slop.heroSplit5050, true, 'Expected heroSplit5050=true');
    const slopDefectText = (gatesSlop.defects_sample || []).map((d) => d.message).join('\n');
    assert.match(slopDefectText, /distinct font sizes above the fold/i);
    assert.match(slopDefectText, /Hero <h1> wraps to \d+ lines/i);
    assert.match(slopDefectText, /Hand-drawn inline SVG UI mockup detected/i);

    // 9. v1.2 Below-the-fold & Anti-Slop 2026 v2 positive detection (non-gate telemetry & Design defects)
    const gatesSlopV2Res = await client.request('tools/call', {
      name: 'brandon_gates',
      arguments: { url: fixture.slop2026V2Url, widths: [1440] },
    });
    assert.equal(gatesSlopV2Res.result.isError, false);
    const gatesSlopV2 = JSON.parse(gatesSlopV2Res.result.content[0].text);
    assert.equal(
      gatesSlopV2.verdict,
      'PASS',
      `v1.2 slop telemetry/Design defects must not fail hard launch gates, got: ${JSON.stringify(gatesSlopV2.gates_failed)}`
    );
    const slopV2 = gatesSlopV2.anti_slop_2026;
    assert.ok(slopV2, 'slop-2026-v2 fixture should include anti_slop_2026');
    assert.ok(slopV2.maxViewportFontSizeCount > 5, `Expected maxViewportFontSizeCount > 5, got ${slopV2.maxViewportFontSizeCount}`);
    assert.ok(slopV2.worstViewportBand && slopV2.worstViewportBand.bandIndex >= 1, `Expected worstViewportBand below fold, got ${JSON.stringify(slopV2.worstViewportBand)}`);
    assert.ok(
      slopV2.overloadedBands.some((b) => b.bandIndex >= 1 && b.count > 5),
      `Expected overloaded below-the-fold band, got ${JSON.stringify(slopV2.overloadedBands)}`
    );
    assert.ok(slopV2.microTypeSteps.count >= 2, `Expected >=2 microTypeSteps, got ${JSON.stringify(slopV2.microTypeSteps)}`);
    assert.equal(slopV2.repeatedSplitHeaders.count, 2, `Expected 2 repeatedSplitHeaders, got ${JSON.stringify(slopV2.repeatedSplitHeaders)}`);
    assert.equal(slopV2.ctaPrimaryColors.count, 3, `Expected 3 ctaPrimaryColors, got ${JSON.stringify(slopV2.ctaPrimaryColors)}`);
    assert.ok(slopV2.accentOverloadBands.length >= 1, `Expected >=1 accentOverloadBands, got ${JSON.stringify(slopV2.accentOverloadBands)}`);
    assert.ok(slopV2.decorativeEmojisInUi.count >= 2, `Expected >=2 decorativeEmojisInUi, got ${JSON.stringify(slopV2.decorativeEmojisInUi)}`);
    assert.ok(slopV2.decorativeEmojisInUi.highPriorityCount >= 1, `Expected >=1 highPriority emoji in button, got ${JSON.stringify(slopV2.decorativeEmojisInUi)}`);
    assert.equal(slopV2.unattributedHeroStats.count, 3, `Expected 3 unattributed hero stats (ignoring cited 99.99%*), got ${JSON.stringify(slopV2.unattributedHeroStats)}`);
    const slopV2DefectText = (gatesSlopV2.defects_sample || []).map((d) => d.message).join('\n');
    assert.match(slopV2DefectText, /Below-the-fold viewport band/i);
    assert.match(slopV2DefectText, /micro type steps detected/i);
    assert.match(slopV2DefectText, /Repeated AI split section headers/i);
    assert.match(slopV2DefectText, /distinct chromatic CTA fill colors/i);
    assert.match(slopV2DefectText, /Accent overload in viewport band/i);
    assert.match(slopV2DefectText, /Decorative emojis in UI chrome/i);

    // 10. v1.2 Negative / non-false-positive checks (clean <=5-size page, 1 split header, <code>undefined</code>, cited stats, UI glyphs)
    const gatesCleanV2Res = await client.request('tools/call', {
      name: 'brandon_gates',
      arguments: { url: fixture.cleanV2Url, widths: [1440] },
    });
    assert.equal(gatesCleanV2Res.result.isError, false);
    const gatesCleanV2 = JSON.parse(gatesCleanV2Res.result.content[0].text);
    assert.equal(
      gatesCleanV2.verdict,
      'PASS',
      `Clean v2 page with <code>undefined</code>/<pre>NaN</pre> must PASS unfinished gate, got: ${JSON.stringify(gatesCleanV2.gates_failed)}`
    );
    const cleanV2 = gatesCleanV2.anti_slop_2026;
    assert.ok(cleanV2.maxViewportFontSizeCount <= 5, `Expected <=5 maxViewportFontSizeCount, got ${cleanV2.maxViewportFontSizeCount}`);
    assert.deepEqual(cleanV2.overloadedBands, []);
    assert.equal(cleanV2.microTypeSteps.count, 0, `Expected 0 microTypeSteps, got ${JSON.stringify(cleanV2.microTypeSteps)}`);
    assert.equal(cleanV2.repeatedSplitHeaders.count, 1, `Expected 1 deliberate split header, got ${JSON.stringify(cleanV2.repeatedSplitHeaders)}`);
    assert.equal(cleanV2.ctaPrimaryColors.count, 1, `Expected 1 primary CTA color, got ${JSON.stringify(cleanV2.ctaPrimaryColors)}`);
    assert.deepEqual(cleanV2.accentOverloadBands, []);
    assert.equal(cleanV2.decorativeEmojisInUi.count, 0, `UI glyphs (→, ↗, ©, ✓) must not count as decorative emojis, got ${JSON.stringify(cleanV2.decorativeEmojisInUi)}`);
    assert.equal(cleanV2.unattributedHeroStats.count, 0, `Cited hero stat must not count as unattributed, got ${JSON.stringify(cleanV2.unattributedHeroStats)}`);
    const cleanV2DefectText = (gatesCleanV2.defects_sample || []).map((d) => d.message).join('\n');
    assert.doesNotMatch(cleanV2DefectText, /Repeated AI split section headers/i);
    assert.doesNotMatch(cleanV2DefectText, /Below-the-fold viewport band/i);
    assert.doesNotMatch(cleanV2DefectText, /Accent overload/i);
    assert.doesNotMatch(cleanV2DefectText, /Decorative emojis/i);

    // 11. v1.2 Hard placeholder-leak launch gate
    const gatesPlaceholderRes = await client.request('tools/call', {
      name: 'brandon_gates',
      arguments: { url: fixture.placeholderLeakUrl, widths: [1440] },
    });
    assert.equal(gatesPlaceholderRes.result.isError, false);
    const gatesPlaceholder = JSON.parse(gatesPlaceholderRes.result.content[0].text);
    assert.equal(gatesPlaceholder.verdict, 'FIX');
    const unfinishedGate = gatesPlaceholder.gates_failed.find((g) => g.id === 'unfinished');
    assert.ok(unfinishedGate, `Expected unfinished hard gate on leaked placeholders, got: ${JSON.stringify(gatesPlaceholder.gates_failed)}`);
    assert.match(unfinishedGate.defect, /placeholders\s+[1-9]/i);
    assert.match(unfinishedGate.defect, /\{\{user_name\}\}|\[CEO_NAME\]/);
  } finally {
    await client.close();
    await fixture.close();
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});
