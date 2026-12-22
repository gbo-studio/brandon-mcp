import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

/**
 * Strict allowlist of environment variables forwarded to Chrome and audit.mjs
 * subprocesses. Ensures API keys (ANTHROPIC_API_KEY, OPENAI_API_KEY, etc.),
 * cloud credentials (AWS_*, GITHUB_TOKEN, NPM_TOKEN), and other host secrets
 * are never exposed to headless browser child processes.
 */
export const SAFE_CHILD_ENV_KEYS = Object.freeze([
  'PATH',
  'PATHEXT',
  'HOME',
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'TMPDIR',
  'TEMP',
  'TMP',
  'DISPLAY',
  'WAYLAND_DISPLAY',
  'XDG_RUNTIME_DIR',
  'XDG_CONFIG_HOME',
  'XDG_CACHE_HOME',
  'DBUS_SESSION_BUS_ADDRESS',
  'CHROME_PATH',
  'CI',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TZ',
  'NO_COLOR',
  'TERM',
  'SYSTEMROOT',
  'WINDIR',
  'COMSPEC',
  'PROGRAMFILES',
  'PROGRAMFILES(X86)',
  'LOCALAPPDATA',
  'APPDATA',
  'COMMONPROGRAMFILES',
  'BRANDON_ALLOW_PRIVATE_NETWORK',
]);

export function buildSafeChildEnv(env = process.env) {
  const safe = {};
  if (!env || typeof env !== 'object') return safe;
  const allowSet = new Set(SAFE_CHILD_ENV_KEYS);
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) continue;
    if (allowSet.has(k) || (process.platform === 'win32' && allowSet.has(k.toUpperCase()))) {
      safe[k] = v;
    }
  }
  return safe;
}

const BLOCKED_METADATA_HOSTS = new Set([
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'instance-data',
  'instance-data.ec2.internal',
  '169.254.169.254',
]);

function stripBracketsAndZone(raw) {
  let s = String(raw || '').trim().toLowerCase();
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1);
  const pct = s.indexOf('%');
  if (pct !== -1) s = s.slice(0, pct);
  return s;
}

export function parseIpv4(ip) {
  const parts = String(ip || '').split('.');
  if (parts.length !== 4) return null;
  const out = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    out.push(n);
  }
  return out;
}

