import fs from 'node:fs';
import path from 'node:path';
import { AUTO_DISCOVER_RULE_PATHS, PACKAGE_NAME } from './constants.mjs';
import { runInitRules } from './tools.mjs';
import {
  scanRepoDesignTokens,
  generateScannedDesignMd,
  formatScanSummary,
} from './scanner.mjs';
import {
  assertNotSymlink,
  assertSafePackageSpec,
  atomicWriteFileSync,
} from './security.mjs';

export const SUPPORTED_PROVIDERS = ['claude', 'cursor', 'copilot', 'codex'];

export const PROVIDER_CONFIGS = {
  claude: {
    id: 'claude',
    label: 'Claude Code (.mcp.json)',
    relPath: '.mcp.json',
    format: 'json',
    rootKey: 'mcpServers',
    entry: (pkg) => ({
      command: 'npx',
      args: ['-y', pkg],
      env: {
        ANTHROPIC_API_KEY: '${ANTHROPIC_API_KEY:-}',
        OPENAI_API_KEY: '${OPENAI_API_KEY:-}',
        GEMINI_API_KEY: '${GEMINI_API_KEY:-}',
        OPENROUTER_API_KEY: '${OPENROUTER_API_KEY:-}',
      },
    }),
  },
  cursor: {
    id: 'cursor',
    label: 'Cursor (.cursor/mcp.json)',
    relPath: '.cursor/mcp.json',
    format: 'json',
    rootKey: 'mcpServers',
    entry: (pkg) => ({
      command: 'npx',
      args: ['-y', pkg],
      env: {
        ANTHROPIC_API_KEY: '${env:ANTHROPIC_API_KEY}',
        OPENAI_API_KEY: '${env:OPENAI_API_KEY}',
        GEMINI_API_KEY: '${env:GEMINI_API_KEY}',
        OPENROUTER_API_KEY: '${env:OPENROUTER_API_KEY}',
      },
    }),
  },
  copilot: {
    id: 'copilot',
    label: 'GitHub Copilot (.vscode/mcp.json)',
    relPath: '.vscode/mcp.json',
    format: 'json',
    rootKey: 'servers',
    entry: (pkg) => ({
      type: 'stdio',
      command: 'npx',
      args: ['-y', pkg],
      env: {
        ANTHROPIC_API_KEY: '${env:ANTHROPIC_API_KEY}',
        OPENAI_API_KEY: '${env:OPENAI_API_KEY}',
        GEMINI_API_KEY: '${env:GEMINI_API_KEY}',
        OPENROUTER_API_KEY: '${env:OPENROUTER_API_KEY}',
      },
    }),
  },
  codex: {
    id: 'codex',
    label: 'Codex (.codex/config.toml)',
    relPath: '.codex/config.toml',
    format: 'toml',
    sectionHeader: '[mcp_servers.brandon]',
    block: (pkg) =>
      `[mcp_servers.brandon]\ncommand = "npx"\nargs = ["-y", ${JSON.stringify(String(pkg))}]\n`,
  },
};

function exists(filePath) {
  try {
    fs.accessSync(filePath);
    return true;
  } catch {
    return false;
  }
}

export function detectProviders(targetDir) {
  const detected = ['claude'];
  if (exists(path.join(targetDir, '.cursor'))) detected.push('cursor');
  if (exists(path.join(targetDir, '.vscode')) || exists(path.join(targetDir, '.github'))) {
    detected.push('copilot');
  }
  if (exists(path.join(targetDir, '.codex'))) detected.push('codex');
  return detected;
}

export function resolveProviders(rawProviders, targetDir) {
  if (!rawProviders) {
    return { providers: detectProviders(targetDir), autoDetected: true };
  }
  const tokens = String(rawProviders)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  if (tokens.length === 0) {
    return { providers: detectProviders(targetDir), autoDetected: true };
  }

  if (tokens.includes('all')) {
    return { providers: [...SUPPORTED_PROVIDERS], autoDetected: false };
  }

  const normalized = [];
  for (const token of tokens) {
    const alias =
      token === 'vscode' || token === 'github-copilot'
        ? 'copilot'
        : token === 'claude-code'
          ? 'claude'
          : token;
    if (!PROVIDER_CONFIGS[alias]) {
      throw new Error(
        `Unknown provider "${token}". Supported: ${SUPPORTED_PROVIDERS.join(', ')}, all`
      );
    }
    if (!normalized.includes(alias)) normalized.push(alias);
  }
  return { providers: normalized, autoDetected: false };
}

