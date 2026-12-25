import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FIXTURE_BRAND_RULES, startFixtureServer } from './fixtures.mjs';
import { formatTargetLabel, renderWaveFrame, startCliProgress } from '../src/progress.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BIN_PATH = path.resolve(__dirname, '../bin/brandon-mcp.mjs');

function runBin(args, { env = process.env, stdinText = undefined } = {}) {
  return new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      [BIN_PATH, ...args],
      { env, timeout: 90000, maxBuffer: 10 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : 2) : 0;
        resolve({ code, stdout, stderr });
      }
    );
    if (stdinText !== undefined && child.stdin) {
      child.stdin.write(stdinText);
      child.stdin.end();
    }
  });
}

test('CLI exit codes & JSON contract for init-rules, gates, and audit --dry-run', async () => {
  const fixture = await startFixtureServer();
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brandon-cli-e2e-'));

  try {
    // 1. init-rules exit 0, duplicate without --overwrite exit 2
    const homeDir = os.homedir();
    const macUsersPrefix = path.posix.join('/', 'Users', '');
    const initOk = await runBin(['init-rules', `--dir=${workDir}`, '--json']);
    assert.equal(initOk.code, 0, initOk.stderr);
    assert.equal(initOk.stdout.includes(homeDir), false, 'init-rules JSON must not leak home dir');
    assert.equal(initOk.stdout.includes(macUsersPrefix), false, 'init-rules JSON must not leak host home prefix');
    const initData = JSON.parse(initOk.stdout);
    assert.equal(initData.created, true);

    const initDup = await runBin(['init-rules', `--dir=${workDir}`]);
    assert.equal(initDup.code, 2);

    fs.writeFileSync(path.join(workDir, 'brandon.md'), FIXTURE_BRAND_RULES, 'utf8');

    // 2. gates PASS => exit 0
    const gatesPass = await runBin(['gates', fixture.passUrl, '--widths=1440,390', '--json']);
    assert.equal(gatesPass.code, 0, gatesPass.stderr);
    const gatesPassJson = JSON.parse(gatesPass.stdout);
    assert.equal(gatesPassJson.verdict, 'PASS');
    assert.equal(gatesPassJson.gates_checked.length, 14);
    assert.equal(gatesPassJson.gates_summary.passed, 14);
    assert.equal(gatesPassJson.gates_summary.failed, 0);

    // 2b. human gates PASS output prints full gate checklist + runnable CLI audit command
    const gatesPassHuman = await runBin(['gates', fixture.passUrl, '--widths=1440']);
    assert.equal(gatesPassHuman.code, 0, gatesPassHuman.stderr);
    assert.match(gatesPassHuman.stdout, /Page Gates \(14\/14\):/);
    assert.match(gatesPassHuman.stdout, /✓ Page load/);
    assert.match(gatesPassHuman.stdout, /✓ WCAG AA contrast/);
    assert.match(gatesPassHuman.stdout, /Next:.*npx getbrandon audit /);
    assert.match(gatesPassHuman.stdout, /ANTHROPIC_API_KEY.*OPENAI_API_KEY.*GEMINI_API_KEY.*OPENROUTER_API_KEY/);
    assert.equal(gatesPassHuman.stdout.includes('brandon_audit'), false);
    assert.equal(gatesPassHuman.stderr, '', 'non-TTY stderr must stay silent');

    // 3. gates FIX => exit 1
    const gatesFail = await runBin(['gates', fixture.brokenUrl, '--widths=1440,390', '--json']);
    assert.equal(gatesFail.code, 1, gatesFail.stderr);
    const gatesFailJson = JSON.parse(gatesFail.stdout);
    assert.equal(gatesFailJson.verdict, 'FIX');
    assert.ok(gatesFailJson.gates_failed.length >= 3);

    // 4. audit --dry-run --ensemble PASS => exit 0, 3 models averaged
    const auditPass = await runBin([
      'audit',
      fixture.passUrl,
      `--cwd=${workDir}`,
      '--ensemble',
      '--dry-run',
      '--json',
    ]);
    assert.equal(auditPass.code, 0, auditPass.stderr);
    const auditPassJson = JSON.parse(auditPass.stdout);
    assert.equal(auditPassJson.verdict, 'PASS');
    assert.equal(auditPassJson.usage.models.length, 3);
    assert.equal(auditPassJson.rules_applied.active, true);
    assert.equal(auditPassJson.rules_applied.path, 'brandon.md');
    assert.equal(auditPass.stdout.includes(homeDir), false, 'CLI audit JSON must not leak home dir');
    assert.equal(auditPass.stdout.includes(macUsersPrefix), false, 'CLI audit JSON must not leak host home prefix');

    // 5. audit --dry-run on broken page with --max-blockers=3 => exit 1 and strictly capped <= 3
    const auditFail = await runBin([
      'audit',
      fixture.brokenUrl,
      `--cwd=${workDir}`,
      '--max-blockers=3',
      '--dry-run',
      '--json',
    ]);
    assert.equal(auditFail.code, 1, auditFail.stderr);
    const auditFailJson = JSON.parse(auditFail.stdout);
    assert.equal(auditFailJson.verdict, 'FIX');
    assert.ok(auditFailJson.blockers.length >= 1 && auditFailJson.blockers.length <= 3);

    // 6. audit without any API key and without --dry-run => exit 2
    const auditNoKey = await runBin(['audit', fixture.passUrl], {
      env: {
        ...process.env,
        BRANDON_NO_CREDENTIALS: '1',
        OPENROUTER_API_KEY: '',
        ANTHROPIC_API_KEY: '',
        OPENAI_API_KEY: '',
        GEMINI_API_KEY: '',
        GOOGLE_API_KEY: '',
      },
    });
    assert.equal(auditNoKey.code, 2);
    assert.match(auditNoKey.stderr, /ANTHROPIC_API_KEY/);
    assert.match(auditNoKey.stderr, /OPENROUTER_API_KEY/);

    // 7. audit with unknown --provider => exit 2
    const auditBadProvider = await runBin(['audit', fixture.passUrl, '--provider=bogus']);
    assert.equal(auditBadProvider.code, 2);
    assert.match(auditBadProvider.stderr, /Unknown provider/);
  } finally {
    await fixture.close();
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('CLI install wires MCP safely across providers and init aliases init-rules', async () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brandon-install-e2e-'));
  const homeDir = os.homedir();
  const macUsersPrefix = path.posix.join('/', 'Users', '');

  try {
    // Seed existing Cursor & VS Code configs with another server + an existing DESIGN.md
    fs.mkdirSync(path.join(workDir, '.cursor'), { recursive: true });
    fs.mkdirSync(path.join(workDir, '.vscode'), { recursive: true });
    fs.writeFileSync(
      path.join(workDir, '.cursor', 'mcp.json'),
      JSON.stringify({ mcpServers: { existing: { command: 'node', args: ['a.js'] } } }, null, 2),
      'utf8'
    );
    fs.writeFileSync(
      path.join(workDir, '.vscode', 'mcp.json'),
      '// jsonc comment should not be overwritten\n{ "servers": {} }\n',
      'utf8'
    );
    fs.writeFileSync(path.join(workDir, 'DESIGN.md'), '# Design Contract\n', 'utf8');

    // 1. Auto-detect install with --dry-run leaves disk untouched
    const dryRun = await runBin(['install', `--dir=${workDir}`, '--dry-run', '--json']);
    assert.equal(dryRun.code, 0, dryRun.stderr);
    const dryJson = JSON.parse(dryRun.stdout);
    assert.equal(dryJson.dry_run, true);
    assert.deepEqual(dryJson.providers, ['claude', 'cursor', 'copilot']);
    assert.equal(dryJson.rules_detected, 'DESIGN.md');
    assert.equal(fs.existsSync(path.join(workDir, '.mcp.json')), false);

    // 2. Real install creates .mcp.json, merges .cursor/mcp.json preserving existing server, skips invalid JSONC .vscode/mcp.json
    const first = await runBin(['install', `--dir=${workDir}`, '--json']);
    assert.equal(first.code, 0, first.stderr);
    assert.equal(first.stdout.includes(homeDir), false, 'install JSON must not leak home dir');
    assert.equal(first.stdout.includes(macUsersPrefix), false, 'install JSON must not leak host home prefix');
    const firstJson = JSON.parse(first.stdout);
    assert.equal(firstJson.package, 'getbrandon');

    const byProvider = Object.fromEntries(firstJson.results.map((r) => [r.provider, r]));
    assert.equal(byProvider.claude.status, 'created');
    assert.equal(byProvider.cursor.status, 'merged');
    assert.equal(byProvider.copilot.status, 'skipped');

    const claudeCfg = JSON.parse(fs.readFileSync(path.join(workDir, '.mcp.json'), 'utf8'));
    assert.deepEqual(claudeCfg.mcpServers.brandon.args, ['-y', 'getbrandon']);
    assert.equal(claudeCfg.mcpServers.brandon.env.ANTHROPIC_API_KEY, '${ANTHROPIC_API_KEY:-}');
    assert.equal(claudeCfg.mcpServers.brandon.env.OPENAI_API_KEY, '${OPENAI_API_KEY:-}');
    assert.equal(claudeCfg.mcpServers.brandon.env.GEMINI_API_KEY, '${GEMINI_API_KEY:-}');
    assert.equal(claudeCfg.mcpServers.brandon.env.OPENROUTER_API_KEY, '${OPENROUTER_API_KEY:-}');

    const cursorCfg = JSON.parse(fs.readFileSync(path.join(workDir, '.cursor', 'mcp.json'), 'utf8'));
    assert.ok(cursorCfg.mcpServers.existing, 'existing Cursor MCP server must be preserved');
    assert.deepEqual(cursorCfg.mcpServers.brandon.args, ['-y', 'getbrandon']);
    assert.equal(cursorCfg.mcpServers.brandon.env.OPENAI_API_KEY, '${env:OPENAI_API_KEY}');

    // 3. Re-running is idempotent unless --force is passed
    const second = await runBin(['install', `--dir=${workDir}`, '--providers=claude,codex', '--json']);
    assert.equal(second.code, 0, second.stderr);
    const secondByProvider = Object.fromEntries(JSON.parse(second.stdout).results.map((r) => [r.provider, r]));
    assert.equal(secondByProvider.claude.status, 'unchanged');
    assert.equal(secondByProvider.codex.status, 'created');
    const codexToml = fs.readFileSync(path.join(workDir, '.codex', 'config.toml'), 'utf8');
    assert.match(codexToml, /\[mcp_servers\.brandon\]/);
    assert.match(codexToml, /args = \["-y", "getbrandon"\]/);

    const forced = await runBin(['install', `--dir=${workDir}`, '--providers=claude,codex', '--force', '--json']);
    assert.equal(forced.code, 0, forced.stderr);
    const forcedByProvider = Object.fromEntries(JSON.parse(forced.stdout).results.map((r) => [r.provider, r]));
    assert.equal(forcedByProvider.claude.status, 'updated');
    assert.equal(forcedByProvider.codex.status, 'updated');

    // 4. Unknown provider returns exit 2
    const badProvider = await runBin(['install', `--dir=${workDir}`, '--providers=nope']);
    assert.equal(badProvider.code, 2);
    assert.match(badProvider.stderr, /Unknown provider/);

    // 5. `init` works as clean alias for `init-rules`
    const initDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brandon-init-alias-'));
    try {
      const initAlias = await runBin(['init', `--dir=${initDir}`, '--json']);
      assert.equal(initAlias.code, 0, initAlias.stderr);
      assert.equal(JSON.parse(initAlias.stdout).created, true);
      assert.equal(fs.existsSync(path.join(initDir, 'brandon.md')), true);
    } finally {
      fs.rmSync(initDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('CLI ASCII ocean-wave progress renders on TTY only and cleans up cleanly', () => {
  const f0 = renderWaveFrame(0);
  const f4 = renderWaveFrame(4);
  assert.equal(f0.length, 12);
  assert.notEqual(f0, f4);
  assert.equal(formatTargetLabel('https://getbrandon.io/'), 'getbrandon.io');
  assert.equal(formatTargetLabel('http://localhost:3000/pricing'), 'localhost:3000/pricing');

  // Non-TTY stream stays completely silent
  const nonTtyChunks = [];
  const silent = startCliProgress({
    stream: { isTTY: false, write: (s) => nonTtyChunks.push(s) },
    env: {},
    initialLabel: 'launch gates',
  });
  assert.equal(silent.active, false);
  silent.update('still quiet');
  silent.stop();
  assert.equal(nonTtyChunks.length, 0);

  // CI=true stays completely silent even on a TTY
  const ciChunks = [];
  const ciProg = startCliProgress({
    stream: { isTTY: true, columns: 100, write: (s) => ciChunks.push(s) },
    env: { CI: 'true' },
    initialLabel: 'launch gates',
  });
  assert.equal(ciProg.active, false);
  ciProg.stop();
  assert.equal(ciChunks.length, 0);

  // Interactive TTY renders wave + brandon + stage and clears line on stop()
  const ttyChunks = [];
  const live = startCliProgress({
    stream: { isTTY: true, columns: 100, write: (s) => ttyChunks.push(s) },
    env: { NO_COLOR: '1' },
    initialLabel: 'launch gates · getbrandon.io',
    intervalMs: 10000,
  });
  assert.equal(live.active, true);
  assert.match(ttyChunks[0], /brandon · launch gates · getbrandon\.io/);
  assert.equal(ttyChunks[0].includes('\x1b[38;'), false, 'NO_COLOR must suppress color escapes');
  live.update('vision critic · claude-sonnet-5.5');
  assert.match(ttyChunks[1], /vision critic · claude-sonnet-5\.5/);
  live.stop();
  assert.equal(ttyChunks.at(-1), '\r\x1b[2K');
});

test('v0.4.3 CLI auth, install --scan/--dry-run Cobalt UX, and honest dry-run/no-rules audit callouts', async () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brandon-cli-043-'));
  const credPath = path.join(workDir, 'creds', 'credentials.json');
  const fixture = await startFixtureServer();
  const homeDir = os.homedir();

  try {
    // 1. `auth --provider=openrouter --stdin --json`, `auth status --json`, `auth clear --json`
    const isolatedEnv = {
      ...process.env,
      BRANDON_CREDENTIALS_PATH: credPath,
      OPENROUTER_API_KEY: '',
      ANTHROPIC_API_KEY: '',
      OPENAI_API_KEY: '',
      GEMINI_API_KEY: '',
      GOOGLE_API_KEY: '',
    };
    const saveRes = await runBin(['auth', '--provider=openrouter', '--stdin', '--json'], {
      env: isolatedEnv,
      stdinText: 'sk-or-v1-testsecret9876\n',
    });
    assert.equal(saveRes.code, 0, saveRes.stderr);
    assert.equal(saveRes.stdout.includes('testsecret'), false, 'auth save must never echo raw key');
    assert.equal(saveRes.stdout.includes(homeDir), false, 'auth save JSON must never leak home dir');
    const saveJson = JSON.parse(saveRes.stdout);
    assert.equal(saveJson.provider, 'openrouter');
    assert.ok(saveJson.masked.endsWith('9876'));

    const statusRes = await runBin(['auth', 'status', '--json'], { env: isolatedEnv });
    assert.equal(statusRes.code, 0, statusRes.stderr);
    assert.equal(statusRes.stdout.includes('testsecret'), false);
    const statusJson = JSON.parse(statusRes.stdout);
    const orRow = statusJson.providers.find((p) => p.provider === 'openrouter');
    assert.equal(orRow.configured, true);
    assert.equal(orRow.source, 'credentials');

    const clearRes = await runBin(['auth', 'clear', '--json'], { env: isolatedEnv });
    assert.equal(clearRes.code, 0, clearRes.stderr);
    assert.deepEqual(JSON.parse(clearRes.stdout).cleared, ['openrouter']);

    // 2. `install --dry-run` human output: zero `export *_API_KEY=`, mentions `npx getbrandon auth`, zero homeDir
    const repoDir = path.join(workDir, 'sample-app');
    fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(repoDir, 'package.json'),
      JSON.stringify({ dependencies: { astro: '5.0.0' } }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(repoDir, 'src', 'styles.css'),
      ':root { --brand: #1F4FFF; --ink: #0F172A; } body { font-family: "Inter", sans-serif; }\n',
      'utf8'
    );

    const dryInstall = await runBin(['install', `--dir=${repoDir}`, '--providers=claude', '--dry-run'], {
      env: { ...isolatedEnv, BRANDON_NO_CREDENTIALS: '1', NO_COLOR: '1' },
    });
    assert.equal(dryInstall.code, 0, dryInstall.stderr);
    assert.match(dryInstall.stdout, /brandon · setup/);
    assert.match(dryInstall.stdout, /DRY RUN/);
    assert.match(dryInstall.stdout, /npx getbrandon auth/);
    assert.equal(/export\s+[A-Z0-9_]+_API_KEY=/.test(dryInstall.stdout), false, 'install must never suggest export KEY= in shell history');
    assert.equal(dryInstall.stdout.includes(homeDir), false, 'install output must not leak home dir');

    // 3. `install --scan --with-rules` writes both scanned DESIGN.md and layered policy brandon.md
    const scanInstall = await runBin(
      ['install', `--dir=${repoDir}`, '--providers=claude', '--scan', '--with-rules', '--json'],
      { env: { ...isolatedEnv, BRANDON_NO_CREDENTIALS: '1' } }
    );
    assert.equal(scanInstall.code, 0, scanInstall.stderr);
    const scanJson = JSON.parse(scanInstall.stdout);
    assert.equal(scanJson.design_action.status, 'created');
    assert.equal(scanJson.rules_action.status, 'created');
    assert.equal(scanJson.rules_action.mode, 'policy');
    assert.equal(fs.existsSync(path.join(repoDir, 'DESIGN.md')), true);
    assert.equal(fs.existsSync(path.join(repoDir, 'brandon.md')), true);
    assert.match(fs.readFileSync(path.join(repoDir, 'DESIGN.md'), 'utf8'), /#1F4FFF/i);

    // 4. `audit --dry-run` human output (without rules) shows DRY RUN · SIMULATED + Gate ship + honest callout + generic baseline label
    const dryAuditHuman = await runBin(
      ['audit', `${fixture.baseUrl}/pass`, '--widths=1440', '--dry-run'],
      { env: { ...isolatedEnv, BRANDON_NO_CREDENTIALS: '1', NO_COLOR: '1' } }
    );
    assert.equal(dryAuditHuman.code, 0, dryAuditHuman.stderr);
    assert.match(dryAuditHuman.stdout, /DRY RUN · SIMULATED/);
    assert.match(dryAuditHuman.stdout, /Gate\s+ship/);
    assert.match(dryAuditHuman.stdout, /Dry run · Simulated visual critique/i);
    assert.match(dryAuditHuman.stdout, /none \(generic craft baseline\)/);
    assert.match(dryAuditHuman.stdout.replace(/\n\s*│\s*/g, ' '), /npx getbrandon auth/);

    // 5. v0.4.4 `gates --rules` deterministically catches NEVER #F7F5F0 with zero API key => exit 1 (FIX)
    const strictRulePath = path.join(workDir, 'strict-brand.md');
    fs.writeFileSync(
      strictRulePath,
      '# Strict Brand Contract\n\n## Forbidden\n- NEVER #F7F5F0 background anywhere\n',
      'utf8'
    );
    const gatesRuleFail = await runBin(
      ['gates', `${fixture.baseUrl}/pass`, '--widths=1440', `--rules=${strictRulePath}`, '--json'],
      { env: { ...isolatedEnv, BRANDON_NO_CREDENTIALS: '1' } }
    );
    assert.equal(gatesRuleFail.code, 1, gatesRuleFail.stderr);
    const gatesRuleJson = JSON.parse(gatesRuleFail.stdout);
    assert.equal(gatesRuleJson.verdict, 'FIX');
    assert.equal(gatesRuleJson.rules_applied.active, true);
    assert.ok(gatesRuleJson.brand_violations.length >= 1);
    assert.equal(gatesRuleJson.blockers[0].source, 'brand_rule');

    // 6. v0.4.4 `audit --gate=award --threshold=9.5 --dry-run` fails with >= 1 blocker (never 0-blocker FIX); invalid --gate exits 2
    const awardGateFail = await runBin(
      ['audit', `${fixture.baseUrl}/pass`, '--widths=1440', '--gate=award', '--threshold=9.5', '--dry-run', '--json'],
      { env: { ...isolatedEnv, BRANDON_NO_CREDENTIALS: '1' } }
    );
    assert.equal(awardGateFail.code, 1, awardGateFail.stderr);
    const awardGateJson = JSON.parse(awardGateFail.stdout);
    assert.equal(awardGateJson.verdict, 'FIX');
    assert.equal(awardGateJson.gate_mode, 'award');
    assert.ok(awardGateJson.blockers.length >= 1, 'award FIX must never return 0 blockers');

    const badGateMode = await runBin(
      ['audit', `${fixture.baseUrl}/pass`, '--gate=bogus', '--dry-run'],
      { env: { ...isolatedEnv, BRANDON_NO_CREDENTIALS: '1' } }
    );
    assert.equal(badGateMode.code, 2);
    assert.match(badGateMode.stderr, /Unsupported gate_mode/i);
  } finally {
    await fixture.close();
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('v0.4.6 CLI supports init --mode=auto|policy|full and --provider=auto / BRANDON_PROVIDER=auto', async () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brandon-cli-046-'));
  const noKeysEnv = {
    ...process.env,
    BRANDON_NO_CREDENTIALS: '1',
    OPENROUTER_API_KEY: '',
    ANTHROPIC_API_KEY: '',
    OPENAI_API_KEY: '',
    GEMINI_API_KEY: '',
    GOOGLE_API_KEY: '',
    BRANDON_PROVIDER: '',
  };

  try {
    // 1. --help documents --mode=auto|policy|full
    const helpRes = await runBin(['--help'], { env: noKeysEnv });
    assert.equal(helpRes.code, 0);
    assert.match(helpRes.stdout, /--mode=auto\|policy\|full/);

    // 2. init --mode=policy without DESIGN.md creates compact policy layer
    const initPolicy = await runBin(['init', `--dir=${workDir}`, '--mode=policy', '--json'], {
      env: noKeysEnv,
    });
    assert.equal(initPolicy.code, 0, initPolicy.stderr);
    const policyJson = JSON.parse(initPolicy.stdout);
    assert.equal(policyJson.mode, 'policy');
    assert.match(fs.readFileSync(path.join(workDir, 'brandon.md'), 'utf8'), /Brandon Policy & Exceptions/);

    // 3. init --mode=full WITH DESIGN.md present creates full standalone contract
    fs.writeFileSync(path.join(workDir, 'DESIGN.md'), '# Design System\n', 'utf8');
    const initFull = await runBin(
      ['init', `--dir=${workDir}`, '--mode=full', '--overwrite', '--json'],
      { env: noKeysEnv }
    );
    assert.equal(initFull.code, 0, initFull.stderr);
    const fullJson = JSON.parse(initFull.stdout);
    assert.equal(fullJson.mode, 'full');
    assert.match(fs.readFileSync(path.join(workDir, 'brandon.md'), 'utf8'), /Brandon Design & Brand Rules/);

    // 4. init --mode=auto WITH DESIGN.md present switches back to compact policy layer
    const initAuto = await runBin(
      ['init', `--dir=${workDir}`, '--mode=auto', '--overwrite', '--json'],
      { env: noKeysEnv }
    );
    assert.equal(initAuto.code, 0, initAuto.stderr);
    assert.equal(JSON.parse(initAuto.stdout).mode, 'policy');

    // 5. init --mode=bogus exits 2 with actionable error
    const initBad = await runBin(['init', `--dir=${workDir}`, '--mode=bogus', '--overwrite'], {
      env: noKeysEnv,
    });
    assert.equal(initBad.code, 2);
    assert.match(initBad.stderr, /Unsupported init mode/i);

    // 6. audit --provider=auto and BRANDON_PROVIDER=auto fail on missing key, NOT "Unknown provider"
    const auditAutoFlag = await runBin(['audit', 'http://127.0.0.1:1', '--provider=auto'], {
      env: noKeysEnv,
    });
    assert.equal(auditAutoFlag.code, 2);
    assert.doesNotMatch(auditAutoFlag.stderr, /Unknown provider/i);
    assert.match(auditAutoFlag.stderr, /No vision API key found/i);

    const auditAutoEnv = await runBin(['audit', 'http://127.0.0.1:1'], {
      env: { ...noKeysEnv, BRANDON_PROVIDER: 'auto' },
    });
    assert.equal(auditAutoEnv.code, 2);
    assert.doesNotMatch(auditAutoEnv.stderr, /Unknown provider/i);
    assert.match(auditAutoEnv.stderr, /No vision API key found/i);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