export function expandIpv6(rawIp) {
  const ip = stripBracketsAndZone(rawIp);
  if (!ip || !ip.includes(':')) return null;

  // Handle trailing dotted IPv4 segment (e.g. ::ffff:169.254.169.254)
  let normalized = ip;
  const lastColon = ip.lastIndexOf(':');
  const tail = ip.slice(lastColon + 1);
  if (tail.includes('.')) {
    const octets = parseIpv4(tail);
    if (!octets) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${ip.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const dblParts = normalized.split('::');
  if (dblParts.length > 2) return null;

  const left = dblParts[0] ? dblParts[0].split(':').filter(Boolean) : [];
  const right = dblParts.length === 2 && dblParts[1] ? dblParts[1].split(':').filter(Boolean) : [];
  const total = left.length + right.length;
  if (dblParts.length === 1 && total !== 8) return null;
  if (dblParts.length === 2 && total >= 8) return null;

  const missing = dblParts.length === 2 ? 8 - total : 0;
  const groups = [...left, ...Array(missing).fill('0'), ...right];
  if (groups.length !== 8) return null;

  const hextets = new Uint16Array(8);
  for (let i = 0; i < 8; i++) {
    if (!/^[0-9a-f]{1,4}$/i.test(groups[i])) return null;
    hextets[i] = Number.parseInt(groups[i], 16);
  }
  return hextets;
}

function classifyIpv4(octets) {
  const [a, b, c, d] = octets;
  if (a === 0) return 'unspecified';
  if (a === 169 && b === 254) return 'link_local_metadata';
  if (a === 100 && b === 100 && c === 100 && d === 200) return 'cloud_metadata';
  if (a >= 224) return 'multicast_or_reserved';
  if (a === 127) return 'loopback';
  if (a === 10) return 'private';
  if (a === 172 && b >= 16 && b <= 31) return 'private';
  if (a === 192 && b === 168) return 'private';
  if (a === 100 && b >= 64 && b <= 127) return 'cgnat';
  if (a === 192 && b === 0 && c === 0) return 'reserved';
  if (a === 198 && (b === 18 || b === 19)) return 'private';
  return 'public';
}

export function classifyIp(rawIp) {
  const ip = stripBracketsAndZone(rawIp);
  const ipType = net.isIP(ip);
  if (ipType === 4) {
    const octets = parseIpv4(ip);
    return octets ? classifyIpv4(octets) : 'invalid';
  }
  if (ipType === 6) {
    const h = expandIpv6(ip);
    if (!h) return 'invalid';

    const allZero = h.every((v) => v === 0);
    if (allZero) return 'unspecified';

    const firstFiveZero = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0;
    if (firstFiveZero && h[5] === 0 && h[6] === 0 && h[7] === 1) return 'loopback';

    // IPv4-mapped (::ffff:0:0/96)
    if (firstFiveZero && h[5] === 0xffff) {
      return classifyIpv4([h[6] >> 8, h[6] & 0xff, h[7] >> 8, h[7] & 0xff]);
    }
    // NAT64 well-known prefix (64:ff9b::/96)
    if (h[0] === 0x0064 && h[1] === 0xff9b && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
      return classifyIpv4([h[6] >> 8, h[6] & 0xff, h[7] >> 8, h[7] & 0xff]);
    }
    // Deprecated IPv4-compatible (::/96 where embedded IPv4 is non-zero)
    if (firstFiveZero && h[5] === 0 && (h[6] !== 0 || h[7] > 1)) {
      return classifyIpv4([h[6] >> 8, h[6] & 0xff, h[7] >> 8, h[7] & 0xff]);
    }

    // AWS IPv6 IMDS (fd00:ec2::254) — always blocked even if private network allowed
    if (
      h[0] === 0xfd00 &&
      h[1] === 0x0ec2 &&
      h[2] === 0 &&
      h[3] === 0 &&
      h[4] === 0 &&
      h[5] === 0 &&
      h[6] === 0 &&
      h[7] === 0x0254
    ) {
      return 'cloud_metadata';
    }

    // Link-local (fe80::/10)
    if ((h[0] & 0xffc0) === 0xfe80) return 'link_local_metadata';
    // Multicast (ff00::/8)
    if ((h[0] & 0xff00) === 0xff00) return 'multicast_or_reserved';
    // Unique Local Addresses (fc00::/7)
    if ((h[0] & 0xfe00) === 0xfc00) return 'private';
    // Site-local deprecated (fec0::/10)
    if ((h[0] & 0xffc0) === 0xfec0) return 'private';
    // Documentation prefix (2001:db8::/32)
    if (h[0] === 0x2001 && h[1] === 0x0db8) return 'reserved';

    return 'public';
  }
  return 'invalid';
}

export function isBlockedIp(rawIp, { allowLoopback = true, allowPrivate = false } = {}) {
  const cls = classifyIp(rawIp);
  if (cls === 'public') return { blocked: false, reason: null, classification: cls };
  if (cls === 'loopback') {
    return allowLoopback
      ? { blocked: false, reason: null, classification: cls }
      : { blocked: true, reason: 'loopback address is not permitted for this request', classification: cls };
  }
  if (cls === 'private' || cls === 'cgnat') {
    return allowPrivate
      ? { blocked: false, reason: null, classification: cls }
      : {
          blocked: true,
          reason:
            'private/internal network address is blocked by default (set BRANDON_ALLOW_PRIVATE_NETWORK=1 to explicitly allow LAN targets)',
          classification: cls,
        };
  }
  return {
    blocked: true,
    reason: `disallowed ${cls.replace(/_/g, ' ')} address`,
    classification: cls,
  };
}

export function isLoopbackHostname(hostname) {
  const h = stripBracketsAndZone(hostname).replace(/\.$/, '');
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  return classifyIp(h) === 'loopback';
}

export function isPrivateNetworkAllowed(env = process.env) {
  const v = String(env?.BRANDON_ALLOW_PRIVATE_NETWORK || '').trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes';
}

/**
 * Validates that a target URL is safe to connect to (SSRF defense).
 * Blocks non-HTTP(S) schemes, cloud metadata hostnames/IPs, link-local ranges,
 * unspecified/multicast ranges, and RFC1918/CGNAT/ULA private ranges (unless
 * allowPrivate=true or BRANDON_ALLOW_PRIVATE_NETWORK=1).
 * Loopback (127.0.0.0/8, ::1, localhost) is allowed when allowLoopback=true so
 * local dev servers work out of the box.
 */
export async function validateTargetUrl(
  rawUrl,
  {
    env = process.env,
    allowLoopback = true,
    allowPrivate = isPrivateNetworkAllowed(env),
    lookupImpl = null,
  } = {}
) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    const err = new Error('Missing required URL. Example: http://localhost:3000 or https://example.com');
    err.code = 'INVALID_URL';
    throw err;
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    const err = new Error(`Invalid URL: "${rawUrl}"`);
    err.code = 'INVALID_URL';
    throw err;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    const err = new Error(`URL must start with http:// or https:// (got "${parsed.protocol}")`);
    err.code = 'INVALID_URL';
    throw err;
  }

  const hostBare = stripBracketsAndZone(parsed.hostname).replace(/\.$/, '');
  if (!hostBare) {
    const err = new Error(`URL has an empty hostname: "${rawUrl}"`);
    err.code = 'INVALID_URL';
    throw err;
  }

  if (BLOCKED_METADATA_HOSTS.has(hostBare) || hostBare.endsWith('.metadata.google.internal')) {
    const err = new Error(`Blocked target host "${hostBare}": cloud metadata endpoints are forbidden.`);
    err.code = 'SSRF_BLOCKED';
    throw err;
  }

  // Loopback hostname fast-path (avoids external DNS dependency for localhost)
  if (hostBare === 'localhost' || hostBare.endsWith('.localhost')) {
    if (!allowLoopback) {
      const err = new Error(`Blocked target host "${hostBare}": loopback targets are not permitted here.`);
      err.code = 'SSRF_BLOCKED';
      throw err;
    }
    return { url: parsed.href, parsed, isLoopback: true, addresses: ['127.0.0.1'] };
  }

  // Literal IP check
  if (net.isIP(hostBare) !== 0) {
    const check = isBlockedIp(hostBare, { allowLoopback, allowPrivate });
    if (check.blocked) {
      const err = new Error(`Blocked target address "${hostBare}": ${check.reason}.`);
      err.code = 'SSRF_BLOCKED';
      throw err;
    }
    return {
      url: parsed.href,
      parsed,
      isLoopback: check.classification === 'loopback',
      addresses: [hostBare],
    };
  }

  // Hostname DNS resolution check (catches DNS rebinding / internal-IP A/AAAA records)
  const resolver = lookupImpl || ((h) => dns.lookup(h, { all: true, verbatim: true }));
  let records;
  try {
    records = await resolver(hostBare);
  } catch (dnsErr) {
    const code = dnsErr?.code || 'DNS_ERROR';
    const err = new Error(`Could not resolve target hostname "${hostBare}" (${code}).`);
    err.code = code === 'ENOTFOUND' || code === 'EAI_NONAME' ? 'DNS_NOT_FOUND' : 'DNS_LOOKUP_FAILED';
    throw err;
  }

  const list = Array.isArray(records) ? records : records ? [records] : [];
  if (list.length === 0) {
    const err = new Error(`Could not resolve target hostname "${hostBare}" (no DNS records).`);
    err.code = 'DNS_NOT_FOUND';
    throw err;
  }

  const addresses = [];
  let anyLoopback = false;
  for (const rec of list) {
    const addr = typeof rec === 'string' ? rec : rec?.address;
    if (!addr) continue;
    addresses.push(addr);
    const check = isBlockedIp(addr, { allowLoopback, allowPrivate });
    if (check.blocked) {
      const err = new Error(
        `Blocked target "${hostBare}" (resolved to ${addr}): ${check.reason}.`
      );
      err.code = 'SSRF_BLOCKED';
      throw err;
    }
    if (check.classification === 'loopback') anyLoopback = true;
  }

  return {
    url: parsed.href,
    parsed,
    isLoopback: anyLoopback,
    addresses,
  };
}

