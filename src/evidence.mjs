import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_MAX_DESKTOP_FRAMES, DEFAULT_MAX_MOBILE_FRAMES } from './constants.mjs';

function hashFile(absPath) {
  return crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex');
}

function naturalSort(a, b) {
  return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
}

export function inspectEvidenceDir(dir, audit = null) {
  if (!dir || !fs.existsSync(dir)) {
    return {
      dir,
      exists: false,
      audit,
      files: {
        w1440Top: null,
        w390Top: null,
        w1440Scroll: [],
        w390Scroll: [],
        otherTops: [],
        all: [],
      },
    };
  }

  const entries = fs.readdirSync(dir).sort(naturalSort);
  const imageFiles = entries.filter((f) => /\.(jpe?g|png|webp)$/i.test(f));

  const w1440Top = imageFiles.find((f) => /^w1440-top\./i.test(f)) || null;
  const w390Top = imageFiles.find((f) => /^w390-top\./i.test(f)) || null;
  const w1440Scroll = imageFiles.filter((f) => /^w1440-scroll-\d+\./i.test(f)).sort(naturalSort);
  const w390Scroll = imageFiles.filter((f) => /^w390-scroll-\d+\./i.test(f)).sort(naturalSort);
  const otherTops = imageFiles
    .filter((f) => /^w\d+-top\./i.test(f) && f !== w1440Top && f !== w390Top)
    .sort(naturalSort);

  return {
    dir,
    exists: true,
    audit,
    files: {
      w1440Top,
      w390Top,
      w1440Scroll,
      w390Scroll,
      otherTops,
      all: imageFiles,
    },
  };
}

/**
 * Evenly sample up to `maxCount` items from an ordered array, preserving first and last elements.
 */
export function sampleEvenly(arr, maxCount) {
  if (!Array.isArray(arr) || arr.length === 0 || maxCount <= 0) return [];
  if (arr.length <= maxCount) return [...arr];
  if (maxCount === 1) return [arr[0]];
  const indices = new Set();
  for (let i = 0; i < maxCount; i++) {
    const idx = Math.round((i * (arr.length - 1)) / (maxCount - 1));
    indices.add(idx);
  }
  return [...indices].sort((a, b) => a - b).map((idx) => arr[idx]);
}

export function selectEvidenceImages(
  evidence,
  {
    maxDesktopFrames = DEFAULT_MAX_DESKTOP_FRAMES,
    maxMobileFrames = DEFAULT_MAX_MOBILE_FRAMES,
  } = {}
) {
  const selected = [];
  const pushFile = (filename, role, label, width) => {
    if (!filename) return;
    const absPath = path.join(evidence.dir, filename);
    if (!fs.existsSync(absPath)) return;
    const stat = fs.statSync(absPath);
    selected.push({ filename, absPath, role, label, width, bytes: stat.size });
  };

  pushFile(evidence.files.w1440Top, 'desktop_top', `${evidence.files.w1440Top}: Desktop 1440px first screen`, 1440);
  pushFile(evidence.files.w390Top, 'mobile_top', `${evidence.files.w390Top}: Mobile 390px first screen`, 390);

  if (selected.length === 0 && evidence.files.otherTops?.length) {
    for (const filename of evidence.files.otherTops.slice(0, 4)) {
      const m = filename.match(/^w(\d+)-top\./i);
      const width = m ? Number.parseInt(m[1], 10) : 1440;
      pushFile(filename, width < 768 ? 'mobile_top' : 'desktop_top', `${filename}: Viewport ${width}px first screen`, width);
    }
  }

  const seenDesktopHashes = new Set();
  const seenMobileHashes = new Set();

  const recordHash = (filename, set) => {
    if (!filename) return;
    const absPath = path.join(evidence.dir, filename);
    if (!fs.existsSync(absPath)) return;
    set.add(hashFile(absPath));
  };

  recordHash(evidence.files.w1440Top, seenDesktopHashes);
  recordHash(evidence.files.w390Top, seenMobileHashes);

  const dedupeFrames = (filenames, seenSet) => {
    const unique = [];
    for (const filename of filenames) {
      const absPath = path.join(evidence.dir, filename);
      if (!fs.existsSync(absPath)) continue;
      const digest = hashFile(absPath);
      if (seenSet.has(digest)) continue;
      seenSet.add(digest);
      unique.push(filename);
    }
    return unique;
  };

  const dScroll = evidence.files.w1440Scroll || [];
  const uniqueDesktopScroll = dedupeFrames(dScroll, seenDesktopHashes);
  const sampledDesktop = sampleEvenly(uniqueDesktopScroll, maxDesktopFrames);
  for (const filename of sampledDesktop) {
    const pos = dScroll.indexOf(filename) + 1;
    pushFile(
      filename,
      'desktop_scroll',
      `${filename}: Desktop 1440px scroll frame ${pos}/${dScroll.length}`,
      1440
    );
  }

  const mScroll = evidence.files.w390Scroll || [];
  const uniqueMobileScroll = dedupeFrames(mScroll, seenMobileHashes);
  const sampledMobile = sampleEvenly(uniqueMobileScroll, maxMobileFrames);
  for (const filename of sampledMobile) {
    const pos = mScroll.indexOf(filename) + 1;
    pushFile(
      filename,
      'mobile_scroll',
      `${filename}: Mobile 390px scroll frame ${pos}/${mScroll.length}`,
      390
    );
  }

  return selected;
}