function detectExistingRules(targetDir) {
  for (const rel of AUTO_DISCOVER_RULE_PATHS) {
    const abs = path.join(targetDir, rel);
    if (exists(abs)) {
      return rel.split(path.sep).join('/');
    }
  }
  return null;
}

export function detectDesignLayers(targetDir) {
  const designFile = exists(path.join(targetDir, 'DESIGN.md')) ? 'DESIGN.md' : null;
  let policyFile = null;
  for (const rel of ['brandon.md', path.join('.brandon', 'rules.md')]) {
    if (exists(path.join(targetDir, rel))) {
      policyFile = rel.split(path.sep).join('/');
      break;
    }
  }
  return {
    design_detected: designFile,
    policy_detected: policyFile,
    rules_detected: detectExistingRules(targetDir),
  };
}

function upsertJsonProvider(targetDir, spec, pkgName, { force, dryRun }) {
  const absPath = path.join(targetDir, ...spec.relPath.split('/'));
  const fileExists = exists(absPath);
  let doc = {};

  if (fileExists) {
    assertNotSymlink(absPath, spec.relPath);
    const raw = fs.readFileSync(absPath, 'utf8').trim();
    if (raw) {
      try {
        doc = JSON.parse(raw);
      } catch {
        return {
          provider: spec.id,
          label: spec.label,
          path: spec.relPath,
          status: 'skipped',
          reason:
            'Existing file is not strict JSON (e.g. contains comments); add the "brandon" MCP entry manually to preserve formatting.',
        };
      }
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
        return {
          provider: spec.id,
          label: spec.label,
          path: spec.relPath,
          status: 'skipped',
          reason: 'Existing JSON root is not an object; add the "brandon" MCP entry manually.',
        };
      }
    }
  }

  const existingContainer = doc[spec.rootKey];
  if (
    existingContainer !== undefined &&
    (!existingContainer || typeof existingContainer !== 'object' || Array.isArray(existingContainer))
  ) {
    return {
      provider: spec.id,
      label: spec.label,
      path: spec.relPath,
      status: 'skipped',
      reason: `Existing "${spec.rootKey}" field is not an object; add the "brandon" entry manually.`,
    };
  }

  const container = existingContainer ? { ...existingContainer } : {};
  const hadBrandon = Object.prototype.hasOwnProperty.call(container, 'brandon');

  if (hadBrandon && !force) {
    return {
      provider: spec.id,
      label: spec.label,
      path: spec.relPath,
      status: 'unchanged',
      reason: '"brandon" MCP entry already configured (pass --force to update).',
    };
  }

  container.brandon = spec.entry(pkgName);
  const nextDoc = { ...doc, [spec.rootKey]: container };
  const serialized = `${JSON.stringify(nextDoc, null, 2)}\n`;

  if (!dryRun) {
    const parentDir = path.dirname(absPath);
    assertNotSymlink(parentDir, path.dirname(spec.relPath));
    assertNotSymlink(absPath, spec.relPath);
    fs.mkdirSync(parentDir, { recursive: true });
    atomicWriteFileSync(absPath, serialized);
  }

  return {
    provider: spec.id,
    label: spec.label,
    path: spec.relPath,
    status: fileExists ? (hadBrandon ? 'updated' : 'merged') : 'created',
  };
}