/**
 * SSRF-hardened fetch wrapper with manual redirect validation and response size cap.
 * Blocks redirects from public origins into loopback/private/metadata destinations.
 */
export async function safeFetch(
  rawUrl,
  {
    env = process.env,
    redirect = 'follow',
    body = false,
    allowLoopback = true,
    allowPrivate = isPrivateNetworkAllowed(env),
    maxRedirects = 3,
    maxBytes = 2 * 1024 * 1024,
    timeoutMs = 10000,
    fetchImpl = globalThis.fetch,
    lookupImpl = null,
  } = {}
) {
  let currentUrl = rawUrl;
  let currentAllowLoopback = allowLoopback;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const validated = await validateTargetUrl(currentUrl, {
      allowLoopback: currentAllowLoopback,
      allowPrivate,
      lookupImpl,
    });

    // If the initial target is public (not loopback), never allow a redirect into loopback.
    if (hop === 0 && !validated.isLoopback) {
      currentAllowLoopback = false;
    }

    const res = await fetchImpl(validated.url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });

    const isRedirect = res.status >= 300 && res.status < 400 && res.headers.get('location');
    if (isRedirect && redirect === 'follow') {
      try {
        await res.body?.cancel();
      } catch {
        // ignore cancel failure
      }
      if (hop === maxRedirects) {
        return {
          status: 0,
          type: '',
          location: res.headers.get('location'),
          text: '',
          error: `Too many redirects (>${maxRedirects})`,
        };
      }
      currentUrl = new URL(res.headers.get('location'), validated.url).href;
      continue;
    }

    let text = '';
    if (body && res.body) {
      const reader = res.body.getReader();
      const chunks = [];
      let total = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          const remaining = maxBytes - total;
          if (remaining <= 0) break;
          if (value.byteLength > remaining) {
            chunks.push(value.subarray(0, remaining));
            total += remaining;
            break;
          }
          chunks.push(value);
          total += value.byteLength;
        }
      } finally {
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
      }
      text = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength))).toString('utf8');
    } else if (!body) {
      try {
        await res.body?.cancel();
      } catch {
        // ignore
      }
    }

    return {
      status: res.status,
      type: res.headers.get('content-type') || '',
      location: res.headers.get('location'),
      text,
    };
  }

  return { status: 0, type: '', location: null, text: '', error: 'Redirect loop' };
}