export function encodeImageAsDataUrl(absPath) {
  const ext = path.extname(absPath).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  const b64 = fs.readFileSync(absPath).toString('base64');
  return `data:${mime};base64,${b64}`;
}

/**
 * Compact, token-efficient extract of audit.mjs JSON output for Brandon Critic prompts.
 */
export function summarizeAuditForPrompt(audit, { redactUrl = true } = {}) {
  if (!audit || typeof audit !== 'object') return null;

  const sanitizeUrlText = (str) => {
    if (!redactUrl || typeof str !== 'string') return str;
    if (!audit.url) return str;
    try {
      const u = new URL(audit.url);
      const host = u.hostname.replace(/^www\./, '');
      return str
        .replaceAll(audit.url, '[TARGET_URL]')
        .replaceAll(u.origin, '[TARGET_ORIGIN]')
        .replaceAll(u.hostname, '[TARGET_HOST]')
        .replaceAll(host, '[TARGET_HOST]');
    } catch {
      return str;
    }
  };

  const widthsSummary = (audit.widths || []).map((w) => ({
    viewportWidth: w.viewportWidth,
    layoutWidth: w.layoutWidth ?? null,
    httpStatus: w.httpStatus ?? null,
    captureIntegrity: w.captureIntegrity || null,
    error: w.error || null,
    overflowX: w.overflowX ?? null,
    visibleTextChars: w.visibleTextChars ?? null,
    h1ToBodyRatio: w.h1ToBodyRatio ?? null,
    brokenImagesCount: Array.isArray(w.brokenConfirmed) ? w.brokenConfirmed.length : null,
    pendingImagesCount: Array.isArray(w.pendingImages) ? w.pendingImages.length : null,
    contrastChecked: w.contrastChecked ?? null,
    contrastFailuresCount: Array.isArray(w.contrastFailures) ? w.contrastFailures.length : null,
    contrastSkippedMedia: w.contrastSkippedMedia ?? null,
    consoleErrorsCount: Array.isArray(w.consoleErrors) ? w.consoleErrors.length : null,
    pageErrorsCount: Array.isArray(w.pageErrors) ? w.pageErrors.length : null,
    perf: w.perf || null,
    collisionsCount: w.collisions?.count ?? null,
    choreography: w.choreography
      ? {
          wordsPerViewport: w.choreography.wordsPerViewport ?? null,
          themeFlipsPer10kPx: w.choreography.themeFlipsPer10kPx ?? null,
          stickyStages: w.choreography.stickyStages ?? null,
          displayToBodyRatio: w.choreography.displayToBodyRatio ?? null,
        }
      : null,
  }));

  const dev = audit.dev ? structuredClone(audit.dev) : null;
  if (dev?.semantics?.canonical && redactUrl) dev.semantics.canonical = true;
  if (dev?.semantics?.ogImage && redactUrl) dev.semantics.ogImage = '[present]';
  if (dev?.markup?.consoleErrorSample && redactUrl) {
    dev.markup.consoleErrorSample = dev.markup.consoleErrorSample.map(sanitizeUrlText);
  }
  if (dev?.wpo?.network?.thirdPartyHosts && Array.isArray(dev.wpo.network.thirdPartyHosts)) {
    dev.wpo.network.thirdPartyHosts = dev.wpo.network.thirdPartyHosts.slice(0, 12);
  }

  return {
    url: redactUrl ? '[REDACTED]' : audit.url,
    profile: audit.profile,
    scope: audit.scope,
    status: audit.status,
    captureStatus: audit.captureStatus || 'ok',
    captureIssues: (audit.captureIssues || []).map(sanitizeUrlText),
    scoreCap: audit.scoreCap,
    hardFailCount: audit.hardFailCount,
    gates: (audit.gates || []).slice(0, 20).map((g) => ({
      scope: g.scope,
      id: g.id,
      message: sanitizeUrlText(g.message),
    })),
    defects: (audit.defects || []).slice(0, 30).map((d) => ({
      criterion: d.criterion,
      message: sanitizeUrlText(d.message),
    })),
    warnings: audit.warnings || [],
    pendingAssetCount: audit.pendingAssetCount ?? 0,
    docLang: audit.docLang || '',
    h1ToBodyRatioDesktop: audit.h1ToBodyRatioDesktop ?? 0,
    hasSkipLink: audit.hasSkipLink ?? false,
    loadedFonts: (audit.loadedFonts || []).slice(0, 15),
    unloadedWebFonts: (audit.unloadedWebFonts || []).slice(0, 10),
    dev,
    fingerprint: audit.fingerprint || null,
    widths: widthsSummary,
    reducedMotion: audit.reducedMotion
      ? {
          error: audit.reducedMotion.error || null,
          visibleTextChars: audit.reducedMotion.visibleTextChars ?? null,
          infiniteAnimations: audit.reducedMotion.infiniteAnimations ?? null,
        }
      : null,
    noJs: audit.noJs
      ? {
          error: audit.noJs.error || null,
          visibleTextChars: audit.noJs.visibleTextChars ?? null,
        }
      : null,
  };
}