function upsertTomlProvider(targetDir, spec, pkgName, { force, dryRun }) {
  const absPath = path.join(targetDir, ...spec.relPath.split('/'));
  const fileExists = exists(absPath);
  const block = spec.block(pkgName);
  const headerRe = /^\s*\[mcp_servers\.brandon\]\s*$/m;

  if (!fileExists) {
    if (!dryRun) {
      const parentDir = path.dirname(absPath);
      assertNotSymlink(parentDir, path.dirname(spec.relPath));
      assertNotSymlink(absPath, spec.relPath);
      fs.mkdirSync(parentDir, { recursive: true });
      atomicWriteFileSync(absPath, block);
    }
    return {
      provider: spec.id,
      label: spec.label,
      path: spec.relPath,
      status: 'created',
    };
  }

  assertNotSymlink(absPath, spec.relPath);
  const raw = fs.readFileSync(absPath, 'utf8');
  const match = headerRe.exec(raw);
  if (match && !force) {
    return {
      provider: spec.id,
      label: spec.label,
      path: spec.relPath,
      status: 'unchanged',
      reason: '[mcp_servers.brandon] already configured (pass --force to update).',
    };
  }

  let next;
  if (match) {
    const start = match.index;
    const afterHeader = start + match[0].length;
    const rest = raw.slice(afterHeader);
    const nextSection = rest.search(/^\s*\[/m);
    const end = nextSection === -1 ? raw.length : afterHeader + nextSection;
    const before = raw.slice(0, start).replace(/\s*$/, '');
    const after = raw.slice(end).replace(/^\s*/, '');
    next = [before, block.trimEnd(), after].filter(Boolean).join('\n\n') + '\n';
  } else {
    const trimmed = raw.replace(/\s*$/, '');
    next = trimmed ? `${trimmed}\n\n${block}` : block;
  }

  if (!dryRun) {
    const parentDir = path.dirname(absPath);
    assertNotSymlink(parentDir, path.dirname(spec.relPath));
    assertNotSymlink(absPath, spec.relPath);
    fs.mkdirSync(parentDir, { recursive: true });
    atomicWriteFileSync(absPath, next);
  }

  return {
    provider: spec.id,
    label: spec.label,
    path: spec.relPath,
    status: match ? 'updated' : 'merged',
  };
}

export async function runInstall({
  dir = process.cwd(),
  providers: rawProviders,
  with_rules = false,
  scan_design = false,
  rules_mode = 'auto',
  force = false,
  dry_run = false,
  package_name = PACKAGE_NAME,
} = {}) {
  const safePackageName = assertSafePackageSpec(package_name);
  const targetDir = path.resolve(dir);
  const { providers, autoDetected } = resolveProviders(rawProviders, targetDir);

  const results = [];
  for (const id of providers) {
    const spec = PROVIDER_CONFIGS[id];
    if (spec.format === 'json') {
      results.push(upsertJsonProvider(targetDir, spec, safePackageName, { force, dryRun: dry_run }));
    } else {
      results.push(upsertTomlProvider(targetDir, spec, safePackageName, { force, dryRun: dry_run }));
    }
  }

  const scan = scanRepoDesignTokens(targetDir);
  const scanSummary = {
    stack: scan.stack,
    fonts: scan.fonts,
    colors_count: scan.colors.length,
    fallback_hexes_count: scan.fallbackHexes.length,
    radii_count: scan.radii.length,
    files_scanned: scan.filesScanned,
    detected_count: scan.detectedCount,
    summary_line: formatScanSummary(scan),
  };

  let { design_detected: designDetected, policy_detected: policyDetected, rules_detected: rulesDetected } =
    detectDesignLayers(targetDir);
  let designAction = null;
  let rulesAction = null;

  if (scan_design) {
    if (!designDetected || force) {
      const content = generateScannedDesignMd(scan);
      if (dry_run) {
        designAction = {
          path: 'DESIGN.md',
          status: designDetected ? 'would_overwrite' : 'would_create',
          bytes: Buffer.byteLength(content, 'utf8'),
        };
      } else {
        const designTarget = path.join(targetDir, 'DESIGN.md');
        assertNotSymlink(designTarget, 'DESIGN.md');
        atomicWriteFileSync(designTarget, content);
        designAction = {
          path: 'DESIGN.md',
          status: 'created',
          bytes: Buffer.byteLength(content, 'utf8'),
        };
        designDetected = 'DESIGN.md';
        if (!rulesDetected) rulesDetected = 'DESIGN.md';
      }
    } else {
      designAction = { path: designDetected, status: 'unchanged' };
    }
  }

  if (with_rules) {
    const hasDesignNow = Boolean(designDetected) || designAction?.status === 'would_create';
    const effectiveMode = rules_mode === 'auto' ? (hasDesignNow ? 'policy' : 'full') : rules_mode;
    if (!policyDetected || force) {
      if (dry_run) {
        rulesAction = {
          path: 'brandon.md',
          mode: effectiveMode,
          status: policyDetected ? 'would_overwrite' : 'would_create',
        };
      } else {
        const res = await runInitRules({
          dir: targetDir,
          overwrite: Boolean(force),
          mode: effectiveMode,
        });
        rulesAction = { path: res.path, mode: res.mode, status: 'created', bytes: res.bytes };
        policyDetected = res.path;
        rulesDetected = res.path;
      }
    } else {
      rulesAction = { path: policyDetected, status: 'unchanged' };
    }
  }

  return {
    package: safePackageName,
    dry_run: Boolean(dry_run),
    auto_detected: autoDetected,
    providers,
    results,
    rules_detected: rulesDetected,
    design_detected: designDetected,
    policy_detected: policyDetected,
    design_action: designAction,
    rules_action: rulesAction,
    scan_summary: scanSummary,
  };
}