function isWithinRoot(targetPath, rootPath) {
  if (process.platform === 'win32') {
    const t = targetPath.toLowerCase();
    const r = rootPath.toLowerCase();
    return t === r || t.startsWith(r.endsWith(path.sep) ? r : r + path.sep);
  }
  return targetPath === rootPath || targetPath.startsWith(rootPath.endsWith(path.sep) ? rootPath : rootPath + path.sep);
}

/**
 * Rejects symbolic links at `filePath` (if the path exists).
 */
export function assertNotSymlink(filePath, label = 'Path') {
  try {
    const stat = fs.lstatSync(filePath);
    if (stat.isSymbolicLink()) {
      const err = new Error(`${label} cannot be a symbolic link: ${path.basename(filePath)}`);
      err.code = 'SYMLINK_NOT_ALLOWED';
      throw err;
    }
    return stat;
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
}

/**
 * Resolves `rawPath` and guarantees it stays strictly within `rootDir` after
 * canonicalizing symlinks (handles macOS /var -> /private/var cleanly while
 * blocking `..` traversal, prefix collisions, dangling symlinks, and symlink
 * escapes below `rootDir`).
 */
export function resolveConfinedPath(rawPath, rootDirOrOptions = {}, maybeOptions = {}) {
  const opts =
    typeof rootDirOrOptions === 'string'
      ? { ...maybeOptions, rootDir: rootDirOrOptions }
      : rootDirOrOptions && typeof rootDirOrOptions === 'object'
        ? rootDirOrOptions
        : {};
  const {
    rootDir,
    baseDir = null,
    mustExist = false,
    requireExtensions = null,
    disallowSymlink = true,
    label = 'Path',
  } = opts;
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    const err = new Error(`${label} must be a non-empty string.`);
    err.code = 'INVALID_PATH';
    throw err;
  }
  if (rawPath.includes('\0')) {
    const err = new Error(`${label} contains an invalid null byte.`);
    err.code = 'INVALID_PATH';
    throw err;
  }

  const rootResolved = path.resolve(String(rootDir || process.cwd()));
  let rootReal;
  try {
    rootReal = fs.realpathSync(rootResolved);
  } catch {
    const err = new Error(`Workspace root does not exist: ${rootResolved}`);
    err.code = 'INVALID_WORKSPACE_ROOT';
    throw err;
  }

  const base = baseDir ? path.resolve(String(baseDir)) : rootReal;
  const candidate = path.isAbsolute(rawPath.trim())
    ? path.resolve(rawPath.trim())
    : path.resolve(base, rawPath.trim());

  // Walk from candidate up to find the nearest existing ancestor, rejecting any symlink
  // encountered along segments strictly below rootReal.
  let probe = candidate;
  const missingSegments = [];
  let existingAncestor = null;

  while (true) {
    let lstat = null;
    try {
      lstat = fs.lstatSync(probe);
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }

    if (lstat) {
      // Stop walking if this ancestor canonicalizes to rootReal (handles macOS /var -> /private/var)
      if (lstat.isSymbolicLink()) {
        // Check whether this symlink IS rootResolved itself or strictly below root
        let resolvedProbe = null;
        try {
          resolvedProbe = fs.realpathSync(probe);
        } catch {
          // Dangling symlink
        }
        if (resolvedProbe && resolvedProbe === rootReal) {
          existingAncestor = rootReal;
          break;
        }
        if (disallowSymlink) {
          const err = new Error(`${label} cannot traverse or reference symbolic links.`);
          err.code = 'SYMLINK_NOT_ALLOWED';
          throw err;
        }
      }
      existingAncestor = probe;
      break;
    }

    const parent = path.dirname(probe);
    if (parent === probe) {
      existingAncestor = probe;
      break;
    }
    missingSegments.unshift(path.basename(probe));
    probe = parent;
  }

  if (mustExist && missingSegments.length > 0) {
    const err = new Error(`${label} not found: ${rawPath}`);
    err.code = 'ENOENT';
    throw err;
  }

  // Also ensure no intermediate existing parent between existingAncestor and rootReal is a symlink
  if (disallowSymlink && existingAncestor) {
    let cursor = existingAncestor;
    while (true) {
      let cursorReal = null;
      try {
        cursorReal = fs.realpathSync(cursor);
      } catch {
        break;
      }
      if (cursorReal === rootReal) break;
      if (!isWithinRoot(cursorReal, rootReal)) break;
      const st = fs.lstatSync(cursor);
      if (st.isSymbolicLink()) {
        const err = new Error(`${label} cannot traverse symbolic links inside workspace.`);
        err.code = 'SYMLINK_NOT_ALLOWED';
        throw err;
      }
      const parent = path.dirname(cursor);
      if (parent === cursor) break;
      cursor = parent;
    }
  }

  let existingReal;
  try {
    existingReal = fs.realpathSync(existingAncestor);
  } catch {
    const err = new Error(`${label} could not be resolved safely: ${rawPath}`);
    err.code = 'PATH_OUTSIDE_WORKSPACE';
    throw err;
  }

  const finalReal =
    missingSegments.length > 0
      ? path.join(existingReal, ...missingSegments)
      : existingReal;

  if (!isWithinRoot(finalReal, rootReal)) {
    const err = new Error(
      `${label} must stay within the active workspace directory (outside workspace paths are not allowed).`
    );
    err.code = 'PATH_OUTSIDE_WORKSPACE';
    throw err;
  }

  if (Array.isArray(requireExtensions) && requireExtensions.length > 0) {
    const ext = path.extname(finalReal).toLowerCase();
    const allowed = requireExtensions.map((e) => e.toLowerCase());
    if (!allowed.includes(ext)) {
      const err = new Error(
        `${label} must have one of the allowed extensions (${allowed.join(', ')}), got "${ext || '(none)'}".`
      );
      err.code = 'INVALID_FILE_EXTENSION';
      throw err;
    }
  }

  return finalReal;
}

