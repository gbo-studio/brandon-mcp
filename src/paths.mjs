import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function toPosix(p) {
  return String(p).split(path.sep).join('/');
}

/**
 * Resolves symlinks on the deepest existing ancestor so platform symlinked temp
 * directories (e.g. /var -> /private/var or /tmp -> /private/tmp on macOS) match
 * reliably even when the leaf path does not yet exist.
 */
function canonicalizePath(targetPath) {
  const abs = path.resolve(String(targetPath));
  const trailing = [];
  let cursor = abs;

  while (true) {
    try {
      const real = fs.realpathSync(cursor);
      return trailing.length ? path.join(real, ...trailing.reverse()) : real;
    } catch {
      const parent = path.dirname(cursor);
      if (parent === cursor) return abs;
      trailing.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

function relativeIfInside(baseDir, targetPath) {
  const rel = path.relative(baseDir, targetPath);
  if (rel === '') return '.';
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
    return toPosix(rel);
  }
  return null;
}

/**
 * Formats a local filesystem path for structured JSON/CLI output without leaking
 * host usernames or absolute home-directory paths:
 * - Paths inside `cwd` are emitted relative to `cwd` (POSIX slashes, '.' if equal).
 * - Paths inside `os.tmpdir()` (outside `cwd`) are emitted as `<temp>` or `<temp>/<basename>`.
 * - Any other external path is redacted to its `path.basename(...)`.
 */
export function formatPublicPath(rawPath, { cwd = process.cwd(), tmpDir = os.tmpdir() } = {}) {
  if (rawPath == null) return null;
  const trimmed = String(rawPath).trim();
  if (!trimmed) return null;

  if (trimmed === '<temp>' || trimmed.startsWith('<temp>/')) return trimmed;

  const absCwd = path.resolve(String(cwd || process.cwd()));
  const absTarget = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(absCwd, trimmed);

  // 1. Inside cwd -> relative to cwd
  const relRaw = relativeIfInside(absCwd, absTarget);
  if (relRaw !== null) return relRaw;

  const canonTarget = canonicalizePath(absTarget);
  const canonCwd = canonicalizePath(absCwd);
  const relCanon = relativeIfInside(canonCwd, canonTarget);
  if (relCanon !== null) return relCanon;

  // 2. Inside os.tmpdir() (outside cwd) -> redacted <temp> label
  const tmpCandidates = [tmpDir, os.tmpdir(), '/tmp'].filter(Boolean);
  for (const tmp of tmpCandidates) {
    const absTmp = path.resolve(String(tmp));
    const canonTmp = canonicalizePath(absTmp);
    const inTmp =
      relativeIfInside(absTmp, absTarget) !== null ||
      relativeIfInside(canonTmp, canonTarget) !== null;
    if (inTmp) {
      const base = path.basename(absTarget);
      if (!base || absTarget === absTmp || canonTarget === canonTmp || /^brandon-mcp-/i.test(base)) {
        return '<temp>';
      }
      return `<temp>/${base}`;
    }
  }

  // 3. Outside both cwd and os.tmpdir() -> basename only
  const base = path.basename(absTarget);
  return base || '.';
}
