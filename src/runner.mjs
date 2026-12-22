import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AUDIT_SCRIPT_PATH,
  DEFAULT_LEGAL,
  DEFAULT_REGION,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_WIDTHS,
} from './constants.mjs';
import { buildSafeChildEnv, validateTargetUrl } from './security.mjs';

const activeTempDirs = new Set();

process.on('exit', () => {
  for (const dir of activeTempDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // best-effort cleanup on process exit
    }
  }
  activeTempDirs.clear();
});

export function createTempEvidenceDir(prefix = 'brandon-mcp-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  activeTempDirs.add(dir);
  return dir;
}

export function cleanupTempEvidenceDir(dir) {
  if (!dir) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } finally {
    activeTempDirs.delete(dir);
  }
}

export function assertValidTargetUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error('Missing required URL. Example: http://localhost:3000 or https://example.com');
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid URL: "${rawUrl}"`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`URL must start with http:// or https:// (got "${parsed.protocol}")`);
  }
  return parsed.href;
}

export function normalizeWidths(widths) {
  if (!widths) return [...DEFAULT_WIDTHS];
  const rawList = Array.isArray(widths)
    ? widths
    : String(widths)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
  const parsed = rawList
    .map((n) => Number.parseInt(String(n), 10))
    .filter((n) => Number.isFinite(n) && n >= 240 && n <= 4096);
  if (parsed.length === 0) {
    throw new Error('widths must contain one or more integers between 240 and 4096 (e.g. 1440,390)');
  }
  return [...new Set(parsed)];
}

export function normalizeRegion(region) {
  if (region == null || region === '') return DEFAULT_REGION;
  const r = String(region).trim().toLowerCase();
  if (r !== 'eu' && r !== 'none') {
    throw new Error(`region must be "eu" or "none" (got "${region}")`);
  }
  return r;
}

export function normalizeLegal(legal) {
  if (legal == null || legal === '') return DEFAULT_LEGAL;
  const l = String(legal).trim().toLowerCase();
  if (!['auto', 'de', 'none'].includes(l)) {
    throw new Error(`legal must be "auto", "de", or "none" (got "${legal}")`);
  }
  return l;
}

/**
 * Executes bundled assets/audit.mjs as a subprocess and returns the parsed JSON report.
 * Handles both exit code 0 (all gates passed) and 1 (launch gate failed) cleanly.
 */
export async function runBundledAudit({
  url,
  widths = DEFAULT_WIDTHS,
  region = DEFAULT_REGION,
  site = false,
  legal = DEFAULT_LEGAL,
  requireWebfonts = false,
  evidenceDir = null,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  chromePath = null,
  maxPages = 6,
} = {}) {
  const validUrl = assertValidTargetUrl(url);
  await validateTargetUrl(validUrl);
  const validWidths = normalizeWidths(widths);
  const validRegion = normalizeRegion(region);
  const validLegal = normalizeLegal(legal);
  const validTimeout = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) >= 2000
    ? Math.round(Number(timeoutMs))
    : DEFAULT_TIMEOUT_MS;

  const args = [
    AUDIT_SCRIPT_PATH,
    validUrl,
    '--json',
    '--profile=build',
    `--widths=${validWidths.join(',')}`,
    `--region=${validRegion}`,
    `--legal=${validLegal}`,
    `--timeout=${validTimeout}`,
  ];

  if (site) {
    args.push('--site');
    if (Number.isFinite(Number(maxPages)) && Number(maxPages) >= 0) {
      args.push(`--max-pages=${Math.min(50, Math.round(Number(maxPages)))}`);
    }
  }
  if (requireWebfonts) args.push('--require-webfonts');
  if (evidenceDir) {
    fs.mkdirSync(evidenceDir, { recursive: true });
    args.push(`--evidence=${evidenceDir}`);
  }
  if (chromePath && String(chromePath).trim()) {
    args.push(`--chrome=${String(chromePath).trim()}`);
  }

  const startedAt = Date.now();
  const watchdogMs = Math.max(90000, validTimeout * (validWidths.length + (site ? 6 : 3)));

  return await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: buildSafeChildEnv(process.env),
    });

    const stdoutChunks = [];
    const stderrChunks = [];
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 3000).unref();
    }, watchdogMs);

    child.stdout.on('data', (chunk) => stdoutChunks.push(chunk));
    child.stderr.on('data', (chunk) => stderrChunks.push(chunk));

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`Failed to start bundled audit.mjs: ${err.message}`));
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      const durationMs = Date.now() - startedAt;
      const stdout = Buffer.concat(stdoutChunks).toString('utf8').trim();
      const stderr = Buffer.concat(stderrChunks).toString('utf8').trim();

      if (timedOut) {
        reject(new Error(`audit.mjs timed out after ${watchdogMs}ms for ${validUrl}`));
        return;
      }

      const friendlyNavError = formatNavigationError(validUrl, stderr);

      if (code === 0 || code === 1) {
        try {
          const report = JSON.parse(stdout);
          resolve({ report, exitCode: code, durationMs, stderr, widths: validWidths });
          return;
        } catch (parseErr) {
          if (friendlyNavError) {
            reject(new Error(friendlyNavError));
            return;
          }
          reject(
            new Error(
              `audit.mjs exited with ${code} but produced invalid JSON: ${parseErr.message}${stderr ? ` (${stderr.slice(0, 300)})` : ''}`
            )
          );
          return;
        }
      }

      if (friendlyNavError) {
        reject(new Error(friendlyNavError));
        return;
      }

      const reason = stderr || stdout || `exit code ${code}`;
      reject(new Error(`audit.mjs failed (exit ${code}): ${reason.slice(0, 600)}`));
    });
  });
}

export function formatNavigationError(url, stderr) {
  const text = String(stderr || '');
  if (!text) return null;
  if (/ERR_CONNECTION_REFUSED|ECONNREFUSED/i.test(text)) {
    return `Could not connect to ${url} (ERR_CONNECTION_REFUSED) — is your dev server running?`;
  }
  if (/ERR_NAME_NOT_RESOLVED|ENOTFOUND/i.test(text)) {
    return `Could not resolve host for ${url} (ERR_NAME_NOT_RESOLVED) — check the URL and DNS.`;
  }
  if (/ERR_CONNECTION_TIMED_OUT|Navigation timeout/i.test(text)) {
    return `Timed out connecting to ${url} — verify that the server is reachable and responding.`;
  }
  if (/ERR_ADDRESS_UNREACHABLE|ERR_CONNECTION_RESET|ERR_SSL_|ERR_CERT_/i.test(text)) {
    const codeMatch = text.match(/ERR_[A-Z0-9_]+/);
    return `Could not reach ${url} (${codeMatch ? codeMatch[0] : 'network error'}).`;
  }
  const navMatch = text.match(/Navigation failed for [^:]+:\s*([^\r\n]+)/i);
  if (navMatch) {
    return `Could not open ${url}: ${navMatch[1].trim()}`;
  }
  return null;
}