/**
 * Atomically writes a UTF-8 file without following symlinks.
 */
export function atomicWriteFileSync(filePath, content, { mode = undefined } = {}) {
  const existing = assertNotSymlink(filePath, 'Target file');
  if (existing && existing.isDirectory()) {
    const err = new Error(`Target path is a directory: ${filePath}`);
    err.code = 'EISDIR';
    throw err;
  }
  const dir = path.dirname(filePath);
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`
  );
  const opts = { encoding: 'utf8', flag: 'wx' };
  if (mode !== undefined) opts.mode = mode;

  try {
    fs.writeFileSync(tmpPath, content, opts);
    if (mode !== undefined) {
      try {
        fs.chmodSync(tmpPath, mode);
      } catch {
        // ignore chmod failures on unsupported filesystems
      }
    }
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

/**
 * Validates an npm package specifier (optional @scope/name and optional @version/tag)
 * so config generators (JSON/TOML) cannot suffer delimiter or section injection.
 */
const SAFE_PACKAGE_SPEC_RE =
  /^(?:@[a-z0-9][a-z0-9._-]{0,127}\/)?[a-z0-9][a-z0-9._-]{0,127}(?:@[a-zA-Z0-9._+-]{1,64})?$/;

export function assertSafePackageSpec(rawSpec) {
  const spec = String(rawSpec || '').trim();
  if (!spec || spec.includes('..') || !SAFE_PACKAGE_SPEC_RE.test(spec)) {
    const err = new Error(
      `Invalid npm package specifier "${rawSpec}". Expected e.g. "getbrandon" or "@scope/pkg@1.0.0".`
    );
    err.code = 'INVALID_PACKAGE_SPEC';
    throw err;
  }
  return spec;
}
