#!/usr/bin/env node
/**
 * Brandon Critic: acceptance audit (v2)
 * Launch gates, Developer Award facts, design fingerprint, evidence capture and site checks.
 * Zero dependencies: Node 22+ (native WebSocket and fetch) and a local Chrome/Chromium.
 *
 * Usage:
 *   node audit.mjs <url> [--site] [--evidence[=dir]] [--profile=build|calibrate] [--region=eu|none]
 *                        [--legal=auto|de|none] [--max-pages=6] [--require-webfonts] [--json]
 *                        [--widths=390,768,1024,1440,1920] [--chrome=/path] [--timeout=20000]
 *
 * Exit codes:
 *   0: all launch gates passed (always 0 with --profile=calibrate)
 *   1: one or more launch gates failed
 *   2: usage, browser launch or navigation error
 */

import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildSafeChildEnv,
  isLoopbackHostname,
  safeFetch,
  validateTargetUrl,
} from '../src/security.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIRECTIONS_MD = path.resolve(__dirname, './directions.md');
const DEFAULT_WIDTHS = [390, 768, 1024, 1440, 1920];
const DEFAULT_HEIGHT = 900;
const FILMSTRIP_WIDTHS = [1440, 390];

// Hosts whose requests before consent are a GDPR/TDDDG problem in the EU (analytics, ads, embeds, font CDNs)
const TRACKER_PATTERNS = [
  /(^|\.)google-analytics\.com$/, /(^|\.)googletagmanager\.com$/, /(^|\.)analytics\.google\.com$/,
  /(^|\.)doubleclick\.net$/, /(^|\.)googleadservices\.com$/, /(^|\.)googlesyndication\.com$/,
  /(^|\.)facebook\.net$/, /(^|\.)facebook\.com$/, /(^|\.)hotjar\.com$/, /(^|\.)clarity\.ms$/,
  /(^|\.)tiktok\.com$/, /(^|\.)licdn\.com$/, /(^|\.)ads\.linkedin\.com$/,
  /(^|\.)fonts\.googleapis\.com$/, /(^|\.)fonts\.gstatic\.com$/, /(^|\.)use\.typekit\.net$/,
  /(^|\.)youtube\.com$/, /(^|\.)youtube-nocookie\.com$/, /(^|\.)ytimg\.com$/,
  /(^|\.)player\.vimeo\.com$/, /(^|\.)vimeocdn\.com$/,
  /(^|\.)maps\.googleapis\.com$/, /(^|\.)maps\.gstatic\.com$/, /(^|\.)google\.com$/,
];

function oneOf(arg, prefix, allowed) {
  const v = arg.slice(prefix.length);
  if (!allowed.includes(v)) throw new Error(`${prefix.slice(0, -1)} must be one of: ${allowed.join(', ')}`);
  return v;
}

function parseArgs(argv) {
  const opts = {
    url: null,
    json: false,
    requireWebfonts: false,
    widths: DEFAULT_WIDTHS,
    chromePath: process.env.CHROME_PATH || null,
    timeoutMs: 20000,
    site: false,
    evidence: null,
    profile: 'build',
    region: 'eu',
    legal: 'auto',
    maxPages: 6,
    allowFile: false,
  };

  for (const arg of argv) {
    if (arg === '--json') opts.json = true;
    else if (arg === '--require-webfonts') opts.requireWebfonts = true;
    else if (arg === '--site') opts.site = true;
    else if (arg === '--allow-file') opts.allowFile = true;
    else if (arg === '--evidence') opts.evidence = '';
    else if (arg.startsWith('--evidence=')) opts.evidence = arg.slice('--evidence='.length);
    else if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    } else if (arg.startsWith('--widths=')) {
      const parsed = arg
        .slice('--widths='.length)
        .split(',')
        .map((n) => Number.parseInt(n.trim(), 10))
        .filter((n) => Number.isFinite(n) && n >= 240 && n <= 4096);
      if (parsed.length === 0) throw new Error('Invalid --widths list');
      opts.widths = parsed;
    } else if (arg.startsWith('--chrome=')) opts.chromePath = arg.slice('--chrome='.length);
    else if (arg.startsWith('--timeout=')) {
      const t = Number.parseInt(arg.slice('--timeout='.length), 10);
      if (Number.isFinite(t) && t >= 2000) opts.timeoutMs = t;
    } else if (arg.startsWith('--profile=')) opts.profile = oneOf(arg, '--profile=', ['build', 'calibrate']);
    else if (arg.startsWith('--region=')) opts.region = oneOf(arg, '--region=', ['eu', 'none']);
    else if (arg.startsWith('--legal=')) opts.legal = oneOf(arg, '--legal=', ['auto', 'de', 'none']);
    else if (arg.startsWith('--max-pages=')) {
      const n = Number.parseInt(arg.slice('--max-pages='.length), 10);
      if (!Number.isFinite(n) || n < 0 || n > 50) throw new Error('--max-pages must be 0..50');
      opts.maxPages = n;
    } else if (!arg.startsWith('-') && !opts.url) opts.url = arg;
    else throw new Error(`Unknown argument: ${arg}`);
  }

  if (!opts.url) throw new Error('Missing target URL. Example: node audit.mjs http://localhost:4321');
  if (!/^(https?|file):\/\//i.test(opts.url)) {
    throw new Error(`URL must start with http://, https://, or file:// (got "${opts.url}")`);
  }
  if (/^file:\/\//i.test(opts.url) && !opts.allowFile) {
    throw new Error('file:// URLs are disabled by default. Pass --allow-file to audit a local file explicitly.');
  }
  if (opts.evidence !== null) {
    opts.evidenceDir = path.resolve(
      opts.evidence || path.join('audit-evidence', new Date().toISOString().replace(/[:.]/g, '-'))
    );
  }
  return opts;
}

function printHelp() {
  console.log(`Usage: node audit.mjs <url> [options]

Scopes:
  (default)                    Page scope: launch gates + Developer Award facts at 5 widths, reduced motion, no-JS
  --site                       Site scope: adds 404 status, legal pages, robots, sitemap, share image, consent,
                               and audits up to --max-pages internal pages
Options:
  --evidence[=dir]             Screenshots at every width and scroll filmstrips at 1440 and 390 px
  --profile=build|calibrate    calibrate reports gates but always exits 0 (default: build)
  --region=eu|none             eu: third-party tracking/embed/font requests before interaction are a gate (default: eu)
  --legal=auto|de|none         auto: imprint required for German-language sites (default: auto)
  --max-pages=6                Internal pages audited with --site
  --require-webfonts           Fail when only system fonts load
  --widths=390,768,1024,...    Viewport widths (default: 390,768,1024,1440,1920)
  --json                       Machine-readable JSON report
  --chrome=/path/to/chrome     Chrome/Chromium executable (or CHROME_PATH)
  --timeout=20000              Navigation timeout in milliseconds
  -h, --help                   Show this help`);
}

function findChrome(explicitPath) {
  if (explicitPath) {
    try {
      if (fs.existsSync(explicitPath) && fs.statSync(explicitPath).isFile()) return explicitPath;
    } catch {
      // fall through to error
    }
    throw new Error(`Chrome binary not found at ${explicitPath}`);
  }

  const candidates = [];
  if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
    );
  } else if (process.platform === 'win32') {
    const prefixes = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
    for (const p of prefixes) {
      candidates.push(
        path.join(p, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(p, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(p, 'Chromium', 'Application', 'chrome.exe')
      );
    }
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/snap/bin/chromium'
    );
  }

  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }

  const binNames = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome'];
  for (const name of binNames) {
    try {
      const cmd = process.platform === 'win32' ? 'where' : 'which';
      const resolved = execFileSync(cmd, [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
        .split(/\r?\n/)[0]
        .trim();
      if (resolved && fs.existsSync(resolved)) return resolved;
    } catch {
      // continue searching
    }
  }

  throw new Error('No Chrome/Chromium binary found. Pass --chrome=/path/to/chrome or set CHROME_PATH.');
}

async function launchChrome(chromePath) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brandon-audit-'));
  const args = [
    '--headless=new',
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-sync',
    '--disable-extensions',
    '--mute-audio',
    '--autoplay-policy=no-user-gesture-required',
    `--user-data-dir=${userDataDir}`,
  ];
  if (process.platform === 'linux' && (process.env.CI || (typeof process.getuid === 'function' && process.getuid() === 0))) {
    args.push('--no-sandbox', '--disable-dev-shm-usage');
  }
  args.push('about:blank');

  const proc = spawn(chromePath, args, {
    stdio: ['ignore', 'ignore', 'pipe'],
    env: buildSafeChildEnv(process.env),
  });

  const wsEndpoint = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for Chrome DevTools endpoint. Stderr:\n${stderr}`));
    }, 15000);

    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', (chunk) => {
      stderr += chunk;
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });

    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited prematurely (code ${code}). Stderr:\n${stderr}`));
    });
    proc.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  const cleanup = () => {
    try {
      if (!proc.killed && proc.exitCode === null) {
        proc.kill('SIGTERM');
        const killTimer = setTimeout(() => {
          try {
            if (!proc.killed && proc.exitCode === null) proc.kill('SIGKILL');
          } catch {
            // ignore
          }
        }, 2000);
        killTimer.unref?.();
      }
    } catch {
      // ignore
    }
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  };

  return { proc, wsEndpoint, cleanup };
}

class CDPConnection {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();

    ws.addEventListener('message', (evt) => {
      let msg;
      try {
        msg = JSON.parse(typeof evt.data === 'string' ? evt.data : evt.data.toString('utf8'));
      } catch {
        return;
      }
      if (msg.id) {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.error) {
          entry.reject(new Error(`CDP ${entry.method}: ${msg.error.message}`));
        } else {
          entry.resolve(msg.result);
        }
      } else if (msg.method) {
        const key = `${msg.sessionId || ''}:${msg.method}`;
        const set = this.listeners.get(key);
        if (set) {
          for (const fn of set) fn(msg.params || {});
        }
      }
    });
  }

  static async connect(wsEndpoint) {
    if (typeof WebSocket !== 'function') {
      throw new Error('Node 22+ with global WebSocket is required to run audit.mjs');
    }
    const ws = new WebSocket(wsEndpoint);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out connecting to Chrome WebSocket')), 10000);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      });
      ws.addEventListener('error', (err) => {
        clearTimeout(timer);
        reject(new Error(`WebSocket connection failed: ${err?.message || 'unknown error'}`));
      });
    });
    return new CDPConnection(ws);
  }

  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++;
    const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, 30000);
      this.pending.set(id, {
        method,
        resolve: (res) => {
          clearTimeout(timer);
          resolve(res);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.ws.send(JSON.stringify(payload));
    });
  }

  on(sessionId, method, handler) {
    const key = `${sessionId || ''}:${method}`;
    if (!this.listeners.has(key)) this.listeners.set(key, new Set());
    this.listeners.get(key).add(handler);
    return () => this.listeners.get(key)?.delete(handler);
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// In-page helpers (serialized into the page; must stay self-contained)
// ---------------------------------------------------------------------------

function brandonPageHelpers() {
  // Layout viewport (what CSS media queries see); innerWidth grows when a mobile browser zooms out to fit wide content
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = document.documentElement.clientHeight || window.innerHeight;
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  function parseCssColor(cssColor) {
    if (!cssColor || cssColor === 'transparent') return [0, 0, 0, 0];
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#000000';
    ctx.fillStyle = cssColor;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  }

  function compositeOver(fg, bg) {
    const a = fg[3];
    if (a >= 0.999) return [fg[0], fg[1], fg[2], 1];
    if (a <= 0.001) return bg;
    const outA = a + bg[3] * (1 - a);
    if (outA <= 0.001) return [255, 255, 255, 1];
    return [
      (fg[0] * a + bg[0] * bg[3] * (1 - a)) / outA,
      (fg[1] * a + bg[1] * bg[3] * (1 - a)) / outA,
      (fg[2] * a + bg[2] * bg[3] * (1 - a)) / outA,
      outA,
    ];
  }

  function relLuminance([r, g, b]) {
    const lin = [r, g, b].map((c) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  }

  function contrastRatio(a, b) {
    const l1 = relLuminance(a);
    const l2 = relLuminance(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function effectiveOpacity(el) {
    let op = 1;
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const cs = getComputedStyle(cur);
      if (cs.display === 'none' || cs.visibility === 'hidden') return 0;
      op *= parseFloat(cs.opacity);
      cur = cur.parentElement;
    }
    return op;
  }

  function hasFullClip(el) {
    const cs = getComputedStyle(el);
    if (cs.contentVisibility === 'hidden') return true;
    const cp = cs.clipPath || '';
    return /inset\([^)]*100%/.test(cp);
  }

  function inClosedDetails(el) {
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const parent = cur.parentElement;
      if (parent && parent.tagName === 'DETAILS' && !parent.open) {
        if (cur.tagName !== 'SUMMARY' || parent.querySelector(':scope > summary') !== cur) return true;
      }
      cur = parent;
    }
    return false;
  }

  function clippedByAncestor(el) {
    if (inClosedDetails(el)) return true;
    let cur = el;
    while (cur && cur.nodeType === 1) {
      if (hasFullClip(cur)) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  function isVisiblyRendered(el) {
    if (!el || !el.isConnected) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return false;
    if (rect.width <= 2 && rect.height <= 2 && cs.overflow === 'hidden') return false;
    return true;
  }

  // Perceivable = rendered, not faded out through an ancestor, not inside aria-hidden/inert, not clipped away
  function perceivable(el) {
    if (!isVisiblyRendered(el)) return false;
    if (effectiveOpacity(el) < 0.1) return false;
    if (el.closest('[aria-hidden="true"], [inert]')) return false;
    if (clippedByAncestor(el)) return false;
    return true;
  }

  function isElementHiddenOrClipped(el) {
    if (!el) return true;
    if (effectiveOpacity(el) < 0.85) return true;
    if (clippedByAncestor(el)) return true;
    if (el.getAttribute('data-reveal') === 'rule-draw') {
      const tr = getComputedStyle(el).transform;
      if (tr && tr !== 'none') {
        const m = tr.match(/matrix\(([^)]+)\)/);
        if (m && Math.abs(parseFloat(m[1].split(',')[0])) < 0.1) return true;
      }
    }
    if (el.getAttribute('data-reveal') === 'cascade') {
      const kids = [...el.children].filter((c) => getComputedStyle(c).display !== 'none');
      if (kids.some((c) => effectiveOpacity(c) < 0.85 || hasFullClip(c))) return true;
    }
    const inner = el.querySelector('.line-inner');
    if (inner) {
      const cs = getComputedStyle(inner);
      if (parseFloat(cs.opacity) < 0.85) return true;
      const tr = cs.transform;
      if (tr && tr !== 'none') {
        const m = tr.match(/matrix\(([^)]+)\)/);
        if (m) {
          const ty = Number(m[1].split(',')[5]) || 0;
          const h = inner.getBoundingClientRect().height || 1;
          if (Math.abs(ty) > h * 0.75) return true;
        }
      }
    }
    return false;
  }

  function isSrOnlyOrVisuallyHidden(el) {
    let cur = el;
    while (cur && cur.nodeType === 1 && cur !== document.body && cur !== document.documentElement) {
      const cls = typeof cur.className === 'string' ? cur.className : '';
      if (/\b(sr-only|visually-hidden|screen-reader-text|skip-link|a11y-hidden)\b/i.test(cls)) return true;
      const cs = getComputedStyle(cur);
      if (cs.clip === 'rect(0px, 0px, 0px, 0px)' || cs.clip === 'rect(1px, 1px, 1px, 1px)') return true;
      const cp = cs.clipPath || '';
      if (/inset\(\s*(50|100)%/.test(cp)) return true;
      const r = cur.getBoundingClientRect();
      if (r.width <= 2 && r.height <= 2 && (cs.overflow === 'hidden' || cs.overflow === 'clip')) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  // Detect visible text/card/interactive/media elements clipping past window.innerWidth + 4
  // even when html/body (or app root) masks documentElement.scrollWidth with overflow-x: clip/hidden.
  function detectClippedHorizontalOverflow() {
    const doc = document.documentElement;
    const vwNow = window.innerWidth || doc.clientWidth;
    const limit = vwNow + 4;
    const selector = [
      'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
      'p', 'li', 'blockquote', 'figcaption', 'dt', 'dd', 'td', 'th',
      'a[href]', 'button', 'input', 'select', 'textarea', 'summary',
      '[role="button"]', '[role="link"]',
      'article', 'figure', 'table', 'pre', 'img', 'svg', 'video',
      '[class*="card"]', '[class*="panel"]', '[class*="tile"]',
    ].join(', ');

    const hasScrollableXAncestor = (el) => {
      let cur = el.parentElement;
      while (cur && cur !== document.body && cur !== doc) {
        const ox = getComputedStyle(cur).overflowX;
        if (ox === 'auto' || ox === 'scroll') return true;
        cur = cur.parentElement;
      }
      return false;
    };

    const isAbsoluteOffscreen = (el, rect) => {
      if (rect.left < vwNow - 1) return false;
      let cur = el;
      while (cur && cur !== document.body && cur !== doc) {
        if (getComputedStyle(cur).position === 'absolute') return true;
        cur = cur.parentElement;
      }
      return false;
    };

    const isCroppedMediaFrame = (el) => {
      const tag = el.tagName;
      if (tag !== 'IMG' && tag !== 'SVG' && tag !== 'VIDEO' && tag !== 'CANVAS') return false;
      let cur = el.parentElement;
      while (cur && cur !== document.body && cur !== doc) {
        const ox = getComputedStyle(cur).overflowX;
        if (ox === 'hidden' || ox === 'clip') {
          const pr = cur.getBoundingClientRect();
          if (pr.right <= limit) return true;
        }
        cur = cur.parentElement;
      }
      return false;
    };

    const isRootContainer = (node) =>
      !node ||
      node === document.body ||
      node === doc ||
      node.tagName === 'MAIN' ||
      node.id === '__next' ||
      node.id === 'root' ||
      node.id === 'app';

    const isInsideMarqueeOrCarousel = (el) => {
      let cur = el.parentElement;
      const chain = [];
      while (cur && cur !== document.body && cur !== doc) {
        const role = (cur.getAttribute('role') || '').toLowerCase();
        const roleDesc = (cur.getAttribute('aria-roledescription') || '').toLowerCase();
        const cls = typeof cur.className === 'string' ? cur.className : '';
        if (
          role === 'marquee' ||
          roleDesc === 'carousel' ||
          /(?:^|[-_\s])(marquee|ticker|carousel|slider)(?:$|[-_\s])/i.test(cls) ||
          /(?:Marquee|Ticker|Carousel|Slider)\b/.test(cls)
        ) {
          return true;
        }
        chain.push(cur);
        cur = cur.parentElement;
      }

      // Structural detection for CSS-module hashed marquees / logo strips / carousels
      // that clip horizontally inside a non-root viewport-bounded mask without literal class names.
      for (let i = 0; i < chain.length; i++) {
        const mask = chain[i];
        if (isRootContainer(mask)) continue;
        const mcs = getComputedStyle(mask);
        if (mcs.overflowX !== 'hidden' && mcs.overflowX !== 'clip') continue;
        const mr = mask.getBoundingClientRect();
        if (mr.width < 120 || mr.right > limit) continue;

        const tracks = [el, ...chain.slice(0, i)];
        for (const track of tracks) {
          const tcs = getComputedStyle(track);
          if (tcs.animationName && tcs.animationName !== 'none' && tcs.animationIterationCount === 'infinite') {
            return true;
          }
          const kids = [...track.children].filter((c) => {
            const ccs = getComputedStyle(c);
            return ccs.display !== 'none' && ccs.visibility !== 'hidden';
          });
          if (kids.length < 4) continue;
          const isFlexRow =
            (tcs.display === 'flex' || tcs.display === 'inline-flex') &&
            (tcs.flexDirection === 'row' || tcs.flexDirection === 'row-reverse') &&
            tcs.flexWrap === 'nowrap';
          const isGridRow =
            (tcs.display === 'grid' || tcs.display === 'inline-grid') &&
            (tcs.gridAutoFlow.includes('column') ||
              kids.every((k) => Math.abs(k.getBoundingClientRect().top - kids[0].getBoundingClientRect().top) <= 24));
          if (!isFlexRow && !isGridRow) continue;
          if (track.scrollWidth <= mask.clientWidth * 1.25) continue;

          const hintCls = `${typeof track.className === 'string' ? track.className : ''} ${typeof mask.className === 'string' ? mask.className : ''} ${typeof el.className === 'string' ? el.className : ''}`;
          const logoStripHint = /(logo|brand|partner|client|sponsor|slide|track|strip|reel)/i.test(hintCls);
          const compactMediaItems = kids.every((k) => {
            const kr = k.getBoundingClientRect();
            const txt = (k.innerText || k.textContent || '').replace(/\s+/g, ' ').trim();
            return kr.height <= 160 && (txt.length <= 36 || Boolean(k.querySelector('svg, img, picture')));
          });
          if (logoStripHint || compactMediaItems) return true;
        }
      }
      return false;
    };

    let maxOverflow = 0;
    const offenders = [];
    const seen = new Set();

    for (const el of document.querySelectorAll(selector)) {
      if (!perceivable(el)) continue;
      if (positionFixed(el)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;
      if (rect.right <= 0 || rect.bottom <= 0) continue;
      if (isSrOnlyOrVisuallyHidden(el)) continue;
      if (hasScrollableXAncestor(el)) continue;
      if (isAbsoluteOffscreen(el, rect)) continue;
      if (isCroppedMediaFrame(el)) continue;
      if (isInsideMarqueeOrCarousel(el)) continue;

      const cs = getComputedStyle(el);
      let effectiveRight = rect.right;
      const ownOx = cs.overflowX;
      if (
        ownOx !== 'hidden' &&
        ownOx !== 'clip' &&
        ownOx !== 'auto' &&
        ownOx !== 'scroll' &&
        el.clientWidth > 0 &&
        el.scrollWidth > el.clientWidth + 4
      ) {
        effectiveRight = Math.max(effectiveRight, rect.left + el.scrollWidth);
      }

      if (effectiveRight > limit) {
        const overflowPx = Math.round(effectiveRight - vwNow);
        if (overflowPx > maxOverflow) maxOverflow = overflowPx;
        if (offenders.length < 6) {
          const tag = el.tagName.toLowerCase();
          const label = (
            el.innerText ||
            el.getAttribute('aria-label') ||
            el.getAttribute('alt') ||
            (typeof el.className === 'string' ? el.className : '') ||
            ''
          )
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 48);
          const key = `${tag}|${label}|${overflowPx}`;
          if (!seen.has(key)) {
            seen.add(key);
            offenders.push({ tag, label, overflowPx });
          }
        }
      }
    }

    offenders.sort((a, b) => b.overflowPx - a.overflowPx);
    return { overflowPx: maxOverflow, offenders: offenders.slice(0, 3) };
  }

  // Can the visitor scroll sideways, does a phone zoom out, or does root overflow-x: clip/hidden
  // silently chop visible text, cards, or interactive elements past window.innerWidth?
  function horizontalOverflowDetail() {
    const doc = document.documentElement;
    const cw = doc.clientWidth || window.innerWidth;
    if (window.innerWidth - cw > 40) {
      return { overflowX: Math.round(window.innerWidth - cw), clipped: false, offenders: [] };
    }
    const hx = getComputedStyle(doc).overflowX;
    const bx = document.body ? getComputedStyle(document.body).overflowX : 'visible';
    let rootOx = hx !== 'visible' ? hx : bx;
    if (rootOx !== 'hidden' && rootOx !== 'clip') {
      const appRoot = document.querySelector('#__next, #root, #app');
      if (appRoot) {
        const ax = getComputedStyle(appRoot).overflowX;
        if (ax === 'hidden' || ax === 'clip') rootOx = ax;
      }
    }

    const sw = Math.max(doc.scrollWidth, document.body ? document.body.scrollWidth : 0);
    const scrollOverflow = Math.max(0, Math.round(sw - cw));

    if (rootOx === 'hidden' || rootOx === 'clip') {
      const clipped = detectClippedHorizontalOverflow();
      if (clipped.overflowPx > 0) {
        return {
          overflowX: Math.max(scrollOverflow, clipped.overflowPx),
          clipped: true,
          offenders: clipped.offenders,
        };
      }
      return { overflowX: 0, clipped: false, offenders: [] };
    }

    return { overflowX: scrollOverflow, clipped: false, offenders: [] };
  }

  function horizontalOverflow() {
    return horizontalOverflowDetail().overflowX;
  }

  function visibleTextChars() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const cache = new Map();
    let n = 0;
    let node;
    while ((node = walker.nextNode())) {
      const t = node.data.trim();
      if (!t) continue;
      const el = node.parentElement;
      if (!el || el.closest('script, style, noscript, template')) continue;
      let ok = cache.get(el);
      if (ok === undefined) {
        ok = perceivable(el);
        cache.set(el, ok);
      }
      if (ok) n += t.length;
    }
    return n;
  }

  function positionFixed(el) {
    let cur = el;
    while (cur && cur.nodeType === 1) {
      if (getComputedStyle(cur).position === 'fixed') return true;
      cur = cur.parentElement;
    }
    return false;
  }

  return {
    vw,
    vh,
    parseCssColor,
    compositeOver,
    contrastRatio,
    effectiveOpacity,
    hasFullClip,
    clippedByAncestor,
    isVisiblyRendered,
    isSrOnlyOrVisuallyHidden,
    perceivable,
    isElementHiddenOrClipped,
    horizontalOverflow,
    horizontalOverflowDetail,
    visibleTextChars,
    positionFixed,
  };
}

// Synchronous: script execution is disabled in this pass, so timers and promises never resolve.
function runBrandonNoJsAudit(H) {
  const reveals = [...document.querySelectorAll('[data-reveal]')];
  const h1 = document.querySelector('h1');
  const hidden = reveals.filter((el) => {
    if (getComputedStyle(el).display === 'none') return false;
    const r = el.getBoundingClientRect();
    if (r.width < 1 && r.height < 1) return false;
    return H.isElementHiddenOrClipped(el);
  });
  return {
    mode: 'no-js',
    viewportWidth: H.vw,
    overflowX: H.horizontalOverflow(),
    h1Exists: Boolean(h1),
    h1Hidden: h1 ? H.isElementHiddenOrClipped(h1) : false,
    usesRevealGate: reveals.length > 0,
    hiddenRevealCount: hidden.length,
    hiddenRevealTypes: hidden.slice(0, 10).map((el) => el.getAttribute('data-reveal') || el.tagName),
    visibleTextChars: H.visibleTextChars(),
  };
}

async function runBrandonPageAudit(mode, H) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const vw = H.vw;
  const vh = H.vh;

  // Collision and overflow sweep plus choreography telemetry (nested so it serializes with this function)
  async function collisionSweep(H, vw, vh) {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const alpha = (c) => (H.parseCssColor(c) || [0, 0, 0, 0])[3];
    const findings = new Map();
    const label = (el) => (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const path = (el) => {
      const parts = [];
      for (let a = el; a && a !== document.body && parts.length < 4; a = a.parentElement) {
        parts.unshift(a.tagName.toLowerCase() + (a.id ? '#' + a.id : (typeof a.className === 'string' && a.className.trim() ? '.' + a.className.trim().split(/\s+/)[0] : '')));
      }
      return parts.join('>');
    };
    const sectionOf = (el) => { const s = el.closest('section[id], [id]'); return s ? '#' + s.id : ''; };
    const record = (kind, el, detail, el2) => {
      const key = kind + '|' + label(el) + '|' + (el2 ? label(el2) : '');
      if (findings.has(key)) return;
      findings.set(key, { kind, text: label(el), other: el2 ? label(el2) : undefined, where: sectionOf(el) || path(el), detail });
    };
    const inFixed = (el) => { for (let a = el; a && a !== document.documentElement; a = a.parentElement) { if (getComputedStyle(a).position === 'fixed') return true; } return false; };
    const layerCache = new Map();
    const layerOf = (el) => { if (layerCache.has(el)) return layerCache.get(el); let L = null; for (let a = el; a && a !== document.body; a = a.parentElement) { const ps = getComputedStyle(a).position; if (ps === 'sticky' || ps === 'fixed') { L = a; break; } } layerCache.set(el, L); return L; };
    const ariaHidden = (el) => !!el.closest('[aria-hidden="true"], [inert]');
    const occluded = (el, x, y, other) => {
      const stack = document.elementsFromPoint(x, y);
      for (const s of stack) {
        if (s === el || el.contains(s) || s.contains(el)) return false;
        if (other && (s === other || s.contains(other) || other.contains(s))) continue;
        const cs = getComputedStyle(s);
        if (alpha(cs.backgroundColor) > 0.9 || /^(IMG|VIDEO|CANVAS|PICTURE|SVG)$/i.test(s.tagName)) return true;
      }
      return false;
    };
    const docH = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight);
    const step = Math.max(Math.floor(vh * 0.5), 300);
    const steps = Math.min(Math.ceil(docH / step) + 1, 90);
    const stride = Math.max(step, Math.ceil(docH / steps));
    let framesChecked = 0;
    const frameWords = [];
    const themes = [];
    const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const surfaceAt = (x, y) => {
      for (const s of document.elementsFromPoint(x, y)) {
        const c = H.parseCssColor(getComputedStyle(s).backgroundColor);
        if (c && c[3] > 0.9) return lum(c);
        if (/^(IMG|VIDEO|CANVAS)$/.test(s.tagName)) return null;
      }
      const b = H.parseCssColor(getComputedStyle(document.body).backgroundColor) || H.parseCssColor(getComputedStyle(document.documentElement).backgroundColor);
      return b && b[3] > 0.5 ? lum(b) : 1;
    };
    const prevCuts = new Map();
    const maxScroll = () => Math.max(document.body.scrollHeight, document.documentElement.scrollHeight) - window.innerHeight;
    for (let y = 0; y <= docH; y += stride) {
      window.scrollTo({ top: y, left: 0, behavior: 'instant' });
      await wait(160);
      framesChecked++;
      // Collect visible glyph boxes of direct text nodes
      const lines = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: (n) => n.data.trim().length > 0 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
      const elOk = new Map();
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement;
        if (!el || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION|TITLE)$/.test(el.tagName)) continue;
        let ok = elOk.get(el);
        if (ok === undefined) {
          const r = el.getBoundingClientRect();
          ok = r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw && r.width > 1 && r.height > 1
            && H.perceivable(el) && H.effectiveOpacity(el) >= 0.85 && !ariaHidden(el) && !H.isSrOnlyOrVisuallyHidden(el)
            && alpha(getComputedStyle(el).color) > 0.3 && !inFixed(el);
          elOk.set(el, ok);
        }
        if (!ok) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const lr of range.getClientRects()) {
          if (lr.width < 2 || lr.height < 2) continue;
          if (lr.bottom <= 0 || lr.top >= vh || lr.right <= 0 || lr.left >= vw) continue;
          lines.push({ el, n, r: lr });
        }
      }
      const counted = new Set();
      let words = 0;
      for (const L of lines) { if (counted.has(L.n)) continue; counted.add(L.n); if (L.el.closest('footer, nav, [role="contentinfo"], [role="navigation"]')) continue; words += (L.n.data.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) || []).length; }
      frameWords.push(words);
      const sl = surfaceAt(vw / 2, vh / 2);
      if (sl !== null) themes.push({ y: scrollY, l: sl });
      // 1) Overlapping glyph boxes of unrelated text
      lines.sort((a, b) => a.r.top - b.r.top);
      for (let i = 0; i < lines.length; i++) {
        const A = lines[i];
        for (let j = i + 1; j < lines.length && lines[j].r.top < A.r.bottom; j++) {
          const B = lines[j];
          if (A.n === B.n || A.el === B.el || A.el.contains(B.el) || B.el.contains(A.el)) continue;
          if (layerOf(A.el) !== layerOf(B.el)) continue;
          const ix = Math.min(A.r.right, B.r.right) - Math.max(A.r.left, B.r.left);
          let iy = Math.min(A.r.bottom, B.r.bottom) - Math.max(A.r.top, B.r.top);
          if (ix <= 4 || iy <= 4) continue;
          // Stacked SplitText / per-line spans inside the same heading or normal-flow block with tight
          // display leading (line-height ~1.0) can overlap by ~8-14px in Range ascent/descent padding
          // without any visible glyph collision. Compare trimmed ink boxes when vertically stepped.
          const csA = getComputedStyle(A.el);
          const csB = getComputedStyle(B.el);
          if (!/^(absolute|fixed)$/.test(csA.position) && !/^(absolute|fixed)$/.test(csB.position)) {
            const blkSel = 'h1,h2,h3,h4,h5,h6,p,blockquote,figcaption';
            const blkA = A.el.closest(blkSel);
            const sameFlowBlock =
              Boolean(blkA && blkA === B.el.closest(blkSel)) ||
              Boolean(A.el.parentElement && A.el.parentElement === B.el.parentElement);
            if (sameFlowBlock) {
              const fsA = parseFloat(csA.fontSize) || 16;
              const fsB = parseFloat(csB.fontSize) || 16;
              const minFs = Math.min(fsA, fsB);
              if (Math.abs(B.r.top - A.r.top) >= minFs * 0.8) {
                const padA = Math.max(0, (A.r.height - fsA) / 2) + fsA * 0.12;
                const padB = Math.max(0, (B.r.height - fsB) / 2) + fsB * 0.12;
                const inkIy = Math.min(A.r.bottom - padA, B.r.bottom - padB) - Math.max(A.r.top + padA, B.r.top + padB);
                if (inkIy <= 4) continue;
                iy = inkIy;
              }
            }
          }
          const minArea = Math.min(A.r.width * A.r.height, B.r.width * B.r.height);
          if (ix * iy < minArea * 0.15) continue;
          const cx = Math.max(A.r.left, B.r.left) + ix / 2, cy = Math.max(A.r.top, B.r.top) + iy / 2;
          if (occluded(A.el, cx, cy, B.el) || occluded(B.el, cx, cy, A.el)) continue;
          record('overlap', A.el, `${Math.round(ix)}x${Math.round(iy)}px glyph overlap at scrollY ${Math.round(scrollY)}`, B.el);
        }
      }
      // 1b) Text held still under an opaque fixed/sticky top bar. Lines merely scrolling past a nav are
      // normal; a line cut at the final scroll position, or cut at the same viewport offset across two
      // frames with different scroll (pinned stage), is a static crop the visitor actually sees.
      const bars = [];
      for (const el of document.querySelectorAll('body *')) {
        const cs = getComputedStyle(el);
        if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
        const r = el.getBoundingClientRect();
        if (r.top > 1 || r.bottom < 24 || r.bottom > 160 || r.width < vw * 0.8 || cs.visibility === 'hidden') continue;
        if (H.effectiveOpacity(el) < 0.9 || alpha(cs.backgroundColor) < 0.9 || H.clippedByAncestor(el)) continue;
        bars.push({ el, bottom: r.bottom });
      }
      const sy = window.scrollY;
      const atEnd = sy >= maxScroll() - 2;
      const cuts = new Map();
      for (const B of bars) {
        for (const L of lines) {
          if (B.el.contains(L.el) || L.r.width < 8) continue;
          const fs = parseFloat(getComputedStyle(L.el).fontSize) || 16;
          const pad = Math.min(fs * 0.12, (L.r.height - fs) / 2 + fs * 0.12);
          const hidden = B.bottom - (L.r.top + pad);
          if (hidden < Math.max(4, fs * 0.15) || L.r.bottom - pad <= B.bottom + 4) continue;
          const x = Math.min(Math.max(L.r.left + L.r.width / 2, 1), vw - 1);
          const hit = document.elementFromPoint(x, Math.max(B.bottom - 3, 1));
          if (!hit || !(hit === B.el || B.el.contains(hit))) continue;
          cuts.set(L.n, L.r.top);
          const prev = prevCuts.get(L.n);
          const held = prev && Math.abs(prev.top - L.r.top) <= 2 && Math.abs(sy - prev.sy) >= 20;
          if (!atEnd && !held) continue;
          const tag = B.el.tagName.toLowerCase() + (typeof B.el.className === 'string' && B.el.className.trim() ? '.' + B.el.className.trim().split(/\s+/)[0] : '');
          record('occluded', L.el, `text cut ${Math.round(hidden)}px under fixed header <${tag}> (bottom ${Math.round(B.bottom)}px) ${atEnd ? 'at the end-of-page scroll position' : 'while pinned'} @scroll ${Math.round(sy)}`);
        }
      }
      prevCuts.clear();
      for (const [n, top] of cuts) prevCuts.set(n, { top, sy });
      // 2) Text clipped or protruding from its box
      const seen = new Set();
      for (const L of lines) {
        if (seen.has(L.n)) continue;
        const ecs = getComputedStyle(L.el);
        let depth = 0;
        for (let a = L.el; a && a !== document.body && depth < 6; a = a.parentElement, depth++) {
          const acs = getComputedStyle(a);
          if (acs.textOverflow === 'ellipsis' || acs.webkitLineClamp !== 'none' && acs.webkitLineClamp) break;
          if (/^inline/.test(acs.display) && a !== L.el) continue;
          const ar = a.getBoundingClientRect();
          if (ar.width >= vw * 0.92) break;
          const clips = /(hidden|clip)/.test(acs.overflowX);
          const bordered = ['Top', 'Right', 'Bottom', 'Left'].filter((s) => parseFloat(acs['border' + s + 'Width']) >= 1 && alpha(acs['border' + s + 'Color']) > 0.1 && acs['border' + s + 'Style'] !== 'none').length >= 2;
          const filled = alpha(acs.backgroundColor) > 0.1 && parseFloat(acs.borderRadius) > 0;
          if (!clips && !bordered && !filled) continue;
          if (a.scrollWidth > a.clientWidth * 1.5) break; // scroller or carousel track
          const out = Math.max(ar.left - L.r.left, L.r.right - ar.right);
          if (out > 2) {
            const inside = Math.min(L.r.right, ar.right) - Math.max(L.r.left, ar.left);
            if (inside > 4) {
              seen.add(L.n);
              record(clips ? 'clipped' : 'overflow', L.el, `text line extends ${Math.round(out)}px past its ${clips ? 'clipping' : 'bordered'} box <${a.tagName.toLowerCase()}${typeof a.className === 'string' && a.className ? '.' + a.className.trim().split(/\s+/)[0] : ''}>`);
            }
          }
          break;
        }
      }
      // 3) Hairlines and borders crossing or touching text
      const rules = [];
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (r.bottom < 0 || r.top > vh || r.width < 24) continue;
        const cs = getComputedStyle(el);
        if (/^inline/.test(cs.display) || cs.visibility === 'hidden' || H.effectiveOpacity(el) < 0.5 || H.clippedByAncestor(el)) continue;
        if (r.height <= 3 && (alpha(cs.backgroundColor) > 0.2 || el.tagName === 'HR')) rules.push({ el, y0: r.top, y1: r.bottom, x0: r.left, x1: r.right });
        for (const side of ['Top', 'Bottom']) {
          const bw = parseFloat(cs['border' + side + 'Width']);
          if (bw >= 1 && cs['border' + side + 'Style'] !== 'none' && alpha(cs['border' + side + 'Color']) > 0.2) {
            const y0 = side === 'Top' ? r.top : r.bottom - bw;
            rules.push({ el, y0, y1: y0 + bw, x0: r.left, x1: r.right, border: side.toLowerCase() });
          }
        }
        if (rules.length > 600) break;
      }
      // 3b) Vertical guides and side borders touching or crossing text (< 2px clearance)
      const vrules = [];
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw || r.height < 24) continue;
        const cs = getComputedStyle(el);
        if (/^inline/.test(cs.display) || cs.visibility === 'hidden' || H.effectiveOpacity(el) < 0.5 || H.clippedByAncestor(el)) continue;
        if (r.width <= 3 && alpha(cs.backgroundColor) > 0.2) vrules.push({ el, x0: r.left, x1: r.right, y0: r.top, y1: r.bottom });
        for (const side of ['Left', 'Right']) {
          const bw = parseFloat(cs['border' + side + 'Width']);
          if (bw >= 1 && cs['border' + side + 'Style'] !== 'none' && alpha(cs['border' + side + 'Color']) > 0.2) {
            const x0 = side === 'Left' ? r.left : r.right - bw;
            vrules.push({ el, x0, x1: x0 + bw, y0: r.top, y1: r.bottom, border: side.toLowerCase() });
          }
        }
        if (vrules.length > 600) break;
      }
      for (const R of vrules) {
        const rLayer = layerOf(R.el);
        for (const L of lines) {
          if (L.r.width < 12) continue;
          if (rLayer !== layerOf(L.el)) continue;
          const iy = Math.min(R.y1, L.r.bottom) - Math.max(R.y0, L.r.top);
          if (iy < L.r.height * 0.5) continue;
          const gap = Math.max(L.r.left - R.x1, R.x0 - L.r.right);
          if (gap >= 2) continue;
          // Ignore rules behind opaque sticky/fixed/z-indexed layers or occluded text
          const px = Math.min(Math.max((R.x0 + R.x1) / 2, L.r.left + 1), L.r.right - 1);
          const py = L.r.top + L.r.height / 2;
          if (occluded(L.el, px, py) || occluded(R.el, px, py)) continue;
          record('rule', L.el, `${R.border ? 'border-' + R.border + ' of' : 'vertical rule'} <${R.el.tagName.toLowerCase()}.${String(R.el.className).split(' ')[0]}> x${Math.round(R.x0)} ${gap < 0 ? 'crosses' : 'touches (' + gap.toFixed(1) + 'px)'} text line x${Math.round(L.r.left)}-${Math.round(L.r.right)} @scroll ${Math.round(scrollY)}`);
        }
      }
      for (const R of rules) {
        const rLayer = layerOf(R.el);
        for (const L of lines) {
          if (L.el === R.el || /^inline/.test(getComputedStyle(R.el).display) && R.el.contains(L.el)) continue;
          if (rLayer !== layerOf(L.el)) continue;
          const ix = Math.min(R.x1, L.r.right) - Math.max(R.x0, L.r.left);
          if (ix <= 4) continue;
          const fs = parseFloat(getComputedStyle(L.el).fontSize) || 16;
          // glyph box from Range rects includes ascent/descent; shrink a little for the real ink
          const top = L.r.top + fs * 0.12, bottom = L.r.bottom - fs * 0.12;
          const crosses = R.y1 > top && R.y0 < bottom;
          if (!crosses) continue;
          const px = Math.max(R.x0, L.r.left) + ix / 2;
          const py = (R.y0 + R.y1) / 2;
          if (occluded(L.el, px, py) || occluded(R.el, px, py)) continue;
          record('rule', L.el, `${R.border ? 'border-' + R.border + ' of' : 'rule'} <${R.el.tagName.toLowerCase()}.${String(R.el.className).split(' ')[0]}> y${Math.round(R.y0)} runs through text line y${Math.round(L.r.top)}-${Math.round(L.r.bottom)} @scroll ${Math.round(scrollY)}`);
        }
      }
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const list = [...findings.values()];
    // Choreography and editorial density telemetry
    let state = null, flips = 0;
    for (const t of themes) {
      const s = t.l < 0.2 ? 'dark' : t.l > 0.6 ? 'light' : state;
      if (state && s !== state) flips++;
      state = s || state;
    }
    const sticky = [];
    for (const el of document.querySelectorAll('body *')) {
      if (getComputedStyle(el).position !== 'sticky') continue;
      const r = el.getBoundingClientRect();
      if (r.width < vw * 0.5 || r.height < vh * 0.3 || !el.parentElement) continue;
      const runway = el.parentElement.getBoundingClientRect().height - r.height;
      if (runway > vh * 0.5) sticky.push(+(runway / vh).toFixed(2));
      if (sticky.length >= 20) break;
    }
    const px = (sel) => [...document.querySelectorAll(sel)].filter((e) => H.isVisiblyRendered(e) && (e.textContent || '').trim()).map((e) => parseFloat(getComputedStyle(e).fontSize) || 0);
    const display = Math.max(0, ...px('h1, h2'));
    const body = px('p').sort((a, b) => a - b);
    const bodyMedian = body.length ? body[Math.floor(body.length / 2)] : parseFloat(getComputedStyle(document.body).fontSize) || 16;
    const wv = frameWords.length ? frameWords : [0];
    const choreography = {
      wordsPerViewport: { median: [...wv].sort((a, b) => a - b)[Math.floor(wv.length / 2)], p75: [...wv].sort((a, b) => a - b)[Math.floor(wv.length * 0.75)], max: Math.max(...wv) },
      themeFlips: flips,
      themeFlipsPer10kPx: +(flips / Math.max(docH, 1) * 10000).toFixed(2),
      stickyStages: { count: sticky.length, runwaysVh: sticky },
      displayPx: Math.round(display),
      bodyPx: Math.round(bodyMedian),
      displayToBodyRatio: +(display / Math.max(bodyMedian, 1)).toFixed(2),
      docHeightVh: +(docH / vh).toFixed(1),
    };
    const kinds = {};
    for (const f of list) kinds[f.kind] = (kinds[f.kind] || 0) + 1;
    // one example per kind first so every kind of finding reaches the report
    const firsts = Object.keys(kinds).map((k) => list.find((f) => f.kind === k));
    const items = [...firsts, ...list.filter((f) => !firsts.includes(f))].slice(0, 12);
    return { framesChecked, count: list.length, kinds, items, choreography };
  }

  if (document.fonts && document.fonts.ready) {
    try { await Promise.race([document.fonts.ready, wait(3000)]); } catch {}
  }
  await wait(mode === 'normal' ? 220 : 120);

  // Performance snapshot before the audit scrolls (LCP and blocking time of the real first view)
  const P = window.__brandonPerf || null;
  const perfAtLoad = P
    ? { lcp: P.lcp, lcpTag: P.lcpTag, tbt: Math.round(P.tbt), longTasks: P.longTasks, clsLoad: +P.cls().toFixed(3) }
    : null;

  // Scroll the full document so reveals fire and lazy images load before judgment
  const totalHeight = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight);
  const step = Math.max(Math.floor(vh * 0.75), 320);
  for (let y = 0; y <= totalHeight; y += step) {
    window.scrollTo({ top: y, left: 0, behavior: 'instant' });
    await wait(140);
  }
  window.scrollTo({ top: totalHeight, left: 0, behavior: 'instant' });
  await wait(220);
  const pendingNow = [...document.querySelectorAll('img')].filter((img) => {
    const cs = getComputedStyle(img);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && !img.complete;
  });
  if (pendingNow.length > 0) {
    await Promise.race([
      Promise.all(pendingNow.map((img) => new Promise((resolve) => {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', resolve, { once: true });
      }))),
      wait(3500),
    ]);
  }
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  await wait(mode === 'normal' ? 1150 : 150);

  const overflowDetail = H.horizontalOverflowDetail();
  const overflowX = overflowDetail.overflowX;
  const reveals = [...document.querySelectorAll('[data-reveal]')];
  const usesRevealGate = reveals.length > 0;
  const h1 = document.querySelector('h1');
  const h1Hidden = h1 ? H.isElementHiddenOrClipped(h1) : false;
  const hiddenReveals = reveals.filter((el) => {
    if (getComputedStyle(el).display === 'none') return false;
    const r = el.getBoundingClientRect();
    if (r.width < 1 && r.height < 1) return false;
    return H.isElementHiddenOrClipped(el);
  });
  const visibleText = H.visibleTextChars();

  if (mode === 'reduced-motion') {
    let infiniteAnimations = 0;
    try {
      for (const a of document.getAnimations()) {
        const timing = a.effect && a.effect.getTiming ? a.effect.getTiming() : null;
        if (!timing || timing.iterations !== Infinity || a.playState !== 'running') continue;
        const target = a.effect.target;
        const el = target instanceof Element ? target : target && target.element;
        if (!el || H.perceivable(el)) infiniteAnimations++;
      }
    } catch {}
    return {
      mode,
      viewportWidth: vw,
      overflowX,
      h1Exists: Boolean(h1),
      h1Hidden,
      usesRevealGate,
      hiddenRevealCount: hiddenReveals.length,
      hiddenRevealTypes: hiddenReveals.slice(0, 10).map((el) => el.getAttribute('data-reveal') || el.tagName),
      visibleTextChars: visibleText,
      infiniteAnimations,
    };
  }

  // ---- Whole-document style pass: shadows, gradient text, background media, pointer-only elements, palette
  const interactiveSel = 'a[href], button, input, select, textarea, summary, label, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [tabindex]';
  function splitCssLayers(str) {
    const layers = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === ',' && depth === 0) {
        layers.push(str.slice(start, i).trim());
        start = i + 1;
      }
    }
    const tail = str.slice(start).trim();
    if (tail) layers.push(tail);
    return layers;
  }
  function hasHeavyBoxShadow(sh) {
    if (!sh || sh === 'none') return false;
    for (const layer of splitCssLayers(sh)) {
      if (/\binset\b/i.test(layer)) continue;
      const colorMatch = layer.match(/(?:rgba?|hsla?|color|oklch|oklab)\([^)]+\)|#[0-9a-f]{3,8}\b/i);
      if (colorMatch && H.parseCssColor(colorMatch[0])[3] < 0.01) continue;
      const px = [...layer.matchAll(/(-?\d+(?:\.\d+)?)px/g)].map((m) => Math.abs(parseFloat(m[1])));
      if (px.length >= 3 && (px[1] >= 12 || px[2] >= 20)) return true;
    }
    return false;
  }
  const palette = new Map();
  const addColor = (css, weight) => {
    const c = H.parseCssColor(css);
    if (c[3] < 0.5 || weight <= 0) return;
    const hex = '#' + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();
    palette.set(hex, (palette.get(hex) || 0) + weight);
  };
  addColor(getComputedStyle(document.documentElement).backgroundColor, vw * vh);
  addColor(getComputedStyle(document.body).backgroundColor, vw * vh);

  let gradientTextCount = 0;
  let heavyShadowCount = 0;
  let backdropBlurCount = 0;
  let pillBadgeCount = 0;
  let pointerOnlyElements = 0;
  const radiusHist = new Map();
  const bgMedia = [];
  const countedPillEls = new Set();
  const usedFontSet = new Set();
  const genericFontKeywords = new Set([
    'sans-serif', 'serif', 'monospace', 'cursive', 'fantasy', 'system-ui',
    'ui-sans-serif', 'ui-serif', 'ui-monospace', '-apple-system', 'blinkmacsystemfont',
    'emoji', 'math', 'fangsong', 'inherit', 'initial', 'unset',
  ]);
  const recordUsedFont = (fontFamilyStr) => {
    if (usedFontSet.size >= 12 || !fontFamilyStr) return;
    const first = String(fontFamilyStr).split(',')[0].trim().replace(/^['"]|['"]$/g, '');
    if (!first || genericFontKeywords.has(first.toLowerCase())) return;
    usedFontSet.add(first);
  };
  const parseRadiusPx = (raw, refPx) => {
    if (!raw) return 0;
    const v = parseFloat(raw) || 0;
    return raw.trim().endsWith('%') ? (v / 100) * refPx : v;
  };
  if (document.body) recordUsedFont(getComputedStyle(document.body).fontFamily);
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none') continue;
    if ((cs.webkitBackgroundClip === 'text' || cs.backgroundClip === 'text') && H.parseCssColor(cs.color)[3] < 0.05) gradientTextCount++;
    if (hasHeavyBoxShadow(cs.boxShadow)) heavyShadowCount++;
    const r = el.getBoundingClientRect();
    const bf = cs.backdropFilter || cs.webkitBackdropFilter || '';
    if (bf && bf !== 'none' && r.width >= 24 && r.height >= 16) {
      const blurMatch = bf.match(/\bblur\(\s*([\d.]+)/i);
      if (blurMatch && parseFloat(blurMatch[1]) > 0 && H.perceivable(el)) {
        backdropBlurCount++;
      }
    }
    if (
      r.width >= 20 &&
      r.width <= 320 &&
      r.height >= 14 &&
      r.height <= 44 &&
      !el.matches('a[href], button, input, select, textarea, [role="button"], [role="link"], [role="tab"]') &&
      !el.closest('a[href], button, [role="button"], [role="link"], [role="tab"]') &&
      H.perceivable(el) &&
      !H.isSrOnlyOrVisuallyHidden(el)
    ) {
      let hasCountedAncestor = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (countedPillEls.has(p)) {
          hasCountedAncestor = true;
          break;
        }
      }
      if (!hasCountedAncestor) {
        const pillText = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        const hasBlockChild = Boolean(el.querySelector('h1, h2, h3, h4, h5, h6, p, ul, ol, table, form'));
        if (pillText.length >= 1 && pillText.length <= 48 && !hasBlockChild) {
          const hasSurface =
            H.parseCssColor(cs.backgroundColor)[3] >= 0.06 ||
            parseFloat(cs.borderTopWidth) > 0;
          if (hasSurface) {
            const cls = typeof el.className === 'string' ? el.className : '';
            const refDim = Math.min(r.width, r.height);
            const minRadius = Math.min(
              parseRadiusPx(cs.borderTopLeftRadius, refDim),
              parseRadiusPx(cs.borderTopRightRadius, refDim),
              parseRadiusPx(cs.borderBottomLeftRadius, refDim),
              parseRadiusPx(cs.borderBottomRightRadius, refDim)
            );
            const isPillShape = minRadius >= Math.max(10, r.height / 2 - 1) && r.width > r.height * 1.15;
            const isNamedBadge =
              /(?:^|[-_\s])(badge|pill|chip)(?:$|[-_\s])/i.test(cls) &&
              minRadius >= 8;
            if (isPillShape || isNamedBadge) {
              countedPillEls.add(el);
              pillBadgeCount++;
            }
          }
        }
      }
    }
    if (
      usedFontSet.size < 12 &&
      H.perceivable(el) &&
      [...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue && n.nodeValue.trim().length > 0)
    ) {
      recordUsedFont(cs.fontFamily);
    }
    if (cs.backgroundImage && cs.backgroundImage !== 'none' && r.width >= 32 && r.height >= 32) {
      bgMedia.push({ el, left: r.left + scrollX, top: r.top + scrollY, right: r.right + scrollX, bottom: r.bottom + scrollY });
    }
    if (cs.cursor === 'pointer' && el.parentElement && getComputedStyle(el.parentElement).cursor !== 'pointer' && !el.matches(interactiveSel) && !el.closest(interactiveSel)) {
      pointerOnlyElements++;
    }
    const area = r.width * r.height;
    if (area >= vw * vh * 0.04) addColor(cs.backgroundColor, area);
    const br = cs.borderTopLeftRadius;
    if (br && br !== '0px' && (H.parseCssColor(cs.backgroundColor)[3] > 0.05 || parseFloat(cs.borderTopWidth) > 0)) {
      radiusHist.set(br, (radiusHist.get(br) || 0) + 1);
    }
  }

  // ---- Fonts: loaded vs declared vs failed (local()-only metric fallbacks are not webfonts)
  const fontFaceHasUrl = new Map();
  const fontFaceSeen = new Set();
  const walkCssRules = (rules) => {
    if (!rules) return;
    for (const rule of rules) {
      if (rule.type === CSSRule.FONT_FACE_RULE) {
        const fam = (rule.style.getPropertyValue('font-family') || '').trim().replace(/^['"]|['"]$/g, '').toLowerCase();
        if (!fam) continue;
        fontFaceSeen.add(fam);
        if (/\burl\s*\(/i.test(rule.style.getPropertyValue('src') || '')) fontFaceHasUrl.set(fam, true);
      } else if (rule.cssRules) walkCssRules(rule.cssRules);
      else if (rule.styleSheet) {
        try { walkCssRules(rule.styleSheet.cssRules); } catch {}
      }
    }
  };
  let reducedMotionRules = 0;
  const walkMedia = (rules) => {
    for (const r of rules) {
      try {
        if (r.media && /prefers-reduced-motion/.test(r.media.mediaText)) reducedMotionRules++;
        if (r.cssRules) walkMedia(r.cssRules);
      } catch {}
    }
  };
  for (const sheet of document.styleSheets) {
    try { walkCssRules(sheet.cssRules); walkMedia(sheet.cssRules); } catch {}
  }
  const isFallbackOrLocalOnlyFont = (family) => {
    const lower = family.toLowerCase();
    if (fontFaceSeen.has(lower)) return !fontFaceHasUrl.get(lower);
    return /(?:^|[\s_-])fallback(?:$|[\s_-])/i.test(lower);
  };
  const famList = (status) => (document.fonts
    ? [...new Set([...document.fonts].filter((f) => f.status === status).map((f) => f.family.replace(/^['"]|['"]$/g, '')).filter((f) => !isFallbackOrLocalOnlyFont(f)))]
    : []);
  const loadedFonts = famList('loaded');
  const erroredFonts = famList('error');
  const loadedLower = new Set(loadedFonts.map((f) => f.toLowerCase()));
  const systemFonts = new Set([
    'system-ui', '-apple-system', 'blinkmacsystemfont', 'segoe ui', 'roboto', 'helvetica neue', 'helvetica', 'arial',
    'georgia', 'times new roman', 'times', 'courier new', 'courier', 'ui-sans-serif', 'ui-serif', 'ui-monospace',
    'sans-serif', 'serif', 'monospace', 'cursive', 'fantasy', 'emoji', 'math', 'fangsong', 'sf pro', 'sf pro display',
    'sf pro text', 'sf mono', 'menlo', 'monaco', 'consolas', 'liberation sans', 'dejavu sans',
  ]);
  const firstFamily = (el) => (el ? (getComputedStyle(el).fontFamily || '').split(',')[0].trim().replace(/^['"]|['"]$/g, '') : '');
  const unloadedWebFonts = [];
  for (const el of [h1, document.body].filter(Boolean)) {
    const first = firstFamily(el);
    if (!first) continue;
    const lower = first.toLowerCase();
    if (!systemFonts.has(lower) && !isFallbackOrLocalOnlyFont(first) && !loadedLower.has(lower) && !unloadedWebFonts.includes(first)) {
      unloadedWebFonts.push(first);
    }
  }
  const WORKHORSE = /^(inter|geist|geist mono|dm sans|satoshi|space grotesk|poppins|montserrat|roboto|open sans|lato|helvetica( neue)?|arial)( variable)?$/i;
  const workhorseOnly = loadedFonts.length > 0 && loadedFonts.every((f) => WORKHORSE.test(f));

  // ---- Headline orphans: a short word that fell off a running line (deliberate one-word stacks are not orphans)
  function detectVisualOrphans(selector) {
    const findings = [];
    for (const heading of document.querySelectorAll(selector)) {
      if (!H.perceivable(heading)) continue;
      const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
      const words = [];
      let node;
      while ((node = walker.nextNode())) {
        if (!node.data || !node.data.trim()) continue;
        if (node.parentElement?.closest('[aria-hidden="true"]')) continue;
        const pcs = getComputedStyle(node.parentElement);
        if (pcs.display === 'none' || pcs.visibility === 'hidden') continue;
        const re = /\S+/g;
        let m;
        while ((m = re.exec(node.data)) !== null) {
          const range = document.createRange();
          range.setStart(node, m.index);
          range.setEnd(node, m.index + m[0].length);
          const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
          if (!rects.length) continue;
          words.push({
            word: m[0],
            midY: rects[0].top + rects[0].height / 2,
            height: rects[0].height,
            left: Math.min(...rects.map((r) => r.left)),
            right: Math.max(...rects.map((r) => r.right)),
          });
        }
      }
      if (words.length < 3) continue;
      const lines = [];
      for (const w of words) {
        const tol = Math.max(4, w.height * 0.45);
        let line = lines.find((l) => Math.abs(l.midY - w.midY) <= tol);
        if (!line) {
          line = { midY: w.midY, minLeft: w.left, maxRight: w.right, words: [] };
          lines.push(line);
        } else {
          line.minLeft = Math.min(line.minLeft, w.left);
          line.maxRight = Math.max(line.maxRight, w.right);
        }
        line.words.push(w.word);
      }
      lines.sort((a, b) => a.midY - b.midY);
      if (lines.length < 2) continue;
      const last = lines[lines.length - 1];
      const prev = lines[lines.length - 2];
      if (last.words.length !== 1 || prev.words.length < 2) continue;
      const lastWidth = Math.max(0, last.maxRight - last.minLeft);
      const maxPrev = Math.max(...lines.slice(0, -1).map((l) => Math.max(0, l.maxRight - l.minLeft)));
      const fillRatio = maxPrev > 0 ? lastWidth / maxPrev : 1;
      const clean = last.words[0].replace(/[^\p{L}\p{N}]/gu, '');
      if (fillRatio < 0.4 || (clean.length <= 4 && fillRatio < 0.55)) {
        findings.push({
          tag: heading.tagName,
          text: heading.textContent.replace(/\s+/g, ' ').trim().slice(0, 80),
          lineCount: lines.length,
          orphanWord: last.words[0],
          fillRatio: +fillRatio.toFixed(2),
        });
      }
    }
    return findings;
  }
  const h1Orphans = detectVisualOrphans('h1');
  const h2Orphans = detectVisualOrphans('h2');

  // ---- Text nodes of headings that touch without whitespace (verified against the accessibility tree later)
  function hasBreakBetween(heading, a, b) {
    const range = document.createRange();
    range.setStartAfter(a);
    range.setEndBefore(b);
    if (range.cloneContents().querySelector('br')) return true;
    let n = a;
    while (n && n !== heading) {
      let sib = n.nextSibling;
      while (sib) {
        if (sib.nodeType === 1 && sib.tagName === 'BR') return true;
        if (sib.contains && sib.contains(b)) return false;
        if (sib.nodeType === 1 && sib.querySelector && sib.querySelector('br')) return true;
        sib = sib.nextSibling;
      }
      n = n.parentNode;
    }
    return false;
  }
  function sameLine(a, b) {
    try {
      const ra = document.createRange();
      ra.setStart(a, Math.max(0, a.data.length - 1));
      ra.setEnd(a, a.data.length);
      const rb = document.createRange();
      rb.setStart(b, 0);
      rb.setEnd(b, Math.min(1, b.data.length));
      const A = ra.getBoundingClientRect();
      const B = rb.getBoundingClientRect();
      if (A.height <= 0 || B.height <= 0) return true;
      return Math.abs(A.top + A.height / 2 - (B.top + B.height / 2)) <= Math.max(4, Math.max(A.height, B.height) * 0.45);
    } catch {
      return true;
    }
  }
  const missingSpaces = [];
  for (const heading of document.querySelectorAll('h1, h2, h3')) {
    if (!H.isVisiblyRendered(heading)) continue;
    const rawText = (heading.innerText || heading.textContent || '').replace(/\s+/g, ' ').trim();
    const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let t;
    while ((t = walker.nextNode())) {
      if (!t.data.length || t.parentElement?.closest('[aria-hidden="true"]')) continue;
      const pcs = t.parentElement ? getComputedStyle(t.parentElement) : null;
      if (pcs && (pcs.display === 'none' || pcs.visibility === 'hidden')) continue;
      nodes.push(t);
    }
    for (let i = 0; i < nodes.length - 1; i++) {
      const a = nodes[i];
      const b = nodes[i + 1];
      if (/\s$/.test(a.data) || /^\s/.test(b.data)) continue;
      if (!/[\p{L}\p{N}]$/u.test(a.data) || !/^[\p{L}\p{N}]/u.test(b.data)) continue;
      if (hasBreakBetween(heading, a, b)) continue;
      const left = (a.data.match(/[\p{L}\p{N}]+$/u) || [''])[0];
      const right = (b.data.match(/^[\p{L}\p{N}]+/u) || [''])[0];
      if (!sameLine(a, b) || (left.length >= 2 && right.length >= 2)) {
        missingSpaces.push({ tag: heading.tagName, boundary: `${left}|${right}`, text: rawText.slice(0, 80) });
      }
    }
  }

  // ---- Contrast (WCAG 2.1) on perceivable text; text over images, video, canvas or gradients goes to visual review
  const media = [];
  let fixedBackdrop = false;
  for (const m of document.querySelectorAll('img, video, canvas, picture, iframe, object, embed, svg image')) {
    const cs = getComputedStyle(m);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = m.getBoundingClientRect();
    if (r.width < 8 || r.height < 8 || H.effectiveOpacity(m) < 0.1) continue;
    if (H.positionFixed(m) && r.width * r.height >= vw * vh * 0.5) fixedBackdrop = true;
    media.push({ el: m, left: r.left + scrollX, top: r.top + scrollY, right: r.right + scrollX, bottom: r.bottom + scrollY });
  }
  const overlap = (a, b) => {
    const x = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
    const y = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    return (x * y) / Math.max(1, (a.right - a.left) * (a.bottom - a.top));
  };
  // Opaque background painted by an ::before/::after layer that covers the element (common for nav bars and cards)
  function pseudoBackdrop(cur, er) {
    for (const ps of ['::before', '::after']) {
      const p = getComputedStyle(cur, ps);
      if (!p.content || p.content === 'none') continue;
      if (p.position !== 'absolute' && p.position !== 'fixed') continue;
      const bg = H.parseCssColor(p.backgroundColor);
      if (bg[3] < 0.999) continue;
      const cr = cur.getBoundingClientRect();
      const h = parseFloat(p.height);
      if (Number.isFinite(h) && h < Math.min(er.height, cr.height) * 0.9) continue;
      return bg;
    }
    return null;
  }
  // Non-ancestor layers painted underneath the text (sibling background plates), read from the hit-test stack
  function stackBackdrop(el, er) {
    if (er.bottom <= 0 || er.top >= innerHeight || er.right <= 0 || er.left >= innerWidth) return { inView: false };
    const x = Math.min(innerWidth - 1, Math.max(0, er.left + Math.min(er.width / 2, 12)));
    const y = Math.min(innerHeight - 1, Math.max(0, er.top + er.height / 2));
    const stack = document.elementsFromPoint(x, y);
    const own = stack.findIndex((n) => n === el || el.contains(n) || (n.contains(el) && n !== document.body && n !== document.documentElement));
    if (own < 0) return { inView: true, occluded: true };
    for (const n of stack.slice(own)) {
      if (n.contains(el) || n === document.body || n === document.documentElement) continue;
      const cs = getComputedStyle(n);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return { inView: true, overMedia: true };
      if (/^(IMG|VIDEO|CANVAS|PICTURE|IFRAME|SVG)$/i.test(n.tagName)) return { inView: true, overMedia: true };
      const bg = H.parseCssColor(cs.backgroundColor);
      if (bg[3] >= 0.999) return { inView: true, bg };
      if (bg[3] > 0.001 || (cs.backdropFilter && cs.backdropFilter !== 'none')) return { inView: true, unverifiable: true };
    }
    return { inView: true };
  }
  function backgroundOf(el) {
    const layers = [];
    let cur = el;
    let opaqueEl = null;
    let positionedLayer = false;
    const er = el.getBoundingClientRect();
    while (cur && cur.nodeType === 1) {
      const cs = getComputedStyle(cur);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return { overMedia: true };
      let bg = H.parseCssColor(cs.backgroundColor);
      // An ancestor only backs the text where its box actually sits under it (labels overflowing a 2px bar or marker)
      if (bg[3] > 0.001 && cur !== el && cur !== document.body && cur !== document.documentElement && er.width * er.height > 0) {
        const cr = cur.getBoundingClientRect();
        if (overlap(er, cr) < 0.5) bg = [0, 0, 0, 0];
      }
      if (bg[3] > 0.001) {
        layers.push(bg);
        if (bg[3] >= 0.999) { opaqueEl = cur; break; }
      }
      if (cur !== document.body && cur !== document.documentElement) {
        const pb = pseudoBackdrop(cur, er);
        if (pb) { layers.push(pb); opaqueEl = cur; break; }
        if (cs.backdropFilter && cs.backdropFilter !== 'none') return { unverifiable: true };
        if (/^(fixed|sticky)$/.test(cs.position)) positionedLayer = true;
      }
      cur = cur.parentElement;
    }
    const atRoot = !opaqueEl || opaqueEl === document.documentElement || opaqueEl === document.body;
    if (atRoot && fixedBackdrop) return { overMedia: true };
    if (atRoot) {
      // The ancestor chain reached the page canvas: verify against what is actually painted underneath
      const st = stackBackdrop(el, er);
      if (st.occluded || st.unverifiable) return { unverifiable: true };
      if (st.overMedia) return { overMedia: true };
      if (st.bg) {
        let bg = st.bg;
        for (let i = layers.length - 1; i >= 0; i--) bg = H.compositeOver(layers[i], bg);
        return { overMedia: false, bg };
      }
      // Fixed/sticky chrome over the root canvas that we could not hit-test is not verifiable statically
      if (positionedLayer && !st.inView) return { unverifiable: true };
    }
    const r = el.getBoundingClientRect();
    const rect = { left: r.left + scrollX, top: r.top + scrollY, right: r.right + scrollX, bottom: r.bottom + scrollY };
    for (const m of [...media, ...bgMedia]) {
      if (m.el === el || m.el.contains(el) || el.contains(m.el)) continue;
      if (!atRoot && !opaqueEl.contains(m.el)) continue;
      if (overlap(rect, m) >= 0.5) return { overMedia: true };
    }
    let bg = [255, 255, 255, 1];
    for (let i = layers.length - 1; i >= 0; i--) bg = H.compositeOver(layers[i], bg);
    return { overMedia: false, bg };
  }
  const contrastFailures = [];
  const mediaTexts = [];
  const textSizes = [];
  let contrastChecked = 0;
  let contrastSkippedMedia = 0;
  let contrastSkippedHidden = 0;
  let contrastSkippedUnverifiable = 0;
  const contrastNearMiss = [];
  // Text whose box lies entirely outside an overflow-clipping ancestor (carousels, marquee clones, masked reveals)
  function fullyClippedByOverflow(el, r) {
    for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
      const acs = getComputedStyle(a);
      if (!/(hidden|clip)/.test(acs.overflow + ' ' + acs.overflowX + ' ' + acs.overflowY)) continue;
      const ar = a.getBoundingClientRect();
      const ix = Math.min(r.right, ar.right) - Math.max(r.left, ar.left);
      const iy = Math.min(r.bottom, ar.bottom) - Math.max(r.top, ar.top);
      if (ix <= 1 || iy <= 1) return true;
    }
    return false;
  }
  let smallText = 0;
  for (const el of document.querySelectorAll('h1, h2, h3, h4, p, a, button, li, label, figcaption, span, small, td, th, dt, dd')) {
    if (contrastChecked >= 120) break;
    const direct = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data.trim()).join(' ').trim();
    const isHeadingOrBtn = /^(H1|H2|H3|H4|BUTTON|A)$/.test(el.tagName);
    const full = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!direct && !(isHeadingOrBtn && full)) continue;
    if (el.tagName === 'SPAN' && direct.length < 2) continue;
    if (!H.perceivable(el)) continue;
    // Mid-fade scroll reveals and decorative ghost layers are not readable text yet
    if (H.effectiveOpacity(el) < 0.5) { contrastSkippedHidden++; continue; }
    const cs = getComputedStyle(el);
    if (cs.webkitBackgroundClip === 'text' || cs.backgroundClip === 'text') continue;
    if (H.parseCssColor(cs.color)[3] < 0.05) { contrastSkippedHidden++; continue; }
    if (/transparent|rgba\([^)]*,\s*0\)/.test(cs.webkitTextFillColor || '')) { contrastSkippedHidden++; continue; }
    {
      const r0 = el.getBoundingClientRect();
      if (r0.width < 2 || r0.height < 2 || r0.right <= 0 || r0.left >= innerWidth || r0.bottom + scrollY <= 0) { contrastSkippedHidden++; continue; }
      if (H.isSrOnlyOrVisuallyHidden(el)) { contrastSkippedHidden++; continue; }
      if (fullyClippedByOverflow(el, r0)) { contrastSkippedHidden++; continue; }
      if (cs.clip && /rect\(0px,? 0px,? 0px,? 0px\)/.test(cs.clip)) { contrastSkippedHidden++; continue; }
      // Text clipped by its own box (dot navs, icon buttons with an overflowing label)
      if (/(hidden|clip)/.test(cs.overflow) && r0.height < (parseFloat(cs.fontSize) || 16) * 0.6) { contrastSkippedHidden++; continue; }
      let gradientText = false;
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const acs = getComputedStyle(a);
        if (acs.webkitBackgroundClip === 'text' || acs.backgroundClip === 'text') { gradientText = true; break; }
      }
      if (gradientText) continue;
    }
    const fontSize = parseFloat(cs.fontSize) || 16;
    const chars = (direct || full).length;
    textSizes.push([fontSize, chars]);
    if (fontSize < 12 && chars >= 3) smallText++;
    const fgRaw = H.parseCssColor(cs.color);
    const fg = [fgRaw[0], fgRaw[1], fgRaw[2], fgRaw[3] * H.effectiveOpacity(el)];
    const { overMedia, bg, unverifiable } = backgroundOf(el);
    if (unverifiable) { contrastSkippedUnverifiable++; continue; }
    if (overMedia) {
      contrastSkippedMedia++;
      if (mediaTexts.length < 6) mediaTexts.push((direct || full).slice(0, 50));
      continue;
    }
    addColor(cs.color, chars * 40);
    const ratio = H.contrastRatio(H.compositeOver(fg, bg), bg);
    const weight = parseInt(cs.fontWeight, 10) || 400;
    const isLarge = fontSize >= 24 || (fontSize >= 18.66 && weight >= 700);
    const required = isLarge ? 3.0 : 4.5;
    contrastChecked++;
    if (ratio < required - 0.05) {
      const item = { tag: el.tagName, text: (direct || full).slice(0, 50), ratio: +ratio.toFixed(2), required, fontSize: +fontSize.toFixed(1) };
      // Body copy within 0.4 of AA (deliberate muted secondary text) is a scored accessibility defect, not a launch blocker
      if (!isLarge && ratio >= required - 0.4) contrastNearMiss.push(item);
      else contrastFailures.push(item);
    }
  }
  textSizes.sort((a, b) => a[0] - b[0]);
  const totalChars = textSizes.reduce((s, [, c]) => s + c, 0);
  let acc = 0;
  let textPxMedian = 0;
  for (const [px, c] of textSizes) {
    acc += c;
    if (acc >= totalChars / 2) { textPxMedian = +px.toFixed(1); break; }
  }

  // ---- Images: only actually failed images are broken; pending and src-less ones are warnings
  const imgs = [...document.querySelectorAll('img')];
  const brokenImages = [];
  const pendingImages = [];
  let emptySrcImages = 0;
  let missingAltCount = 0;
  let lazyAboveFold = 0;
  let missingDimensions = 0;
  const imageFormats = {};
  for (const img of imgs) {
    const cs = getComputedStyle(img);
    if (cs.display === 'none') continue;
    if (!img.hasAttribute('alt')) {
      const rb = img.getBoundingClientRect();
      // A 0x0 image without a source is an unrendered placeholder, not content
      if (rb.width > 0 || rb.height > 0 || img.currentSrc || img.getAttribute('src')) missingAltCount++;
    }
    const src = img.currentSrc || img.getAttribute('src') || '';
    if (!src) { emptySrcImages++; continue; }
    if (!img.complete) pendingImages.push(src.slice(0, 160));
    else if (img.naturalWidth === 0) brokenImages.push(src.slice(0, 300));
    const r = img.getBoundingClientRect();
    if (img.loading === 'lazy' && r.width > 0 && r.top + window.scrollY < vh) lazyAboveFold++;
    if (!img.getAttribute('width') && !img.getAttribute('height') && cs.aspectRatio === 'auto') missingDimensions++;
    const ext = src.startsWith('data:') ? 'data' : ((src.split(/[?#]/)[0].match(/\.(avif|webp|jpe?g|png|gif|svg)$/i) || [, 'other'])[1].toLowerCase().replace('jpeg', 'jpg'));
    imageFormats[ext] = (imageFormats[ext] || 0) + 1;
  }

  // ---- Unfinished content and copy notes
  const bodyText = document.body.innerText || '';
  const pendingPlates = document.querySelectorAll('[data-placeholder], [data-pending-asset]').length;
  const pendingAssetCount = Math.max(pendingPlates, (bodyText.match(/PENDING\s+ASSET/gi) || []).length);
  let placeholderCount = 0;
  const placeholderSamples = [];
  const placeholderPatterns = [
    /\{\{[^{}\n]{1,40}\}\}/g,
    /\[(CEO_NAME|COMPANY_NAME|YOUR_NAME|YOUR_COMPANY|INSERT_[A-Z_]+|PLACEHOLDER)\]/gi,
    /\[object Object\]/g,
    /\b(?:undefined|NaN)\b/g,
  ];
  const phTw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let phNode;
  while ((phNode = phTw.nextNode())) {
    const raw = phNode.nodeValue;
    if (!raw || !raw.trim()) continue;
    const el = phNode.parentElement;
    if (!el) continue;
    if (el.closest('code, pre, kbd, samp, script, style, noscript, template, svg')) continue;
    if (!H.perceivable(el) || H.isSrOnlyOrVisuallyHidden(el)) continue;
    for (const re of placeholderPatterns) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(raw)) !== null) {
        placeholderCount++;
        const sample = m[0].trim().slice(0, 50);
        if (placeholderSamples.length < 3 && !placeholderSamples.includes(sample)) {
          placeholderSamples.push(sample);
        }
      }
    }
  }
  const unfinished = {
    lorem: (bodyText.match(/lorem ipsum/gi) || []).length,
    todo: (bodyText.match(/\bTODO\b|\bFIXME\b/g) || []).length,
    hashLinks: [...document.querySelectorAll('a[href="#"]')].filter((a) => H.perceivable(a)).length,
    placeholders: placeholderCount,
    placeholderSamples,
  };
  const copyRules = [
    { id: 'en-not-just', re: /it['’]s\s+not\s+(just\s+)?[^,.\n]{2,40},\s*it['’]s/i },
    { id: 'en-buzzword', re: /\b(elevate|seamless|seamlessly|supercharge|revolutionize|cutting-edge|next-generation|delve|empower|empowering|unlock)\b/i },
    { id: 'en-generic-cta', re: /\b(get started|learn more)\b/i },
    { id: 'de-not-just', re: /es\s+ist\s+nicht\s+nur\s+[^,.\n]{2,40},\s*sondern/i },
    { id: 'de-buzzword', re: /\b(nahtlos|zukunftsweisend|revolutionieren|ganzheitlich|auf das n[äa]chste level|ma[ßs]geschneiderte l[öo]sungen)\b/i },
    { id: 'de-generic-cta', re: /\b(jetzt starten|mehr erfahren)\b/i },
  ];
  const copyNotes = copyRules.map((r) => ({ rule: r.id, match: (bodyText.match(r.re) || [])[0] })).filter((x) => x.match);

  // ---- Semantics / SEO facts
  const meta = (sel) => document.querySelector(sel)?.getAttribute('content') || null;
  const absolute = (v) => { if (!v) return null; try { return new URL(v, location.href).href; } catch { return v; } };
  let headingSkips = 0;
  let prevLevel = 0;
  for (const h of document.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    const lvl = Number(h.tagName[1]);
    if (prevLevel && lvl > prevLevel + 1) headingSkips++;
    prevLevel = lvl;
  }
  let jsonLdInvalid = 0;
  const jsonLdTypes = [];
  const jsonLd = [...document.querySelectorAll('script[type="application/ld+json"]')];
  for (const s of jsonLd) {
    try {
      const d = JSON.parse(s.textContent);
      const items = Array.isArray(d) ? d : d['@graph'] || [d];
      for (const it of items) if (it && it['@type']) jsonLdTypes.push(String(it['@type']));
    } catch {
      jsonLdInvalid++;
    }
  }
  const semantics = {
    lang: document.documentElement.getAttribute('lang') || '',
    title: (document.title || '').slice(0, 120),
    titleLength: (document.title || '').length,
    description: meta('meta[name="description"]'),
    canonical: document.querySelector('link[rel="canonical"]')?.href || null,
    robotsMeta: meta('meta[name="robots"]'),
    ogTitle: meta('meta[property="og:title"]'),
    ogDescription: meta('meta[property="og:description"]'),
    ogImage: absolute(meta('meta[property="og:image"]')),
    twitterCard: meta('meta[name="twitter:card"]'),
    hreflangCount: document.querySelectorAll('link[rel="alternate"][hreflang]').length,
    h1Count: document.querySelectorAll('h1').length,
    headingSkips,
    landmarks: {
      header: !!document.querySelector('header, [role="banner"]'),
      nav: !!document.querySelector('nav, [role="navigation"]'),
      main: !!document.querySelector('main, [role="main"]'),
      footer: !!document.querySelector('footer, [role="contentinfo"]'),
    },
    jsonLdCount: jsonLd.length,
    jsonLdInvalid,
    jsonLdTypes: [...new Set(jsonLdTypes)].slice(0, 10),
    emptyLinks: [...document.querySelectorAll('a[href]')].filter((a) => H.perceivable(a) && !(a.textContent || '').trim()
      && !a.getAttribute('aria-label') && !a.getAttribute('title') && !a.querySelector('img[alt]:not([alt=""]), [aria-label]')).length,
    pointerOnlyElements,
  };

  // ---- Accessibility facts
  const focusables = [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')]
    .filter((el) => !el.disabled && H.perceivable(el)).slice(0, 10);
  const sig = (el) => { const cs = getComputedStyle(el); return [cs.outlineStyle, cs.outlineWidth, cs.outlineColor, cs.boxShadow, cs.textDecorationLine, cs.backgroundColor, cs.borderColor, cs.color].join('|'); };
  let focusChecked = 0;
  let focusVisible = 0;
  const previouslyFocused = document.activeElement;
  for (const el of focusables) {
    const before = sig(el);
    try { el.focus({ preventScroll: true }); } catch {}
    if (document.activeElement !== el) continue;
    focusChecked++;
    const cs = getComputedStyle(el);
    if ((cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || sig(el) !== before) focusVisible++;
    el.blur();
  }
  try { previouslyFocused?.focus?.({ preventScroll: true }); } catch {}
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  const controls = [...document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]), select, textarea')].filter((el) => H.perceivable(el));
  const unlabeledControls = controls.filter((el) => {
    if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title')) return false;
    if (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) return false;
    return !el.closest('label');
  }).length;
  let smallTargets = 0;
  if (vw < 768) {
    for (const el of document.querySelectorAll('a[href], button, [role="button"], input, select, summary')) {
      if (!H.perceivable(el)) continue;
      if (el.tagName === 'A' && getComputedStyle(el).display === 'inline' && el.closest('p, li, dd, td')) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 24) smallTargets++;
    }
  }
  const accessibility = {
    skipLink: !!document.querySelector('a[href^="#main"], a[href="#content"], a[href^="#skip"], .skip-link, [class*="skip-link"], [class*="skip-to"]'),
    focusChecked,
    focusVisible,
    unlabeledControls,
    smallTargets,
    smallText,
    textPxMedian,
  };

  // ---- Markup / meta facts
  const ids = new Map();
  for (const el of document.querySelectorAll('[id]')) ids.set(el.id, (ids.get(el.id) || 0) + 1);
  const viewport = meta('meta[name="viewport"]') || '';
  const markup = {
    duplicateIds: [...ids.values()].filter((n) => n > 1).length,
    favicon: !!document.querySelector('link[rel~="icon"]'),
    appleTouchIcon: !!document.querySelector('link[rel="apple-touch-icon"]'),
    manifest: !!document.querySelector('link[rel="manifest"]'),
    themeColor: !!meta('meta[name="theme-color"]'),
    viewport,
    userScalableNo: /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?(?![\d.])/i.test(viewport),
  };

  // ---- Animation facts
  const html = document.documentElement;
  const animations = {
    libs: {
      gsap: (window.gsap && window.gsap.version) || null,
      scrollTrigger: !!window.ScrollTrigger,
      lenis: html.classList.contains('lenis') || !!window.lenis || !!window.__lenis,
      three: window.__THREE__ || null,
      barba: !!window.barba,
    },
    reducedMotionRules,
    canvasCount: document.querySelectorAll('canvas').length,
    videoCount: document.querySelectorAll('video').length,
  };

  // ---- Anti-Slop 2026 deterministic signals (measured at desktop >= 1024px)
  const antiSlop2026 = vw >= 1024 ? (() => {
    const isMonoFamily = (ff) =>
      /\b(?:mono|monospace|ui-monospace|consolas|menlo|monaco|courier|fira\s*code|jetbrains\s*mono|ibm\s*plex\s*mono|space\s*mono|roboto\s*mono|source\s*code\s*pro|sfmono)\b/i.test(
        ff || ''
      );
    const isSerifFamily = (ff) => {
      const cleaned = String(ff || '').toLowerCase().replace(/sans-serif/g, '');
      return /\bserif\b|\bui-serif\b|georgia|times|garamond|palatino|baskerville|caslon|didot|bodoni|playfair|merriweather|newsreader|instrument\s*serif|lora|cormorant|crimson|fraunces|source\s*serif|eb\s*garamond|editorial\s*new|canela|reckless|tiempos|dm\s*serif|pt\s*serif|spectral|bitter|vollkorn/i.test(
        cleaned
      );
    };

    const visibleH1s = [...document.querySelectorAll('h1')].filter(
      (el) => H.perceivable(el) && !H.isSrOnlyOrVisuallyHidden(el)
    );
    const primaryH1 = visibleH1s[0] || (h1 && H.perceivable(h1) ? h1 : null);
    const h1Rect = primaryH1 ? primaryH1.getBoundingClientRect() : null;

    // 1. Distinct computed font-sizes above the fold (top < 900 && bottom > 0)
    //    plus full-document 900px vertical band type-scale & micro-step scan
    const heroSizeSet = new Set();
    const bandSizeSets = new Map();
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let tn;
    while ((tn = tw.nextNode())) {
      if (!tn.nodeValue || !tn.nodeValue.trim()) continue;
      const el = tn.parentElement;
      if (!el) continue;
      if (el.closest('svg, script, style, noscript, template')) continue;
      if (!H.perceivable(el) || H.isSrOnlyOrVisuallyHidden(el)) continue;
      const range = document.createRange();
      range.selectNodeContents(tn);
      let r = range.getBoundingClientRect();
      if (!r || (r.width === 0 && r.height === 0)) r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (r.right <= 0 || r.left >= vw) continue;
      const px = parseFloat(getComputedStyle(el).fontSize);
      if (!Number.isFinite(px) || px <= 0) continue;
      const roundedPx = Math.round(px * 2) / 2;
      if (r.top < 900 && r.bottom > 0) {
        heroSizeSet.add(roundedPx);
      }
      const absTop = r.top + window.scrollY;
      const absBottom = r.bottom + window.scrollY;
      if (absBottom > 0) {
        const bandIdx = Math.max(0, Math.floor(absTop / 900));
        if (!bandSizeSets.has(bandIdx)) bandSizeSets.set(bandIdx, new Set());
        bandSizeSets.get(bandIdx).add(roundedPx);
      }
    }
    const heroFontSizes = [...heroSizeSet].sort((a, b) => a - b);
    const heroFontSizeCount = heroFontSizes.length;
    const allTypeBands = [...bandSizeSets.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([bandIndex, sizeSet]) => {
        const sizes = [...sizeSet].sort((a, b) => a - b);
        return {
          bandIndex,
          yStart: bandIndex * 900,
          yEnd: (bandIndex + 1) * 900,
          count: sizes.length,
          sizes,
        };
      });
    let maxViewportFontSizeCount = 0;
    let worstViewportBand = null;
    for (const band of allTypeBands) {
      if (band.count > maxViewportFontSizeCount) {
        maxViewportFontSizeCount = band.count;
        worstViewportBand = band;
      }
    }
    const overloadedBands = allTypeBands
      .filter((b) => b.count > 5)
      .sort((a, b) => b.count - a.count || a.bandIndex - b.bandIndex)
      .slice(0, 5);
    const microStepMap = new Map();
    for (const band of allTypeBands) {
      for (let i = 0; i < band.sizes.length - 1; i++) {
        const prev = band.sizes[i];
        const next = band.sizes[i + 1];
        if (prev < 12 || next < 12) continue;
        const diff = +(next - prev).toFixed(2);
        const rawRatio = next / prev;
        if (rawRatio < 1.12 && diff >= 1 && diff <= 2.5) {
          const key = `${prev}->${next}`;
          if (!microStepMap.has(key)) {
            microStepMap.set(key, {
              prev,
              next,
              diff,
              ratio: +rawRatio.toFixed(3),
              bandIndex: band.bandIndex,
            });
          }
        }
      }
    }
    const microStepAll = [...microStepMap.values()];
    const microTypeSteps = {
      count: microStepAll.length,
      pairs: microStepAll.slice(0, 5),
    };

    // 2. Rendered line count of primary visible <h1> via Range.getClientRects()
    let h1LinesDesktop = 0;
    if (primaryH1 && h1Rect && h1Rect.width > 0 && h1Rect.height > 0) {
      const h1Tw = document.createTreeWalker(primaryH1, NodeFilter.SHOW_TEXT);
      const bucketTops = new Map();
      let h1Node;
      while ((h1Node = h1Tw.nextNode())) {
        if (!h1Node.nodeValue || !h1Node.nodeValue.trim()) continue;
        const p = h1Node.parentElement;
        if (!p || !H.perceivable(p) || H.isSrOnlyOrVisuallyHidden(p)) continue;
        const range = document.createRange();
        range.selectNodeContents(h1Node);
        for (const cr of range.getClientRects()) {
          if (cr.width <= 0.5 || cr.height <= 0.5) continue;
          const bucket = Math.round(cr.top / 4);
          if (!bucketTops.has(bucket)) bucketTops.set(bucket, cr.top);
        }
      }
      const sortedTops = [...bucketTops.values()].sort((a, b) => a - b);
      const mergedLines = [];
      for (const top of sortedTops) {
        if (mergedLines.length === 0 || top - mergedLines[mergedLines.length - 1] > 4) {
          mergedLines.push(top);
        }
      }
      h1LinesDesktop = mergedLines.length;
    }

    // 3. Large inline <svg> fake UI screenshot mockups (>=240x160, >=4 <rect> & >=3 <text>)
    const fakeSvgBoxes = [];
    for (const svg of document.querySelectorAll('svg')) {
      if (svg.parentElement && svg.parentElement.closest('svg')) continue;
      if (!H.perceivable(svg) || H.isSrOnlyOrVisuallyHidden(svg)) continue;
      const r = svg.getBoundingClientRect();
      if (r.width < 240 || r.height < 160) continue;
      if (r.top >= 1800 || r.bottom <= 0 || r.right <= 0 || r.left >= vw) continue;
      const rectCount = svg.querySelectorAll('rect').length;
      const textCount = svg.querySelectorAll('text').length;
      if (rectCount >= 4 && textCount >= 3) {
        fakeSvgBoxes.push({
          x: Math.round(r.left),
          y: Math.round(r.top),
          width: Math.round(r.width),
          height: Math.round(r.height),
          rectCount,
          textCount,
        });
      }
    }

    // 4. Hero eyebrow/kicker directly above <h1> within 64px vertically
    let heroEyebrowDetected = false;
    if (primaryH1 && h1Rect && h1Rect.top < 900 && h1Rect.bottom > 0) {
      const h1FontPx = parseFloat(getComputedStyle(primaryH1).fontSize) || 48;
      const blockTags = new Set(['DIV', 'P', 'SECTION', 'ARTICLE', 'UL', 'OL', 'H1', 'H2', 'H3', 'HEADER', 'MAIN']);
      for (const el of document.querySelectorAll('span, p, div, a, small, label, li, h2, h3, h4, h5, h6, strong, em')) {
        if (el === primaryH1 || el.contains(primaryH1) || primaryH1.contains(el)) continue;
        if (el.closest('header, nav, [role="banner"], [role="navigation"], footer, svg')) continue;
        if (!H.perceivable(el) || H.isSrOnlyOrVisuallyHidden(el)) continue;
        if ([...el.children].some((c) => blockTags.has(c.tagName))) continue;
        const txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt.length < 2 || txt.length > 60) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0 || r.height > 48 || r.bottom > h1Rect.top + 4) continue;
        let gap = h1Rect.top - r.bottom;
        const parent = el.parentElement;
        if (
          parent &&
          parent !== document.body &&
          !parent.contains(primaryH1) &&
          !parent.closest('header, nav, [role="banner"], [role="navigation"]')
        ) {
          const pr = parent.getBoundingClientRect();
          if (pr.height <= 56 && pr.bottom <= h1Rect.top + 4) {
            gap = Math.min(gap, h1Rect.top - pr.bottom);
          }
        }
        if (gap < -4 || gap > 64) continue;
        if (r.right <= h1Rect.left - 80 || r.left >= h1Rect.right + 80) continue;
        const cs = getComputedStyle(el);
        const fs = parseFloat(cs.fontSize) || 16;
        const isSmall = fs <= 15 && fs < h1FontPx * 0.55;
        const hasLetters = /[A-Za-z]/.test(txt);
        const isUppercase = cs.textTransform === 'uppercase' || (hasLetters && txt === txt.toUpperCase());
        const isMono = isMonoFamily(cs.fontFamily);
        if (isSmall && (isUppercase || isMono)) {
          heroEyebrowDetected = true;
          break;
        }
      }
    }

    // 5. Mixed regular + italic serif inside <h1>
    let h1MixedItalicSerif = false;
    if (primaryH1 && isSerifFamily(getComputedStyle(primaryH1).fontFamily)) {
      let hasNormal = false;
      let hasItalicChild = false;
      const h1StyleTw = document.createTreeWalker(primaryH1, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = h1StyleTw.nextNode())) {
        if (!n.nodeValue || !n.nodeValue.trim()) continue;
        const p = n.parentElement;
        if (!p || !H.perceivable(p) || H.isSrOnlyOrVisuallyHidden(p)) continue;
        const st = getComputedStyle(p).fontStyle;
        if ((st === 'italic' || st === 'oblique') && p !== primaryH1) {
          hasItalicChild = true;
        } else if (st === 'normal') {
          hasNormal = true;
        }
      }
      h1MixedItalicSerif = hasNormal && hasItalicChild;
    }

    // 6. Small monospace trust/spec line immediately below primary hero CTA within 80px vertically
    let heroMonoTrustUnderCta = false;
    if (primaryH1 && h1Rect && h1Rect.top < 900 && h1Rect.bottom > 0) {
      const heroSection = primaryH1.closest('section');
      const ctaRects = [];
      for (const el of document.querySelectorAll('a[href], button')) {
        if (el.closest('header, nav, [role="banner"], [role="navigation"], footer')) continue;
        if (heroSection && !heroSection.contains(el)) continue;
        if (!H.perceivable(el) || H.isSrOnlyOrVisuallyHidden(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.top < h1Rect.bottom - 16 || r.top >= 900 || r.bottom > 920) continue;
        if (r.height < 28 || r.width < 60) continue;
        if (r.left >= h1Rect.right + 120 || r.right <= h1Rect.left - 80) continue;
        ctaRects.push(r);
      }
      if (ctaRects.length > 0) {
        const minTop = Math.min(...ctaRects.map((c) => c.top));
        const primaryCtas = ctaRects.filter((c) => c.top <= minTop + 60);
        const ctaBottom = Math.max(...primaryCtas.map((c) => c.bottom));
        const ctaLeft = Math.min(...primaryCtas.map((c) => c.left));
        const ctaRight = Math.max(...primaryCtas.map((c) => c.right));
        for (const el of document.querySelectorAll('p, span, div, small, li, dt, dd')) {
          if (el.closest('header, nav, [role="banner"], [role="navigation"], footer, a, button, svg')) continue;
          if (heroSection && !heroSection.contains(el)) continue;
          if (!H.perceivable(el) || H.isSrOnlyOrVisuallyHidden(el)) continue;
          const txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
          if (txt.length < 3 || txt.length > 200) continue;
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0 || r.height > 80) continue;
          if (r.top < ctaBottom - 4 || r.top - ctaBottom > 80 || r.bottom > 960) continue;
          if (r.left >= Math.max(ctaRight, h1Rect.right) + 80 || r.right <= Math.min(ctaLeft, h1Rect.left) - 80) continue;
          const cs = getComputedStyle(el);
          const fs = parseFloat(cs.fontSize) || 16;
          if (fs <= 14.5 && isMonoFamily(cs.fontFamily)) {
            heroMonoTrustUnderCta = true;
            break;
          }
        }
      }
    }

    // 7. Two side-by-side visible hero columns roughly 40-60% each in the top 900px
    let heroSplit5050 = false;
    if (primaryH1 && h1Rect && h1Rect.top < 900 && h1Rect.bottom > 0) {
      let cur = primaryH1.parentElement;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        const kids = [...cur.children]
          .filter((c) => H.perceivable(c) && !H.isSrOnlyOrVisuallyHidden(c))
          .map((c) => ({ el: c, r: c.getBoundingClientRect() }))
          .filter(({ r }) => r.width >= 200 && r.height >= 120 && r.top < 900 && r.bottom > 0);
        if (kids.length === 2 && (kids[0].el.contains(primaryH1) || kids[1].el.contains(primaryH1))) {
          const [left, right] = kids.sort((a, b) => a.r.left - b.r.left);
          const sideBySide =
            left.r.right <= right.r.left + 20 &&
            Math.min(left.r.bottom, right.r.bottom) - Math.max(left.r.top, right.r.top) >= 80;
          const combinedWidth = left.r.width + right.r.width;
          const shareLeft = combinedWidth > 0 ? left.r.width / combinedWidth : 0;
          if (sideBySide && combinedWidth >= vw * 0.55 && shareLeft >= 0.38 && shareLeft <= 0.62) {
            heroSplit5050 = true;
            break;
          }
        }
        cur = cur.parentElement;
      }
    }

    // 8. Repeated AI split-header / filler-copy detector (left <h2> + top-right <p> above section body)
    const splitHeaderSamples = [];
    let splitHeaderCount = 0;
    const matchedSplitContainers = new Set();
    for (const h2El of document.querySelectorAll('h2')) {
      if (!H.perceivable(h2El) || H.isSrOnlyOrVisuallyHidden(h2El)) continue;
      if (h2El.closest('header, nav, footer, aside, li, td, th, section article')) continue;
      const container = h2El.closest('section, [role="region"]') || h2El.closest('main > article, main > div');
      if (!container || matchedSplitContainers.has(container)) continue;
      const containerRect = container.getBoundingClientRect();
      const h2Rect = h2El.getBoundingClientRect();
      if (h2Rect.width <= 0 || h2Rect.height <= 0) continue;
      if (h2Rect.top - containerRect.top > 280) continue;

      let matchedP = null;
      let matchedPRect = null;
      for (const pEl of container.querySelectorAll('p')) {
        if (pEl === h2El || pEl.contains(h2El) || h2El.contains(pEl)) continue;
        if (pEl.closest('li, td, th, footer, nav, header')) continue;
        if (pEl.closest('article') !== h2El.closest('article')) continue;
        if (!H.perceivable(pEl) || H.isSrOnlyOrVisuallyHidden(pEl)) continue;
        const pCol = pEl.parentElement;
        if (pCol && !pCol.contains(h2El) && pCol.querySelector('h1, h2, h3, h4, h5, h6')) continue;
        const pText = (pEl.innerText || pEl.textContent || '').replace(/\s+/g, ' ').trim();
        if (pText.length < 40 || pText.length > 320) continue;
        const pRect = pEl.getBoundingClientRect();
        if (pRect.width < 160 || pRect.height <= 0) continue;
        if (Math.abs(pRect.top - h2Rect.top) <= 80 && pRect.left >= h2Rect.right - 20) {
          matchedP = pEl;
          matchedPRect = pRect;
          break;
        }
      }
      if (!matchedP || !matchedPRect) continue;

      const headerBottom = Math.max(h2Rect.bottom, matchedPRect.bottom);
      if (containerRect.bottom <= headerBottom + 80) continue;
      let hasBodyBelow = false;
      for (const child of container.querySelectorAll('*')) {
        if (child === h2El || child === matchedP || child.contains(h2El) || child.contains(matchedP)) continue;
        if (h2El.contains(child) || matchedP.contains(child)) continue;
        if (!H.perceivable(child) || H.isSrOnlyOrVisuallyHidden(child)) continue;
        const cr = child.getBoundingClientRect();
        if (cr.top >= headerBottom - 8 && cr.height >= 32 && cr.width >= 80) {
          hasBodyBelow = true;
          break;
        }
      }
      if (!hasBodyBelow) continue;

      matchedSplitContainers.add(container);
      splitHeaderCount++;
      const h2Text = (h2El.innerText || h2El.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (splitHeaderSamples.length < 4 && h2Text) splitHeaderSamples.push(h2Text);
    }
    const repeatedSplitHeaders = {
      count: splitHeaderCount,
      samples: splitHeaderSamples,
    };

    // 9. Accent & CTA color discipline (ignore neutrals, cluster RGB distance <= 28)
    const isChromatic = (rgba) => {
      if (!rgba || rgba[3] < 0.5) return false;
      const mx = Math.max(rgba[0], rgba[1], rgba[2]);
      const mn = Math.min(rgba[0], rgba[1], rgba[2]);
      return mx - mn > 28;
    };
    const rgbToHex = (rgba) =>
      '#' + rgba.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();
    const addChromaticCluster = (clusters, rgba) => {
      if (!isChromatic(rgba)) return false;
      for (const cl of clusters) {
        if (Math.hypot(rgba[0] - cl.rgb[0], rgba[1] - cl.rgb[1], rgba[2] - cl.rgb[2]) <= 28) return true;
      }
      clusters.push({ rgb: [rgba[0], rgba[1], rgba[2]], hex: rgbToHex(rgba) });
      return true;
    };

    const ctaClusters = [];
    const bandAccentMap = new Map();
    const getBandAccent = (bandIdx) => {
      if (!bandAccentMap.has(bandIdx)) {
        bandAccentMap.set(bandIdx, { textColorClusters: [], roles: new Set() });
      }
      return bandAccentMap.get(bandIdx);
    };

    for (const el of document.querySelectorAll('body *')) {
      if (el.closest('svg, script, style, noscript, template')) continue;
      if (!H.perceivable(el) || H.isSrOnlyOrVisuallyHidden(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0 || r.right <= 0 || r.left >= vw) continue;
      const absTop = r.top + window.scrollY;
      const absBottom = r.bottom + window.scrollY;
      if (absBottom <= 0) continue;
      const bandIdx = Math.max(0, Math.floor(absTop / 900));
      const bandAccent = getBandAccent(bandIdx);
      const cs = getComputedStyle(el);
      const bgRgba = H.parseCssColor(cs.backgroundColor);
      const fgRgba = H.parseCssColor(cs.color);
      const cls = typeof el.className === 'string' ? el.className : '';
      const trimmedText = (el.textContent || '').replace(/\s+/g, ' ').trim();

      // border_divider role: chromatic borders, chromatic inset/accent boxShadow, small accent bars/dots, or chromatic ::before/::after
      let hasBorderDivider = false;
      const borderSides = [
        ['borderTopWidth', 'borderTopColor'],
        ['borderRightWidth', 'borderRightColor'],
        ['borderBottomWidth', 'borderBottomColor'],
        ['borderLeftWidth', 'borderLeftColor'],
      ];
      for (const [wProp, cProp] of borderSides) {
        if (parseFloat(cs[wProp]) > 0 && isChromatic(H.parseCssColor(cs[cProp]))) {
          hasBorderDivider = true;
          break;
        }
      }
      if (!hasBorderDivider && cs.boxShadow && cs.boxShadow !== 'none') {
        const shadowColors = cs.boxShadow.match(/(?:rgba?|hsla?|color|oklch|oklab)\([^)]+\)|#[0-9a-f]{3,8}\b/gi) || [];
        for (const sc of shadowColors) {
          if (isChromatic(H.parseCssColor(sc))) {
            hasBorderDivider = true;
            break;
          }
        }
      }
      if (!hasBorderDivider && !trimmedText && isChromatic(bgRgba)) {
        const isSmallAccent =
          (r.height <= 12 && r.width >= 6) ||
          (r.width <= 12 && r.height >= 6) ||
          (r.width <= 24 && r.height <= 24);
        if (isSmallAccent) hasBorderDivider = true;
      }
      if (!hasBorderDivider && !bandAccent.roles.has('border_divider')) {
        for (const pseudo of ['::before', '::after']) {
          const pcs = getComputedStyle(el, pseudo);
          if (!pcs || !pcs.content || pcs.content === 'none' || pcs.content === 'normal') continue;
          if (
            isChromatic(H.parseCssColor(pcs.backgroundColor)) ||
            (parseFloat(pcs.borderTopWidth) > 0 && isChromatic(H.parseCssColor(pcs.borderTopColor))) ||
            (parseFloat(pcs.borderLeftWidth) > 0 && isChromatic(H.parseCssColor(pcs.borderLeftColor))) ||
            (parseFloat(pcs.borderBottomWidth) > 0 && isChromatic(H.parseCssColor(pcs.borderBottomColor)))
          ) {
            hasBorderDivider = true;
            break;
          }
        }
      }
      if (hasBorderDivider) bandAccent.roles.add('border_divider');

      // CTA primary filled button colors + button_cta accent role
      const isInteractiveBtn = el.matches('a[href], button, [role="button"]');
      if (isInteractiveBtn) {
        if (isChromatic(bgRgba)) {
          bandAccent.roles.add('button_cta');
          if (el.matches('a[href], button') && r.width >= 72 && r.height >= 32 && bgRgba[3] >= 0.85) {
            addChromaticCluster(ctaClusters, bgRgba);
          }
        } else if (
          isChromatic(fgRgba) &&
          r.height <= 64 &&
          (el.matches('button, [role="button"]') ||
            /(btn|cta|pill|tab|action)/i.test(cls) ||
            parseFloat(cs.borderTopWidth) > 0)
        ) {
          bandAccent.roles.add('button_cta');
        }
      }

      // badge_pill role (non-button badges/pills with chromatic text or fill)
      const isBadgePill =
        !isInteractiveBtn &&
        trimmedText.length > 0 &&
        trimmedText.length <= 50 &&
        (/(?:^|[-_\s])(badge|pill|tag|chip|status)(?:$|[-_\s])/i.test(cls) ||
          (parseFloat(cs.borderTopLeftRadius) >= 8 &&
            r.height <= 42 &&
            r.width <= 320 &&
            (bgRgba[3] >= 0.08 || parseFloat(cs.borderTopWidth) > 0)));
      if (isBadgePill && (isChromatic(fgRgba) || isChromatic(bgRgba))) {
        bandAccent.roles.add('badge_pill');
      }

      // Chromatic direct text classification
      const hasDirectText = [...el.childNodes].some(
        (n) => n.nodeType === 3 && n.nodeValue && n.nodeValue.trim().length > 0
      );
      if (hasDirectText && isChromatic(fgRgba)) {
        addChromaticCluster(bandAccent.textColorClusters, fgRgba);
        const fontSize = parseFloat(cs.fontSize) || 16;
        const fontWeight = parseInt(cs.fontWeight, 10) || 400;
        const isMetricLike =
          trimmedText.length <= 32 &&
          /\d/.test(trimmedText) &&
          (/^[+\-~$€£]?\d[\d.,]*\s*(?:%|x|ms|s|hz|kw|mw|gw|mwh|gwh|k|m|b|yr|yrs|d|h|sites?|nodes?|days?)?$/i.test(
            trimmedText
          ) ||
            /(metric|stat|kpi|num|cap|val|count|figure|score|step-ms)/i.test(cls));
        const isHeadingLike =
          el.matches('h1, h2, h3, h4, h5, h6') ||
          Boolean(el.closest('h1, h2, h3, h4, h5, h6')) ||
          (fontSize >= 18 && fontWeight >= 600 && /(title|heading|headline)/i.test(cls)) ||
          (fontSize >= 24 && fontWeight >= 600 && trimmedText.length <= 120 && !isMetricLike);
        const isEyebrowLike =
          trimmedText.length <= 80 &&
          (/(kicker|eyebrow|overline|supertitle|category)/i.test(cls) ||
            (cs.textTransform === 'uppercase' && fontSize <= 15) ||
            Boolean(el.nextElementSibling && el.nextElementSibling.matches('h1, h2, h3')));

        if (isBadgePill) {
          bandAccent.roles.add('badge_pill');
        } else if (isMetricLike) {
          bandAccent.roles.add('metric_number');
        } else if (isHeadingLike) {
          bandAccent.roles.add('heading');
        } else if (isEyebrowLike) {
          bandAccent.roles.add('eyebrow_label');
        } else if (isInteractiveBtn || (el.closest('a[href], button, [role="button"]') && r.height <= 48)) {
          bandAccent.roles.add('button_cta');
        } else if (trimmedText.length >= 16) {
          bandAccent.roles.add('body_copy');
        }
      }
    }

    const ctaPrimaryColors = {
      count: ctaClusters.length,
      colors: ctaClusters.map((c) => c.hex),
    };
    const accentOverloadBands = [...bandAccentMap.entries()]
      .map(([bandIndex, data]) => ({
        bandIndex,
        yStart: bandIndex * 900,
        yEnd: (bandIndex + 1) * 900,
        chromaticTextColorCount: data.textColorClusters.length,
        chromaticTextColors: data.textColorClusters.map((c) => c.hex),
        accentRoleCount: data.roles.size,
        accentRoles: [...data.roles].sort(),
      }))
      .filter((b) => b.chromaticTextColorCount >= 4 || b.accentRoleCount >= 5)
      .sort(
        (a, b) =>
          Math.max(b.accentRoleCount, b.chromaticTextColorCount) -
            Math.max(a.accentRoleCount, a.chromaticTextColorCount) || a.bandIndex - b.bandIndex
      )
      .slice(0, 5);

    // 10. Decorative emojis inside primary UI chrome (headings, nav, header links, buttons, CTAs)
    const uiGlyphAllowlist = new Set([
      '©', '®', '™', '→', '↗', '←', '↓', '↑', '↔', '✓', '✔', '✕', '✖', '✗',
      '•', '★', '☆', '·', '▪', '▫', '▸', '▹', '►', '▻', '◀', '◁', '▶',
      '●', '○', '◦', '◇', '◈', '◆', '■', '□', '◼', '◻', '◾', '◽', '▲', '△', '▼', '▽',
    ]);
    const emojiRe = /\p{Extended_Pictographic}/gu;
    let decorativeEmojiCount = 0;
    let decorativeEmojiHighPriority = 0;
    const decorativeEmojiSamples = [];
    const seenEmojiTextNodes = new Set();
    for (const el of document.querySelectorAll('h1, h2, h3, nav a, header a, button, a[class*="btn"], a[class*="cta"]')) {
      if (!H.perceivable(el) || H.isSrOnlyOrVisuallyHidden(el)) continue;
      const tag = el.tagName.toLowerCase();
      const isHighPriority = Boolean(el.matches('h1, nav a, header a, button') || el.closest('h1, nav, button'));
      const eTw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let eNode;
      while ((eNode = eTw.nextNode())) {
        if (seenEmojiTextNodes.has(eNode)) continue;
        const p = eNode.parentElement;
        if (!p || p.closest('svg, script, style, noscript, template')) continue;
        if (getComputedStyle(p).display === 'none' || H.isSrOnlyOrVisuallyHidden(p)) continue;
        seenEmojiTextNodes.add(eNode);
        const matches = (eNode.nodeValue || '').match(emojiRe) || [];
        for (const ch of matches) {
          if (uiGlyphAllowlist.has(ch)) continue;
          decorativeEmojiCount++;
          if (isHighPriority) decorativeEmojiHighPriority++;
          const sample = `${ch} (${tag})`;
          if (decorativeEmojiSamples.length < 6 && !decorativeEmojiSamples.includes(sample)) {
            decorativeEmojiSamples.push(sample);
          }
        }
      }
    }
    const decorativeEmojisInUi = {
      count: decorativeEmojiCount,
      highPriorityCount: decorativeEmojiHighPriority,
      samples: decorativeEmojiSamples,
    };

    // 11. Unattributed round vanity stats in top 1400px (telemetry only for critic)
    const vanityStatRe = /(?<![\w.])(?:99\.99%|99\.9%|100%|100x|10x|10M\+|1M\+|500K\+|50,000\+|10,000\+)(?!\w)/gi;
    const sourceCueRe = /\*|\bsource\s*:|\bbased on\b|\bstudy\b|\bbenchmark\b/i;
    const unattributedMatches = [];
    let unattributedCount = 0;
    const statTw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let statNode;
    while ((statNode = statTw.nextNode())) {
      const raw = statNode.nodeValue;
      if (!raw || !raw.trim()) continue;
      const el = statNode.parentElement;
      if (!el || el.closest('svg, script, style, noscript, template, code, pre')) continue;
      if (!H.perceivable(el) || H.isSrOnlyOrVisuallyHidden(el)) continue;
      const range = document.createRange();
      range.selectNodeContents(statNode);
      let r = range.getBoundingClientRect();
      if (!r || (r.width === 0 && r.height === 0)) r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const absTop = r.top + window.scrollY;
      const absBottom = r.bottom + window.scrollY;
      if (absTop >= 1400 || absBottom <= 0) continue;
      vanityStatRe.lastIndex = 0;
      const found = raw.match(vanityStatRe);
      if (!found || !found.length) continue;
      const block =
        el.closest('figure, li, article, p, dd, [class*="stat"], [class*="metric"], [class*="kpi"], [class*="card"]') ||
        el.parentElement ||
        el;
      let contextText = block.innerText || block.textContent || '';
      if (block.parentElement) {
        const parentText = block.parentElement.innerText || block.parentElement.textContent || '';
        if (parentText.length <= 450) contextText = `${contextText} ${parentText}`;
      }
      if (sourceCueRe.test(contextText)) continue;
      for (const stat of found) {
        unattributedCount++;
        if (unattributedMatches.length < 8) unattributedMatches.push(stat);
      }
    }
    const unattributedHeroStats = {
      count: unattributedCount,
      matches: unattributedMatches,
    };

    return {
      heroFontSizes,
      heroFontSizeCount,
      maxViewportFontSizeCount,
      worstViewportBand,
      overloadedBands,
      microTypeSteps,
      h1LinesDesktop,
      fakeSvgMockups: {
        count: fakeSvgBoxes.length,
        boxes: fakeSvgBoxes.slice(0, 10),
      },
      heroEyebrowDetected,
      h1MixedItalicSerif,
      heroMonoTrustUnderCta,
      heroSplit5050,
      repeatedSplitHeaders,
      ctaPrimaryColors,
      accentOverloadBands,
      decorativeEmojisInUi,
      unattributedHeroStats,
    };
  })() : null;

  // ---- Fingerprint (for the critic's sameness check)
  const radius = [...radiusHist.entries()].sort((a, b) => b[1] - a[1])[0];
  const fingerprint = {
    fonts: {
      h1: firstFamily(h1),
      body: firstFamily(document.body),
      loaded: loadedFonts,
      used: [...usedFontSet],
    },
    workhorseOnly,
    palette: [...palette.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([hex]) => hex),
    h1Px: h1 ? Math.round(parseFloat(getComputedStyle(h1).fontSize)) : 0,
    h1Align: h1 && H.isVisiblyRendered(h1) ? (() => {
      const r = h1.getBoundingClientRect();
      return Math.abs((r.left + r.right) / 2 - vw / 2) < vw * 0.06 && getComputedStyle(h1).textAlign === 'center' ? 'center' : 'start';
    })() : null,
    cornerRadius: radius ? radius[0] : '0px',
    heavyShadowCount,
    gradientTextCount,
    backdropBlurCount,
    pillBadgeCount,
    antiSlop2026,
  };

  // ---- Capture integrity (bot-protection interstitials & large blocking consent/cookie modals)
  const captureIntegrity = mode === 'normal' ? (() => {
    const title = (document.title || '').trim();
    const bodyHeadText = (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 1500);
    const combinedHead = `${title} ${bodyHeadText}`.toLowerCase();

    const botSignals = [];
    const challengeDom = [
      ['#challenge-running, #cf-challenge-running, #challenge-form, form[action*="__cf_chl"]', 'cloudflare_challenge_dom'],
      ['iframe[src*="challenges.cloudflare.com"]', 'cloudflare_turnstile_iframe'],
      ['#px-captcha, [id^="px-captcha"]', 'perimeterx_captcha'],
      ['#datadome-captcha, iframe[src*="captcha-delivery.com"]', 'datadome_captcha'],
    ];
    for (const [sel, tag] of challengeDom) {
      if (document.querySelector(sel)) botSignals.push(tag);
    }
    if (visibleText < 1200) {
      const botTextChecks = [
        [/\b(access denied|you don't have permission to access|request blocked|blocked by security)\b/i, 'access_denied_text'],
        [/\b(just a moment|checking your browser|attention required|verify you are human|are you a robot|pardon our interruption|enable javascript and cookies to continue)\b/i, 'bot_challenge_text'],
        [/\b(reference #\d+\.\w+|errors\.edgesuite\.net|akamai|incapsula|imperva)\b/i, 'waf_reference_text'],
      ];
      for (const [re, tag] of botTextChecks) {
        if (re.test(combinedHead)) botSignals.push(tag);
      }
    }

    const vpArea = Math.max(1, vw * vh);
    const consentKeywordRe = /\b(cookie|cookies|consent|gdpr|dsgvo|datenschutz|privacy preferences|privacy settings|accept all|reject all|manage cookies|manage preferences|onetrust|didomi|cookiebot|usercentrics|trustarc|quantcast|sp_message|cmp)\b/i;
    const consentVendorIdRe = /(onetrust|didomi|cookiebot|cybot|usercentrics|trustarc|truste|sp_message|osano|ketch|iubenda|cmp-|cookie-banner|cookie-modal|cookie-consent|consent-banner|consent-modal|gdpr)/i;

    let maxConsentCoverage = 0;
    let modalDialogCoverage = 0;
    let overlayLabel = null;
    let consentOverlay = false;

    for (const el of document.querySelectorAll('body *')) {
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|IMG|VIDEO|CANVAS)$/.test(el.tagName)) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none') continue;
      const z = parseInt(cs.zIndex, 10);
      if (Number.isFinite(z) && z < 0) continue;
      const pos = cs.position;
      const isDialog =
        el.getAttribute('role') === 'dialog' ||
        el.getAttribute('role') === 'alertdialog' ||
        el.getAttribute('aria-modal') === 'true' ||
        el.tagName === 'DIALOG';
      if (pos !== 'fixed' && !isDialog) continue;
      if (H.effectiveOpacity(el) < 0.15) continue;

      const r = el.getBoundingClientRect();
      const ix = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
      const iy = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
      const cov = (ix * iy) / vpArea;
      if (cov < 0.12) continue;

      const bgA = H.parseCssColor(cs.backgroundColor)?.[3] ?? 0;
      const hasSurface = bgA >= 0.2 || (cs.backdropFilter && cs.backdropFilter !== 'none') || isDialog;
      if (!hasSurface) continue;
      if (r.top <= 4 && r.height <= 140 && !isDialog && el.closest('header, nav, [role="banner"], [role="navigation"]')) continue;

      const idCls = `${el.id || ''} ${typeof el.className === 'string' ? el.className : ''} ${el.getAttribute('aria-label') || ''}`;
      const txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 600);
      const isConsent = consentVendorIdRe.test(idCls) || (consentKeywordRe.test(txt) && txt.length >= 20 && txt.length <= 2500);

      if (isConsent && cov > maxConsentCoverage) {
        maxConsentCoverage = cov;
        overlayLabel = el.id
          ? `#${el.id}`
          : (typeof el.className === 'string' && el.className.trim()
              ? `.${el.className.trim().split(/\s+/)[0]}`
              : el.tagName.toLowerCase());
        if (cov >= 0.22) consentOverlay = true;
      } else if (isDialog && cov >= 0.35 && cov > modalDialogCoverage) {
        modalDialogCoverage = cov;
        if (!overlayLabel) overlayLabel = el.getAttribute('aria-label') || (el.id ? `#${el.id}` : 'dialog');
      }
    }

    // Shadow-DOM CMP roots (e.g. Usercentrics)
    const ucRoot = document.querySelector('#usercentrics-root, #usercentrics-cmp-ui');
    if (ucRoot && ucRoot.shadowRoot) {
      for (const el of ucRoot.shadowRoot.querySelectorAll('div, section, aside, dialog')) {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none' || parseFloat(cs.opacity) < 0.15) continue;
        const r = el.getBoundingClientRect();
        const ix = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
        const iy = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
        const cov = (ix * iy) / vpArea;
        if (cov >= 0.22 && cov > maxConsentCoverage) {
          maxConsentCoverage = cov;
          consentOverlay = true;
          overlayLabel = '#usercentrics-root';
        }
      }
    }

    const effectiveCoverage = Math.max(maxConsentCoverage, modalDialogCoverage);
    const obscuredModal = consentOverlay || modalDialogCoverage >= 0.45;

    return {
      botChallenge: botSignals.length > 0,
      botSignals: [...new Set(botSignals)],
      consentOverlay,
      obscuredModal,
      overlayCoverage: +effectiveCoverage.toFixed(3),
      overlayLabel,
    };
  })() : null;

  let collisions = null;
  if (mode === 'normal') {
    try { collisions = await collisionSweep(H, vw, vh); } catch (e) { collisions = { error: String(e && e.message || e).slice(0, 120), framesChecked: 0, count: 0, items: [] }; }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    await wait(400);
  }

  const links = [...document.querySelectorAll('a[href]')]
    .map((a) => ({ href: a.href, text: (a.innerText || a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60), footer: !!a.closest('footer, [role="contentinfo"]') }))
    .filter((l) => /^https?:/i.test(l.href))
    .slice(0, 400);

  const bodyPx = parseFloat(getComputedStyle(document.body).fontSize) || 16;
  const hasMedia = media.length > 0;
  return {
    mode: 'normal',
    viewportWidth: vw,
    captureIntegrity,
    collisions,
    choreography: collisions ? collisions.choreography || null : null,
    docLang: semantics.lang,
    overflowX,
    overflowClipped: overflowDetail.clipped,
    overflowOffenders: overflowDetail.offenders,
    h1Exists: Boolean(h1),
    h1Hidden,
    usesRevealGate,
    hiddenRevealCount: hiddenReveals.length,
    visibleTextChars: visibleText,
    blank: visibleText < 20 && !hasMedia,
    h1ToBodyRatio: h1 ? +(parseFloat(getComputedStyle(h1).fontSize) / bodyPx).toFixed(2) : 0,
    hasSkipLink: accessibility.skipLink,
    loadedFonts,
    erroredFonts,
    unloadedWebFonts,
    h1Orphans,
    h2Orphans,
    missingSpaces,
    contrastChecked,
    contrastSkippedMedia,
    contrastSkippedHidden,
    contrastSkippedUnverifiable,
    contrastNearMiss,
    mediaTexts,
    contrastFailures,
    imageCount: imgs.length,
    brokenImages,
    pendingImages,
    emptySrcImages,
    missingAltCount,
    lazyAboveFold,
    missingDimensions,
    imageFormats,
    pendingAssetCount,
    unfinished,
    copyNotes,
    heavyShadowCount,
    gradientTextCount,
    semantics,
    accessibility,
    markup,
    animations,
    fingerprint,
    links,
    perfAtLoad,
  };
}

// Installed before any page script: LCP, layout-shift session windows, long tasks
const PERF_OBSERVER_SOURCE = `(() => {
  const shifts = [];
  const P = window.__brandonPerf = { lcp: 0, lcpTag: null, longTasks: 0, tbt: 0, cls() {
    let best = 0, cur = 0, start = 0, last = 0;
    for (const s of shifts) {
      if (s.t - last > 1000 || s.t - start > 5000) { cur = 0; start = s.t; }
      cur += s.v; last = s.t; if (cur > best) best = cur;
    }
    return best;
  } };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { P.lcp = Math.round(e.startTime); P.lcpTag = e.element ? e.element.tagName : null; } }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch (e) {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { if (!e.hadRecentInput) shifts.push({ t: e.startTime, v: e.value }); } }).observe({ type: 'layout-shift', buffered: true }); } catch (e) {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { P.longTasks++; P.tbt += Math.max(0, e.duration - 50); } }).observe({ type: 'longtask', buffered: true }); } catch (e) {}
})();`;

const FRAME_RECORDER_START = `(() => {
  window.__bfr = { deltas: [], on: true };
  let last = performance.now();
  const loop = (t) => { const S = window.__bfr; if (!S.on) return; S.deltas.push(t - last); last = t; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
})()`;

const FRAME_RECORDER_STOP = `(() => {
  const S = window.__bfr; if (!S) return null; S.on = false;
  const d = S.deltas.slice(1).sort((a, b) => a - b); if (!d.length) return null;
  const q = (p) => d[Math.min(d.length - 1, Math.floor(p * d.length))];
  return { frames: d.length, p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), over33ms: +(d.filter((x) => x > 33.4).length / d.length).toFixed(3) };
})()`;

// ---------------------------------------------------------------------------
// Page passes
// ---------------------------------------------------------------------------

async function evalValue(cdp, sessionId, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
  return r.result ? r.result.value : undefined;
}

async function captureEvidence(cdp, sessionId, ev, width, height) {
  fs.mkdirSync(ev.dir, { recursive: true });
  const files = [];
  const shot = async (name) => {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 72 }, sessionId);
    const file = path.join(ev.dir, name);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    files.push(file);
  };
  await evalValue(cdp, sessionId, "window.scrollTo({ top: 0, left: 0, behavior: 'instant' })");
  await delay(500);
  await shot(`${ev.prefix}w${width}-top.jpg`);
  let frames = null;
  if (ev.filmstrip) {
    await evalValue(cdp, sessionId, FRAME_RECORDER_START);
    const docH = (await evalValue(cdp, sessionId, 'Math.max(document.body.scrollHeight, document.documentElement.scrollHeight)')) || height;
    const stepPx = Math.round(height * 0.8);
    const count = docH > height * 1.5 ? Math.min(16, Math.ceil((docH - height) / stepPx)) : 6;
    for (let i = 1; i <= count; i++) {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Math.round(width / 2), y: Math.round(height / 2), deltaX: 0, deltaY: stepPx }, sessionId);
      await delay(650);
      await shot(`${ev.prefix}w${width}-scroll-${String(i).padStart(2, '0')}.jpg`);
    }
    frames = await evalValue(cdp, sessionId, FRAME_RECORDER_STOP);
  }
  return { files, frames };
}

function networkTotals(requests, pageUrl) {
  let origin = null;
  try { origin = new URL(pageUrl).origin; } catch {}
  const t = { requests: 0, bytes: 0, byType: {}, failedImages: [], thirdPartyHosts: [] };
  const hosts = new Set();
  for (const r of requests.values()) {
    if (!r.url || r.url.startsWith('data:') || r.url.startsWith('blob:')) continue;
    t.requests++;
    t.bytes += r.bytes || 0;
    t.byType[r.type] = (t.byType[r.type] || 0) + (r.bytes || 0);
    if (r.type === 'Image' && (r.failed || r.status >= 400)) t.failedImages.push(r.url);
    try {
      const u = new URL(r.url);
      if (origin && u.origin !== origin && /^https?:$/.test(u.protocol)) hosts.add(u.hostname);
    } catch {}
  }
  t.thirdPartyHosts = [...hosts];
  return t;
}

async function runPagePass(cdp, url, { width, height, mode, timeoutMs, evidence = null }) {
  const { browserContextId } = await cdp.send('Target.createBrowserContext');
  let targetId = null;
  try {
    const created = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId, width, height });
    targetId = created.targetId;
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });

    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Log.enable', {}, sessionId);
    await cdp.send('Network.enable', {}, sessionId);
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId }).catch(() => {});
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 768 }, sessionId);
    if (mode === 'reduced-motion') {
      await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }, sessionId);
    } else if (mode === 'no-js') {
      await cdp.send('Emulation.setScriptExecutionDisabled', { value: true }, sessionId);
    }
    if (mode !== 'no-js') {
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: PERF_OBSERVER_SOURCE }, sessionId);
    }

    const consoleErrors = [];
    const pageErrors = [];
    const requests = new Map();
    const docStatusByFrame = new Map();
    let firstDocStatus = null;
    const offs = [
      cdp.on(sessionId, 'Page.javascriptDialogOpening', () => {
        cdp.send('Page.handleJavaScriptDialog', { accept: false }, sessionId).catch(() => {});
      }),
      cdp.on(sessionId, 'Runtime.consoleAPICalled', (p) => {
        if (p.type === 'error') {
          const text = (p.args || []).map((a) => a.value ?? a.description ?? '').join(' ').trim();
          consoleErrors.push(text || 'console.error');
        }
      }),
      cdp.on(sessionId, 'Runtime.exceptionThrown', (p) => {
        const desc = p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'Uncaught exception';
        pageErrors.push(desc.split('\n')[0]);
      }),
      cdp.on(sessionId, 'Log.entryAdded', (p) => {
        if (p.entry?.level === 'error') consoleErrors.push(p.entry.text || 'browser error');
      }),
      cdp.on(sessionId, 'Network.requestWillBeSent', (p) => {
        requests.set(p.requestId, { url: p.request.url, type: p.type || 'Other', status: 0, bytes: 0, failed: false });
      }),
      cdp.on(sessionId, 'Network.responseReceived', (p) => {
        const r = requests.get(p.requestId);
        if (r) r.status = p.response.status;
        if (p.type === 'Document') {
          if (firstDocStatus === null) firstDocStatus = p.response.status;
          if (p.frameId) docStatusByFrame.set(p.frameId, p.response.status);
        }
      }),
      cdp.on(sessionId, 'Network.loadingFinished', (p) => {
        const r = requests.get(p.requestId);
        if (r) r.bytes = p.encodedDataLength || 0;
      }),
      cdp.on(sessionId, 'Network.loadingFailed', (p) => {
        const r = requests.get(p.requestId);
        if (r && !p.canceled) {
          r.failed = true;
          r.error = p.errorText;
        }
      }),
    ];

    let loadTimer;
    let offLoad = () => {};
    const loadPromise = new Promise((resolve, reject) => {
      loadTimer = setTimeout(() => reject(new Error(`Navigation timeout after ${timeoutMs}ms at ${width}px (${mode})`)), timeoutMs);
      offLoad = cdp.on(sessionId, 'Page.loadEventFired', () => {
        clearTimeout(loadTimer);
        offLoad();
        resolve();
      });
    });
    const nav = await cdp.send('Page.navigate', { url }, sessionId);
    if (nav.errorText) {
      clearTimeout(loadTimer);
      offLoad();
      loadPromise.catch(() => {});
      throw new Error(`Navigation failed for ${url}: ${nav.errorText}`);
    }
    await loadPromise;
    await delay(mode === 'no-js' ? 100 : 1200);
    const initialNetwork = networkTotals(requests, url);

    const helpers = `(${brandonPageHelpers.toString()})()`;
    const expression = mode === 'no-js'
      ? `(${runBrandonNoJsAudit.toString()})(${helpers})`
      : `(${runBrandonPageAudit.toString()})(${JSON.stringify(mode)}, ${helpers})`;
    const evalRes = await cdp.send('Runtime.evaluate', { expression, awaitPromise: mode !== 'no-js', returnByValue: true }, sessionId);
    if (evalRes.exceptionDetails) {
      const d = evalRes.exceptionDetails;
      throw new Error(`Audit script error (${mode} @ ${width}px): ${d.exception?.description || d.text}`);
    }
    const result = evalRes.result.value;

    // Words joined for screen readers: confirm DOM boundaries against Chrome's accessibility tree
    result.axConcatenations = [];
    if (mode === 'normal' && result.missingSpaces?.length) {
      try {
        await cdp.send('Accessibility.enable', {}, sessionId);
        const tree = await cdp.send('Accessibility.getFullAXTree', {}, sessionId);
        const names = (tree.nodes || [])
          .filter((n) => n.role?.value === 'heading')
          .map((n) => String(n.name?.value || '').toLowerCase().replace(/\s+/g, ' '));
        result.axConcatenations = result.missingSpaces.filter((ms) => {
          const [l, r] = ms.boundary.toLowerCase().split('|');
          return names.some((n) => n.includes(l + r) && !n.includes(`${l} ${r}`));
        });
      } catch (e) {
        result.axCheckError = String(e.message || e);
      }
    }

    if (mode === 'normal') {
      const perfNow = await evalValue(cdp, sessionId, 'window.__brandonPerf ? { clsSession: +window.__brandonPerf.cls().toFixed(3), longTasksTotal: window.__brandonPerf.longTasks } : null');
      result.perf = { ...(result.perfAtLoad || {}), ...(perfNow || {}) };
      if (evidence) result.evidence = await captureEvidence(cdp, sessionId, evidence, width, height);
    }

    offs.forEach((off) => off());
    const totals = networkTotals(requests, url);
    result.network = {
      initialKB: Math.round(initialNetwork.bytes / 1024),
      initialByTypeKB: Object.fromEntries(Object.entries(initialNetwork.byType).map(([k, v]) => [k, Math.round(v / 1024)])),
      totalKB: Math.round(totals.bytes / 1024),
      requests: totals.requests,
      thirdPartyHosts: initialNetwork.thirdPartyHosts,
      failedImages: totals.failedImages,
    };
    if (Array.isArray(result.brokenImages)) {
      const failed = new Set(totals.failedImages);
      result.brokenConfirmed = [...new Set([
        ...result.brokenImages.filter((u) => !/\.svg(?:[?#]|$)/i.test(u) || failed.has(u)),
        ...totals.failedImages,
      ])];
    }
    const mainHttpStatus =
      nav.frameId && docStatusByFrame.has(nav.frameId)
        ? docStatusByFrame.get(nav.frameId)
        : firstDocStatus;
    // Report the requested viewport width; keep the page's own layout width (without scrollbar) separately
    return { ...result, httpStatus: mainHttpStatus, viewportWidth: width, layoutWidth: result.viewportWidth, consoleErrors, pageErrors };
  } finally {
    if (targetId) {
      try { await cdp.send('Target.closeTarget', { targetId }); } catch {}
    }
    try { await cdp.send('Target.disposeBrowserContext', { browserContextId }); } catch {}
  }
}

// ---------------------------------------------------------------------------
// Site scope
// ---------------------------------------------------------------------------

async function fetchInfo(u, { redirect = 'follow', body = false, allowLoopback = false } = {}) {
  try {
    const r = await safeFetch(u, {
      redirect,
      body,
      allowLoopback,
      timeoutMs: 10000,
    });
    return {
      status: r.status,
      type: r.type || '',
      location: r.location || null,
      text: r.text || '',
      ...(r.error ? { error: r.error } : {}),
    };
  } catch (e) {
    return { status: 0, error: String(e.message || e), text: '' };
  }
}

async function siteChecks(startUrl, start, opts) {
  const parsedStart = new URL(startUrl);
  const origin = parsedStart.origin;
  const originIsLoopback = isLoopbackHostname(parsedStart.hostname);
  const lang = (start.docLang || '').toLowerCase();

  const probe = `${origin}/__brandon-404-check-${Math.random().toString(36).slice(2, 8)}`;
  const nf = await fetchInfo(probe, { redirect: 'manual', body: true, allowLoopback: originIsLoopback });
  const notFound = { url: probe, status: nf.status, redirectedTo: nf.location || null, error: nf.error || null };

  const robots = await fetchInfo(`${origin}/robots.txt`, { body: true, allowLoopback: originIsLoopback });
  const rawSitemapRefs = robots.status === 200 ? [...robots.text.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]) : [];
  // Restrict robots.txt Sitemap probes to the audited origin (prevents SSRF via crafted robots.txt)
  const sitemapRefs = rawSitemapRefs
    .filter((u) => {
      try {
        return new URL(u).origin === origin;
      } catch {
        return false;
      }
    })
    .slice(0, 5);
  let sitemap = { ok: false, url: null };
  for (const u of [...sitemapRefs, `${origin}/sitemap.xml`, `${origin}/sitemap-index.xml`, `${origin}/sitemap_index.xml`]) {
    const r = await fetchInfo(u, { body: true, allowLoopback: originIsLoopback });
    if (r.status === 200 && /<(urlset|sitemapindex)\b/i.test(r.text)) {
      sitemap = { ok: true, url: u };
      break;
    }
  }

  const sameOrigin = (start.links || []).filter((l) => { try { return new URL(l.href).origin === origin; } catch { return false; } });
  const find = (re) => sameOrigin.find((l) => re.test(l.href) || re.test(l.text));
  const check = async (l) => (l ? { href: l.href, status: (await fetchInfo(l.href, { allowLoopback: originIsLoopback })).status } : null);
  const legal = {
    privacy: await check(find(/privacy|datenschutz|data-?protection|confidentialit|privacidad|privacit|integritet/i)),
    imprint: await check(find(/impressum|imprint|legal[-\s]?notice|mentions[-\s]?l[eé]gales|aviso[-\s]?legal/i)),
    cookies: await check(find(/cookie/i)),
  };
  const imprintRequired = opts.legal === 'de' || (opts.legal === 'auto' && lang.startsWith('de'));

  const ogUrl = start.semantics?.ogImage || null;
  let og = ogUrl ? await fetchInfo(ogUrl, { allowLoopback: originIsLoopback }) : null;
  let ogLocalFallback = false;
  if (ogUrl && (!og || og.status !== 200 || !/^image\//i.test(og.type || ''))) {
    try {
      const targetU = new URL(startUrl);
      const ogU = new URL(ogUrl);
      const isLocalHost = isLoopbackHostname(targetU.hostname);
      if (isLocalHost && ogU.origin !== targetU.origin && ogU.pathname && ogU.pathname !== '/') {
        const localOg = await fetchInfo(`${targetU.origin}${ogU.pathname}${ogU.search}`, { allowLoopback: true });
        if (localOg && localOg.status === 200 && /^image\//i.test(localOg.type || '')) {
          og = localOg;
          ogLocalFallback = true;
        }
      }
    } catch {
      // ignore invalid URLs
    }
  }
  const ogImage = { url: ogUrl, status: og ? og.status : 0, isImage: /^image\//i.test(og?.type || ''), localFallback: ogLocalFallback };

  const trackersBeforeInteraction = (start.network?.thirdPartyHosts || []).filter((h) => TRACKER_PATTERNS.some((re) => re.test(h)));

  return { notFound, robots: { status: robots.status, sitemapRefs }, sitemap, legal, imprintRequired, ogImage, trackersBeforeInteraction };
}

async function auditInternalPages(cdp, opts, start) {
  if (!opts.maxPages) return [];
  const startUrl = new URL(opts.url);
  const seen = new Set([startUrl.pathname.replace(/\/$/, '') || '/']);
  const targets = [];
  for (const l of start.links || []) {
    let u;
    try { u = new URL(l.href); } catch { continue; }
    if (u.origin !== startUrl.origin) continue;
    if (/\.(pdf|zip|jpe?g|png|webp|avif|gif|svg|mp4|webm|mp3|xml|txt)$/i.test(u.pathname)) continue;
    const key = u.pathname.replace(/\/$/, '') || '/';
    if (seen.has(key)) continue;
    seen.add(key);
    u.hash = '';
    targets.push(u.href);
    if (targets.length >= opts.maxPages) break;
  }
  const pages = [];
  for (const [i, url] of targets.entries()) {
    const widths = [];
    for (const width of [1440, 390]) {
      try {
        widths.push(await runPagePass(cdp, url, {
          width,
          height: DEFAULT_HEIGHT,
          mode: 'normal',
          timeoutMs: opts.timeoutMs,
          evidence: opts.evidenceDir ? { dir: opts.evidenceDir, prefix: `p${i + 1}-`, filmstrip: false } : null,
        }));
      } catch (e) {
        widths.push({ viewportWidth: width, error: String(e.message || e) });
      }
    }
    pages.push({ url, widths });
  }
  return pages;
}

// ---------------------------------------------------------------------------
// Direction presets (sameness check)
// ---------------------------------------------------------------------------

function loadPresets() {
  try {
    const md = fs.readFileSync(DIRECTIONS_MD, 'utf8');
    const parts = md.split(/^### \d+\.\s+`([^`]+)`.*$/m);
    const presets = [];
    for (let i = 1; i < parts.length; i += 2) {
      const id = parts[i];
      const body = parts[i + 1] || '';
      const kit = body.slice(body.indexOf('Flash starter kit'));
      const fonts = new Set();
      for (const m of kit.matchAll(/`'([^']+)'`/g)) fonts.add(m[1].toLowerCase());
      for (const m of kit.matchAll(/@fontsource\/([a-z0-9-]+)/g)) fonts.add(m[1].replace(/-/g, ' '));
      const colors = [...new Set([...kit.matchAll(/#[0-9A-Fa-f]{6}\b/g)].map((m) => m[0].toUpperCase()))];
      presets.push({ id, fonts: [...fonts], colors });
    }
    return presets;
  } catch {
    return [];
  }
}

function presetSimilarity(fingerprint, presets) {
  const hexToRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  // Neutrals (near-black, near-white, grays) say nothing about a direction; compare chromatic colors only
  const chromatic = (h) => { const c = hexToRgb(h); return Math.max(...c) - Math.min(...c) > 24; };
  const near = (a, b) => {
    const [x, y] = [hexToRgb(a), hexToRgb(b)];
    return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) <= 24;
  };
  const fonts = (fingerprint.fonts?.loaded || []).map((f) => f.toLowerCase());
  const palette = (fingerprint.palette || []).filter(chromatic).slice(0, 4);
  return presets
    .map((p) => {
      const pFonts = p.fonts;
      const hits = fonts.filter((f) => pFonts.includes(f) || pFonts.includes(`${f} variable`)).length;
      const fontScore = pFonts.length ? Math.min(1, hits / Math.min(2, pFonts.length)) : 0;
      const pColors = p.colors.filter(chromatic);
      const colorScore = palette.length && pColors.length ? palette.filter((c) => pColors.some((pc) => near(c, pc))).length / palette.length : 0;
      return { id: p.id, similarity: +(0.6 * fontScore + 0.4 * colorScore).toFixed(2) };
    })
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, 2);
}

// ---------------------------------------------------------------------------
// Gates, defects, report
// ---------------------------------------------------------------------------

function evaluatePageGates({ widths, reducedMotion, noJs, requireWebfonts }, label = '') {
  const grouped = new Map();
  const add = (id, width, detail) => {
    if (!grouped.has(id)) grouped.set(id, { id, widths: [], detail });
    if (width) grouped.get(id).widths.push(width);
  };
  for (const r of widths) {
    if (r.error) {
      add('load', r.viewportWidth, r.error);
      continue;
    }
    const w = r.viewportWidth;
    if (r.overflowX > 0) {
      if (r.overflowClipped && r.overflowOffenders?.length) {
        const sample = r.overflowOffenders[0];
        const label = sample.label ? ` "${sample.label}"` : '';
        add(
          'hscroll',
          w,
          `visible element(s) clip ${r.overflowX}px past the viewport under overflow-x: clip/hidden (e.g. <${sample.tag}>${label} +${sample.overflowPx}px)`
        );
      } else {
        add('hscroll', w, `content is ${r.overflowX}px wider than the viewport (sideways scrolling, or a phone zooms the page out)`);
      }
    }
    if (r.pageErrors?.length) add('exception', w, `uncaught exception: ${r.pageErrors[0]}`);
    if (r.contrastFailures?.length) {
      const f = r.contrastFailures[0];
      add('contrast', w, `${r.contrastFailures.length} text element(s) below WCAG AA, e.g. <${f.tag.toLowerCase()}> "${f.text}" ${f.ratio}:1 (needs ${f.required}:1)`);
    }
    if (r.brokenConfirmed?.length) add('images', w, `${r.brokenConfirmed.length} image(s) failed to load, e.g. ${r.brokenConfirmed[0]}`);
    if (r.missingAltCount) add('alt', w, `${r.missingAltCount} image(s) without an alt attribute`);
    if (r.collisions?.count) {
      const c = r.collisions.items[0];
      const other = c.other ? ` vs "${c.other}"` : '';
      const kinds = r.collisions.kinds ? ` [${Object.entries(r.collisions.kinds).map(([k, n]) => `${k} ${n}`).join(', ')}]` : '';
      const occ = r.collisions.items.find((f) => f.kind === 'occluded' && f !== c);
      const occText = occ ? `; occluded "${occ.text}" in ${occ.where}: ${occ.detail}` : '';
      add('collision', w, `${r.collisions.count} text collision/overflow finding(s)${kinds}, e.g. ${c.kind} "${c.text}"${other} in ${c.where}: ${c.detail}${occText}`);
    }
    if (r.axConcatenations?.length) {
      const a = r.axConcatenations[0];
      add('wordjoin', w, `screen readers hear joined words in <${a.tag.toLowerCase()}>: "${a.boundary.replace('|', '')}"`);
    }
    const u = r.unfinished || {};
    if (u.lorem || u.todo || u.hashLinks || u.placeholders) {
      const sampleText = u.placeholderSamples?.length ? ` (${u.placeholderSamples.slice(0, 2).join(', ')})` : '';
      add(
        'unfinished',
        w,
        `unfinished content: lorem ipsum ${u.lorem || 0}, TODO ${u.todo || 0}, href="#" links ${u.hashLinks || 0}, placeholders ${u.placeholders || 0}${sampleText}`
      );
    }
    if (r.blank) add('blank', w, 'no readable text or media rendered');
    if (r.usesRevealGate && r.hiddenRevealCount > 0) add('reveal', w, `${r.hiddenRevealCount} [data-reveal] block(s) stayed hidden after scrolling`);
  }
  const desktop = widths.find((r) => r.viewportWidth === 1440 && !r.error) || widths.filter((r) => !r.error).at(-1);
  if (desktop) {
    if (desktop.erroredFonts?.length) add('fonts', null, `webfont failed to load: ${desktop.erroredFonts.join(', ')}`);
    else if (desktop.unloadedWebFonts?.length) add('fonts', null, `declared webfont not loaded (fell back silently): ${desktop.unloadedWebFonts.join(', ')}`);
    else if (requireWebfonts && !desktop.loadedFonts?.length) add('fonts', null, 'no custom webfont loaded (--require-webfonts)');
  }
  if (reducedMotion && !reducedMotion.error) {
    if (reducedMotion.usesRevealGate && (reducedMotion.h1Hidden || reducedMotion.hiddenRevealCount > 0)) {
      add('reduced-motion', null, `content hidden under reduced motion (h1Hidden=${reducedMotion.h1Hidden}, hiddenReveals=${reducedMotion.hiddenRevealCount})`);
    } else if (desktop && desktop.visibleTextChars > 200 && reducedMotion.visibleTextChars < desktop.visibleTextChars * 0.5) {
      add('reduced-motion', null, `most text hidden under reduced motion (${reducedMotion.visibleTextChars} of ${desktop.visibleTextChars} characters visible)`);
    }
  }
  if (noJs && !noJs.error && noJs.usesRevealGate && (noJs.h1Hidden || noJs.hiddenRevealCount > 0)) {
    add('no-js', null, `content hidden without JavaScript (h1Hidden=${noJs.h1Hidden}, hiddenReveals=${noJs.hiddenRevealCount})`);
  }
  return [...grouped.values()].map((g) => ({
    id: g.id,
    scope: 'page',
    message: `${label}${g.widths.length ? `[${g.widths.join(', ')}px] ` : ''}${g.detail}`,
  }));
}

function evaluateSiteGates(site, opts) {
  const gates = [];
  const add = (id, message) => gates.push({ id, scope: 'site', message });
  if (site.notFound.status !== 404) {
    add('404', `unknown URL returned status ${site.notFound.status}${site.notFound.redirectedTo ? ` (redirect to ${site.notFound.redirectedTo})` : ''} instead of 404`);
  }
  const reachable = (x) => x && x.status >= 200 && x.status < 400;
  if (opts.legal !== 'none' && !reachable(site.legal.privacy)) add('privacy', 'no reachable privacy page linked from the start page');
  if (site.imprintRequired && !reachable(site.legal.imprint)) add('imprint', 'no reachable imprint (required for German-language commercial sites)');
  if (site.robots.status !== 200) add('robots', `robots.txt returned ${site.robots.status}`);
  if (!site.sitemap.ok) add('sitemap', 'no sitemap found (robots.txt reference, /sitemap.xml, /sitemap-index.xml)');
  if (!site.ogImage.url) add('og-image', 'no og:image on the start page');
  else if (site.ogImage.status !== 200 || !site.ogImage.isImage) add('og-image', `og:image not resolvable (${site.ogImage.status}): ${site.ogImage.url}`);
  if (opts.region === 'eu' && site.trackersBeforeInteraction.length) {
    add('consent', `third-party requests before any interaction: ${site.trackersBeforeInteraction.join(', ')}`);
  }
  return gates;
}

function collectDefects(widths, reducedMotion, noJs) {
  const defects = [];
  const add = (criterion, message) => {
    if (!defects.some((d) => d.message === message)) defects.push({ criterion, message });
  };
  const ok = widths.filter((r) => !r.error);
  const desktop = ok.find((r) => r.viewportWidth === 1440) || ok.at(-1);
  const mobile = ok.find((r) => r.viewportWidth < 768);
  if (!desktop) return defects;
  for (const r of ok) {
    for (const o of r.h1Orphans || []) add('Design', `[${r.viewportWidth}px] <h1> ends with an orphan "${o.orphanWord}" (fill ${o.fillRatio})`);
    for (const o of r.h2Orphans || []) add('Design', `[${r.viewportWidth}px] <h2> "${o.text.slice(0, 40)}" ends with an orphan "${o.orphanWord}"`);
  }
  const as2026 = desktop.fingerprint?.antiSlop2026;
  if (as2026) {
    if (as2026.heroFontSizeCount > 5) {
      add(
        'Design',
        `[${desktop.viewportWidth}px] [STATUS PENALTY] ${as2026.heroFontSizeCount} distinct font sizes above the fold (${as2026.heroFontSizes.join(', ')}px) — keep hero type scale to 3-4 roles (max 5)`
      );
    }
    if (as2026.h1LinesDesktop >= 4) {
      add(
        'Design',
        `[${desktop.viewportWidth}px] [STATUS PENALTY] Hero <h1> wraps to ${as2026.h1LinesDesktop} lines — keep hero headlines to 1-2 lines (max 3)`
      );
    }
    if (as2026.fakeSvgMockups?.count > 0) {
      add(
        'Design',
        `[${desktop.viewportWidth}px] [AI-SLOP SIGNAL] Hand-drawn inline SVG UI mockup detected (${as2026.fakeSvgMockups.count}) — never fabricate product screenshots in SVG`
      );
    }
    for (const band of (as2026.overloadedBands || []).filter((b) => b.bandIndex > 0)) {
      add(
        'Design',
        `[${desktop.viewportWidth}px] [STATUS PENALTY] Below-the-fold viewport band y=${band.yStart}-${band.yEnd}px uses ${band.count} distinct font sizes (${band.sizes.join(', ')}px) — keep each viewport band to 3-4 type roles (max 5)`
      );
    }
    if ((as2026.microTypeSteps?.count || 0) >= 2) {
      const pairSummary = (as2026.microTypeSteps.pairs || []).map((p) => `${p.prev}/${p.next}px`).join(', ');
      add(
        'Design',
        `[${desktop.viewportWidth}px] [AI-SLOP SIGNAL] ${as2026.microTypeSteps.count} near-duplicate micro type steps detected (${pairSummary}) — consolidate sizes separated by 1-2.5px (<1.12x ratio) into clear scale roles`
      );
    }
    if ((as2026.repeatedSplitHeaders?.count || 0) >= 2) {
      const sampleText = (as2026.repeatedSplitHeaders.samples || []).slice(0, 2).join(' / ');
      add(
        'Design',
        `[${desktop.viewportWidth}px] [AI-SLOP SIGNAL] Repeated AI split section headers (${as2026.repeatedSplitHeaders.count} sections with left <h2> + top-right intro <p>${sampleText ? `: ${sampleText}` : ''}) — vary chapter rhythms instead of stamping one header template`
      );
    }
    if ((as2026.ctaPrimaryColors?.count || 0) >= 3) {
      add(
        'Design',
        `[${desktop.viewportWidth}px] [STATUS PENALTY] ${as2026.ctaPrimaryColors.count} distinct chromatic CTA fill colors (${(as2026.ctaPrimaryColors.colors || []).join(', ')}) — commit to one primary CTA accent color sitewide`
      );
    }
    if ((as2026.accentOverloadBands || []).length > 0) {
      const worst = as2026.accentOverloadBands[0];
      add(
        'Design',
        `[${desktop.viewportWidth}px] [AI-SLOP SIGNAL] Accent overload in viewport band y=${worst.yStart}-${worst.yEnd}px (${worst.accentRoleCount} accent roles: ${worst.accentRoles.join(', ')}; ${worst.chromaticTextColorCount} chromatic text colors) — restrain accent color to 1-2 focal roles per viewport`
      );
    }
    if (
      (as2026.decorativeEmojisInUi?.highPriorityCount || 0) >= 1 ||
      (as2026.decorativeEmojisInUi?.count || 0) >= 2
    ) {
      add(
        'Design',
        `[${desktop.viewportWidth}px] [AI-SLOP SIGNAL] Decorative emojis in UI chrome (${(as2026.decorativeEmojisInUi.samples || []).join(', ')}) — replace emojis in headings, nav, and buttons with restrained typography or bespoke icons`
      );
    }
  }
  const s = desktop.semantics || {};
  if (s.h1Count !== 1) add('Semantics/SEO', `${s.h1Count} <h1> elements (expected exactly one)`);
  if (s.headingSkips) add('Semantics/SEO', `${s.headingSkips} skipped heading level(s)`);
  for (const [k, v] of Object.entries(s.landmarks || {})) if (!v) add('Semantics/SEO', `no <${k}> landmark`);
  if (!s.lang) add('Semantics/SEO', 'no lang attribute on <html>');
  if (!s.title) add('Semantics/SEO', 'no <title>');
  if (!s.description) add('Semantics/SEO', 'no meta description');
  if (!s.canonical) add('Semantics/SEO', 'no canonical link');
  if (!s.jsonLdCount) add('Semantics/SEO', 'no JSON-LD structured data');
  if (s.jsonLdInvalid) add('Semantics/SEO', `${s.jsonLdInvalid} invalid JSON-LD block(s)`);
  if (s.emptyLinks) add('Semantics/SEO', `${s.emptyLinks} link(s) without an accessible name`);
  if (s.pointerOnlyElements) add('Semantics/SEO', `${s.pointerOnlyElements} pointer-styled element(s) that are not links or buttons`);
  if (noJs && !noJs.error && desktop.visibleTextChars > 200 && noJs.visibleTextChars < desktop.visibleTextChars * 0.3) {
    add('Semantics/SEO', `content depends on JavaScript: ${noJs.visibleTextChars} of ${desktop.visibleTextChars} characters render without it`);
  }
  if (!s.ogTitle || !s.ogDescription || !s.ogImage) add('Markup/Meta', 'incomplete Open Graph metadata (og:title, og:description, og:image)');
  if (!s.twitterCard) add('Markup/Meta', 'no twitter:card');
  const m = desktop.markup || {};
  if (!m.favicon) add('Markup/Meta', 'no favicon');
  if (!m.appleTouchIcon) add('Markup/Meta', 'no apple-touch-icon');
  if (!m.manifest) add('Markup/Meta', 'no web manifest');
  if (!m.themeColor) add('Markup/Meta', 'no theme-color');
  if (m.duplicateIds) add('Markup/Meta', `${m.duplicateIds} duplicated id value(s)`);
  if (desktop.consoleErrors?.length) add('Markup/Meta', `${desktop.consoleErrors.length} console error(s), e.g. ${desktop.consoleErrors[0].slice(0, 120)}`);
  if (m.userScalableNo) add('Responsive', 'viewport meta blocks zooming (user-scalable=no or maximum-scale=1)');
  const a = desktop.accessibility || {};
  if (!a.skipLink) add('Accessibility', 'no skip link');
  if (a.focusChecked && a.focusVisible < a.focusChecked) add('Accessibility', `${a.focusChecked - a.focusVisible} of ${a.focusChecked} sampled focusable elements show no visible focus change`);
  if (a.unlabeledControls) add('Accessibility', `${a.unlabeledControls} form control(s) without a label`);
  if (desktop.missingSpaces?.length && !desktop.axConcatenations?.length) {
    add('Accessibility', `${desktop.missingSpaces.length} heading boundary(ies) without a text space (fine for Chrome's screen-reader name, but copied text joins words), e.g. "${desktop.missingSpaces[0].boundary}"`);
  }
  if (desktop.contrastNearMiss?.length) add('Accessibility', `${desktop.contrastNearMiss.length} secondary text element(s) sit just below WCAG AA (within 0.4), e.g. "${desktop.contrastNearMiss[0].text}" ${desktop.contrastNearMiss[0].ratio}:1`);
  if (desktop.contrastSkippedMedia) add('Accessibility', `${desktop.contrastSkippedMedia} text element(s) over images, video, canvas or gradients need a visual contrast check, e.g. "${(desktop.mediaTexts || [])[0] || ''}"`);
  if (mobile) {
    const ma = mobile.accessibility || {};
    if (ma.smallTargets) add('Accessibility', `[${mobile.viewportWidth}px] ${ma.smallTargets} touch target(s) smaller than 24 × 24 px`);
    if (ma.smallText) add('Responsive', `[${mobile.viewportWidth}px] ${ma.smallText} text element(s) below 12 px`);
    if (ma.textPxMedian && ma.textPxMedian < 15) add('Responsive', `[${mobile.viewportWidth}px] typical text size ${ma.textPxMedian}px (aim for 16px body text)`);
  }
  const p = desktop.perf || {};
  if (p.lcp > 2500) add('WPO', `LCP ${p.lcp} ms (budget 2500 ms)`);
  if (p.clsSession > 0.1) add('WPO', `CLS ${p.clsSession} (budget 0.1)`);
  if (p.tbt > 300) add('WPO', `long-task blocking time ${p.tbt} ms at load (budget 300 ms)`);
  const n = desktop.network || {};
  const jsKB = n.initialByTypeKB?.Script || 0;
  if (jsKB > 250) add('WPO', `initial JavaScript ${jsKB} KB transferred (budget 250 KB)`);
  if (n.initialKB > 5120) add('WPO', `first-view transfer ${n.initialKB} KB (budget 5 MB)`);
  if (desktop.lazyAboveFold) add('WPO', `${desktop.lazyAboveFold} lazy-loaded image(s) above the fold`);
  if (desktop.missingDimensions) add('WPO', `${desktop.missingDimensions} image(s) without width/height or aspect-ratio`);
  const fmts = desktop.imageFormats || {};
  const legacy = (fmts.jpg || 0) + (fmts.png || 0);
  const modern = (fmts.avif || 0) + (fmts.webp || 0);
  if (legacy > modern && legacy >= 4) add('WPO', `${legacy} JPEG/PNG images vs ${modern} AVIF/WebP`);
  if (reducedMotion && !reducedMotion.error && reducedMotion.infiniteAnimations) {
    add('Animations', `${reducedMotion.infiniteAnimations} infinite animation(s) keep running under reduced motion`);
  }
  if (!desktop.animations?.reducedMotionRules && (desktop.animations?.libs?.gsap || desktop.animations?.libs?.lenis)) {
    add('Animations', 'motion libraries detected but no prefers-reduced-motion rules in CSS (check the JS handling)');
  }
  for (const c of desktop.copyNotes || []) add('Content', `copy note (${c.rule}): "${c.match}" needs a reason or a rewrite`);
  if (desktop.pendingImages?.length) add('WPO', `${desktop.pendingImages.length} image(s) still loading after the audit wait`);
  return defects;
}

function summarizeReport(opts, widths, reducedMotion, noJs, site, internal, presets) {
  const pageGates = evaluatePageGates({ widths, reducedMotion, noJs, requireWebfonts: opts.requireWebfonts });
  const siteGates = site ? evaluateSiteGates(site, opts) : [];
  const internalGates = internal.flatMap((p) => {
    let label;
    try { label = `${new URL(p.url).pathname} `; } catch { label = `${p.url} `; }
    return evaluatePageGates({ widths: p.widths }, label).map((g) => ({ ...g, scope: 'internal' }));
  });
  const gates = [...pageGates, ...siteGates, ...internalGates];
  const ok = widths.filter((r) => !r.error);
  const desktop = ok.find((r) => r.viewportWidth === 1440) || ok.at(-1) || {};
  const mobile = ok.find((r) => r.viewportWidth < 768) || null;
  const warnings = [];
  const captureIssues = [];
  let captureBlocked = false;
  let captureObscured = false;
  const blockedStatuses = new Set([401, 403, 429]);
  const seenCaptureKeys = new Set();
  const pushCaptureIssue = (key, msg) => {
    if (seenCaptureKeys.has(key)) return;
    seenCaptureKeys.add(key);
    captureIssues.push(msg);
  };
  for (const r of ok) {
    const httpStatus = r.httpStatus ?? null;
    const ci = r.captureIntegrity || null;
    const isBlockedStatus = typeof httpStatus === 'number' && (blockedStatuses.has(httpStatus) || httpStatus >= 500);
    if (isBlockedStatus || ci?.botChallenge) {
      captureBlocked = true;
      const reason = isBlockedStatus && ci?.botChallenge
        ? `HTTP ${httpStatus} + bot-protection interstitial (${ci.botSignals.join(', ')})`
        : isBlockedStatus
          ? `HTTP ${httpStatus} response`
          : `bot-protection interstitial (${ci.botSignals.join(', ')})`;
      pushCaptureIssue(
        `blocked:${httpStatus}:${(ci?.botSignals || []).join(',')}`,
        `Target blocked automated capture at ${r.viewportWidth}px (${reason}); audit reflects the interstitial/error page, not the live site.`
      );
    } else if (ci?.obscuredModal) {
      captureObscured = true;
      const pct = Math.round((ci.overlayCoverage || 0) * 100);
      const kind = ci.consentOverlay ? 'consent/cookie overlay' : 'blocking modal overlay';
      const label = ci.overlayLabel ? ` (${ci.overlayLabel})` : '';
      pushCaptureIssue(
        `obscured:${kind}:${ci.overlayLabel || ''}`,
        `Large ${kind}${label} obscured ~${pct}% of the ${r.viewportWidth}px viewport; dismiss overlays or target a staging/preview URL for reliable visual scores.`
      );
    }
  }
  const captureStatus = captureBlocked ? 'blocked' : captureObscured ? 'obscured' : 'ok';
  for (const msg of captureIssues) warnings.push(msg);

  if (!(desktop.loadedFonts || []).length && !(desktop.unloadedWebFonts || []).length && !(desktop.erroredFonts || []).length) {
    warnings.push('No custom webfont loaded (system fonts only). Production Brandon builds load self-hosted webfonts.');
  }
  if (opts.site && !site) warnings.push('Site checks need an http(s) URL; skipped for this URL.');
  if (opts.evidenceDir) warnings.push('Frame rates come from headless Chrome without GPU and are indicative only; confirm on real devices.');
  const pendingAssetCount = Math.max(0, ...ok.map((r) => r.pendingAssetCount || 0));
  let status = 'PASS';
  let scoreCap = null;
  if (gates.length) {
    status = 'HARD_FAIL';
    scoreCap = 6.49;
  } else if (pendingAssetCount > 0) {
    status = 'PROTOTYPE_CAP';
    scoreCap = 6.99;
  }
  const fingerprint = desktop.fingerprint ? { ...desktop.fingerprint, nearestPresets: presetSimilarity(desktop.fingerprint, presets) } : null;
  const filmstrips = Object.fromEntries(ok.filter((r) => r.evidence?.frames).map((r) => [r.viewportWidth, r.evidence.frames]));
  const dev = {
    semantics: { ...(desktop.semantics || {}), jsTextChars: desktop.visibleTextChars, noJsTextChars: noJs?.visibleTextChars ?? null, site: site ? { notFoundStatus: site.notFound.status, sitemap: site.sitemap.ok, robots: site.robots.status } : null },
    animations: { ...(desktop.animations || {}), scrollFrames: filmstrips, infiniteAnimationsUnderReducedMotion: reducedMotion?.infiniteAnimations ?? null },
    accessibility: { ...(desktop.accessibility || {}), contrastChecked: desktop.contrastChecked, contrastFailures: (desktop.contrastFailures || []).length, textOverMediaToReview: desktop.contrastSkippedMedia, mobile: mobile ? mobile.accessibility : null },
    wpo: { ...(desktop.perf || {}), network: desktop.network || null, imageFormats: desktop.imageFormats, lazyAboveFold: desktop.lazyAboveFold, missingDimensions: desktop.missingDimensions, fontsLoaded: (desktop.loadedFonts || []).length },
    responsive: { horizontalScrollByWidth: Object.fromEntries(ok.map((r) => [r.viewportWidth, r.overflowX])), userScalableNo: desktop.markup?.userScalableNo ?? null, mobileTextPxMedian: mobile?.accessibility?.textPxMedian ?? null, mobileSmallTargets: mobile?.accessibility?.smallTargets ?? null },
    markup: { ...(desktop.markup || {}), consoleErrors: (desktop.consoleErrors || []).length, consoleErrorSample: (desktop.consoleErrors || []).slice(0, 3) },
  };
  return {
    url: opts.url,
    timestamp: new Date().toISOString(),
    profile: opts.profile,
    scope: site ? 'site' : 'page',
    status,
    captureStatus,
    captureIssues,
    scoreCap,
    hardFailCount: gates.length,
    hardFailReasons: gates.map((g) => g.message),
    gates,
    defects: collectDefects(widths, reducedMotion, noJs),
    warnings,
    pendingAssetCount,
    docLang: desktop.docLang || '',
    h1ToBodyRatioDesktop: desktop.h1ToBodyRatio || 0,
    hasSkipLink: desktop.hasSkipLink || false,
    loadedFonts: desktop.loadedFonts || [],
    unloadedWebFonts: desktop.unloadedWebFonts || [],
    dev,
    fingerprint,
    site,
    internalPages: internal.map((p) => ({ url: p.url, gates: internalGates.filter((g) => g.message.startsWith(`${(() => { try { return new URL(p.url).pathname; } catch { return p.url; } })()} `)).length })),
    evidence: opts.evidenceDir ? { dir: opts.evidenceDir, files: [...ok, ...internal.flatMap((p) => p.widths)].flatMap((r) => r.evidence?.files || []) } : null,
    widths: widths.map((r) => { const { links, ...rest } = r; return rest; }),
    reducedMotion,
    noJs,
  };
}

function printHumanReport(report) {
  const line = (s = '') => console.log(s);
  line(`\nBrandon Audit: ${report.url}`);
  line(`Status: ${report.status}${report.scoreCap ? ` (jury estimate capped at ${report.scoreCap})` : ' (all launch gates passed)'} | scope: ${report.scope} | profile: ${report.profile}`);
  if (report.captureStatus && report.captureStatus !== 'ok') {
    line(`Capture: ${report.captureStatus.toUpperCase()}${report.captureIssues?.length ? ` — ${report.captureIssues[0]}` : ''}`);
  }
  line(`Lang: ${report.docLang || '(missing)'} | H1/body (desktop): ${report.h1ToBodyRatioDesktop}x | Skip link: ${report.hasSkipLink ? 'yes' : 'no'} | Fonts: ${report.loadedFonts.length ? report.loadedFonts.join(', ') : '(system only)'}`);
  if (report.gates.length) {
    line('\nLaunch gates failed (site does not ship):');
    for (const g of report.gates) line(`  ✗ [${g.scope}/${g.id}] ${g.message}`);
  } else {
    line('\nLaunch gates: all passed');
  }
  if (report.pendingAssetCount) line(`\nPrototype cap: ${report.pendingAssetCount} unresolved PENDING ASSET plate(s).`);
  if (report.defects.length) {
    line(`\nDefects (${report.defects.length}, scored by the critic):`);
    for (const d of report.defects.slice(0, 20)) line(`  - [${d.criterion}] ${d.message}`);
    if (report.defects.length > 20) line(`  … ${report.defects.length - 20} more in --json output`);
  }
  const w = report.dev.wpo || {};
  line('\nDeveloper Award facts (desktop):');
  line(`  WPO: LCP ${w.lcp ?? '?'} ms (${w.lcpTag || '-'}), CLS ${w.clsSession ?? '?'}, blocking ${w.tbt ?? '?'} ms, first view ${w.network?.initialKB ?? '?'} KB, total ${w.network?.totalKB ?? '?'} KB in ${w.network?.requests ?? '?'} requests`);
  const s = report.dev.semantics || {};
  line(`  Semantics: h1 ×${s.h1Count ?? '?'}, JSON-LD ×${s.jsonLdCount ?? 0}, canonical ${s.canonical ? 'yes' : 'no'}, text without JS ${s.noJsTextChars ?? '?'} of ${s.jsTextChars ?? '?'} chars`);
  const an = report.dev.animations || {};
  const frames = Object.entries(an.scrollFrames || {}).map(([k, v]) => `${k}px p95 ${v.p95} ms`).join(', ');
  line(`  Animations: GSAP ${an.libs?.gsap || (an.libs?.scrollTrigger ? 'yes' : 'not detected')}, Lenis ${an.libs?.lenis ? 'yes' : 'no'}, Three ${an.libs?.three || 'no'}, reduced-motion rules ${an.reducedMotionRules ?? 0}${frames ? `, scroll frames ${frames}` : ''}`);
  if (report.fingerprint) {
    const np = (report.fingerprint.nearestPresets || []).map((p) => `${p.id} ${p.similarity}`).join(', ');
    line(`\nFingerprint: h1 ${report.fingerprint.h1Px}px ${report.fingerprint.h1Align || ''}, palette ${report.fingerprint.palette.join(' ')}, radius ${report.fingerprint.cornerRadius}${np ? ` | nearest presets: ${np}` : ''}`);
  }
  if (report.evidence) line(`\nEvidence: ${report.evidence.files.length} image(s) in ${report.evidence.dir}`);
  if (report.warnings.length) {
    line('\nWarnings:');
    for (const x of report.warnings) line(`  - ${x}`);
  }
  line('');
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
    if (/^https?:/i.test(opts.url)) {
      await validateTargetUrl(opts.url);
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(2);
  }

  let chrome;
  let cdp;
  const onSignal = () => {
    cdp?.close();
    chrome?.cleanup();
    process.exit(2);
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    chrome = await launchChrome(findChrome(opts.chromePath));
    cdp = await CDPConnection.connect(chrome.wsEndpoint);
    const ev = (width) => (opts.evidenceDir ? { dir: opts.evidenceDir, prefix: '', filmstrip: FILMSTRIP_WIDTHS.includes(width) } : null);

    const widths = [];
    for (const width of opts.widths) {
      widths.push(await runPagePass(cdp, opts.url, { width, height: DEFAULT_HEIGHT, mode: 'normal', timeoutMs: opts.timeoutMs, evidence: ev(width) }));
    }
    const reducedMotion = await runPagePass(cdp, opts.url, { width: 1440, height: DEFAULT_HEIGHT, mode: 'reduced-motion', timeoutMs: opts.timeoutMs });
    const noJs = await runPagePass(cdp, opts.url, { width: 1440, height: DEFAULT_HEIGHT, mode: 'no-js', timeoutMs: opts.timeoutMs });

    let site = null;
    let internal = [];
    if (opts.site && /^https?:/i.test(opts.url)) {
      const start = widths.find((r) => r.viewportWidth === 1440) || widths.at(-1);
      site = await siteChecks(opts.url, start, opts);
      internal = await auditInternalPages(cdp, opts, start);
    }

    const report = summarizeReport(opts, widths, reducedMotion, noJs, site, internal, loadPresets());
    if (opts.json) console.log(JSON.stringify(report, null, 2));
    else printHumanReport(report);
    process.exitCode = opts.profile === 'calibrate' ? 0 : report.hardFailCount > 0 ? 1 : 0;
  } catch (err) {
    console.error(`Audit error: ${err.message}`);
    process.exitCode = 2;
  } finally {
    cdp?.close();
    chrome?.cleanup();
  }
}

main();
