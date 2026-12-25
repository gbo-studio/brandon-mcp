import fs from 'node:fs';
import path from 'node:path';
import { AUTO_DISCOVER_RULE_PATHS, MAX_RULES_CHARS } from './constants.mjs';
import { formatPublicPath } from './paths.mjs';
import {
  assertNotSymlink,
  atomicWriteFileSync,
  resolveConfinedPath,
} from './security.mjs';

export const BRANDON_POLICY_TEMPLATE = `# Brandon Policy & Exceptions

Layered on top of \`DESIGN.md\`. Keep visual tokens, typography, and colors in \`DESIGN.md\`; use this file for hard enforcement rules, viewport/page scopes, and approved art-direction exceptions.

## Enforcement Levels
- **MUST** / **NEVER**: critical blockers that fail \`brandon_audit\`.
- **PREFER** / **AVOID**: major or minor visual recommendations.
- **ALLOW:** / **EXCEPTION:** deliberate art-direction choices Brandon should not penalize.

## Enforcement Rules
- **MUST:** Keep every primary CTA locked to the accent token defined in \`DESIGN.md\`.
- **MUST:** Eliminate horizontal overflow and text clipping at 1440px and 390px.
- **NEVER:** Ship placeholder copy, broken images, or generic stock photography in hero slots.
- **AVOID:** Unstyled SaaS card grids or competing accents outside the \`DESIGN.md\` palette.

## Intentional Exceptions
<!-- Sign off deliberate visual choices so Brandon treats them as authored craft. -->
<!-- Example: **ALLOW:** Monochrome ASCII canvas backdrop behind the hero headline. -->
<!-- Example: **EXCEPTION:** Dense technical table on /benchmark may use 12px tabular mono. -->
`;

export const BRANDON_RULES_TEMPLATE = `# Brandon Design & Brand Rules

This file defines the brand and design-system contract enforced by \`brandon_audit\`.
Replace bracketed tokens with your product values before shipping. Compatible with both \`brandon.md\` and \`DESIGN.md\` specs.

## Enforcement Levels
- **MUST**, **NEVER**, **Do not**, and **Don't** rules enforce **critical** blockers (failing the verdict).
- **PREFER** and **AVOID** rules report **major** or **minor** findings.
- **Viewport scope:** Prefix rules with \`Desktop only (1440px):\` or \`Mobile only (390px):\` to restrict checks to matching frames.
- **Page-type scope:** Prefix with \`Only for: <page-type>\` (e.g. \`Only for: pricing pages\`) so rules run only on matching templates.
- **Intentional Exceptions (\`ALLOW:\` / \`EXCEPTION:\`):** Sign off deliberate art-direction choices (e.g. ambient ASCII mark or live product demo) so Brandon never penalizes approved craft.
- **Unknown:** Any token or behavior marked \`Unknown\` is treated as unspecified and never flagged.

## 1. Essentials
1. **Opening stage:** Make sender, offer, and primary CTA unmistakable within 5s at 1440px and 390px, anchored by one real visual.
2. **Type contrast:** Pair confident display scale with calm body copy; keep H1/body >= 2.5x and 3-4 roles per viewport (never > 5 sizes).
3. **Grid & rail frame:** Anchor every band to a consistent container rail with deliberate negative space over edge-to-edge boxes.
4. **Signature focal:** Give each screen one clear focal point (real UI, product artifact, or display type) without competing widgets.
5. **Contrast chapter:** Include at least one deliberate tonal shift (dark or tinted technical chapter) to pace the narrative.
6. **Single primary CTA accent:** Reserve one chromatic accent for primary CTAs and active states; keep chrome neutral.

## 2. Color System

| Semantic Token | Value | Role | Usage |
| --- | --- | --- | --- |
| \`--bg-canvas\` | \`#FAF9F6\` | Primary canvas | Page background and open editorial bands |
| \`--bg-surface\` | \`#FFFFFF\` | Raised surface | Cards, tables, forms, interactive panels |
| \`--bg-contrast\` | \`#141413\` | Contrast chapter | Dark technical band, code showcase, or footer |
| \`--ink-primary\` | \`#141413\` | Primary ink | Headings, body copy, primary icons on light canvas |
| \`--ink-muted\` | \`#5C5B57\` | Secondary ink | Captions, metadata, helper copy (AA compliant) |
| \`--border-hairline\` | \`rgba(20, 20, 19, 0.12)\` | Structural hairline | 1px dividers, table rules, flat card outlines |
| \`--accent-primary\` | \`#D9532F\` | Primary CTA accent | Primary action buttons and single focal indicator |

- **MUST:** Meet WCAG AA contrast (>= 4.5:1 body text, >= 3:1 large text and UI controls) on both light and contrast chapters.
- **MUST:** Keep filled primary CTAs locked to \`--accent-primary\` (one primary CTA accent sitewide).
- **NEVER:** Introduce off-brand neon hues, purple-to-cyan SaaS gradients, or 3+ competing chromatic CTA fill colors.

## 3. Typography Recipes

| Recipe | Font | Weight | Size (Desktop / Mobile) | Line-Height | Tracking | Use |
| --- | --- | --- | --- | --- | --- | --- |
| Display H1 | \`[Display Font]\` | 600 | 56px / 36px | 1.05 | -0.03em | Hero headline (1-2 lines, max 3) |
| Section H2 | \`[Display Font]\` | 600 | 36px / 28px | 1.15 | -0.02em | Chapter headings |
| Card H3 / Lead | \`[Body Font]\` | 600 | 20px / 18px | 1.35 | -0.01em | Card titles and section leads |
| Body | \`[Body Font]\` | 400 | 16px / 16px | 1.55 | 0 | Paragraphs, lists, documentation |
| Caption / Label | \`[Body Font]\` | 500 | 13px / 13px | 1.4 | 0.01em | Metadata, table headers, nav links |
| Mono / Tabular | \`[Mono Font]\` | 500 | 13px / 12px | 1.4 | 0 | Code snippets, CLI commands, metrics |

- **MUST:** Load declared webfonts cleanly with zero silent fallback to generic system fonts.
- **MUST:** Keep the desktop H1 to 1-2 rendered lines (max 3) and each 900px viewport band to <= 5 distinct font sizes.
- **AVOID:** Centered multi-paragraph body copy, orphan single-word headline lines, mixed regular+italic serif clichés, or mobile body < 15px.

## 4. Layout, Surfaces & Elevation
- **Container & rail:** Max width \`1280px\`; horizontal padding \`48px\` on desktop (1440px), \`24px\` on mobile (390px).
- **Spacing scale:** 4px base rhythm (\`8, 12, 16, 24, 32, 48, 64, 96, 128px\`).
- **Surface levels:**
  - \`Level 0 (Canvas)\`: \`--bg-canvas\`, no shadow, open section flow.
  - \`Level 1 (Raised)\`: \`--bg-surface\` + \`1px solid var(--border-hairline)\`, shadow max \`0 1px 2px rgba(20, 20, 19, 0.05)\`.
  - \`Level 2 (Contrast Chapter)\`: \`--bg-contrast\` with light ink tokens for technical proof or closing band.
  - \`Level 3 (Overlay)\`: Modal/popover with \`0 16px 40px rgba(20, 20, 19, 0.14)\` ambient elevation.
- **Concentric radius:** \`outerRadius = innerRadius + innerPadding\` (e.g. \`12px\` outer panel wrapping \`4px\` inner controls with \`8px\` padding).
- **MUST:** Eliminate all horizontal overflow (including clipped overflow) at 1440px and 390px.
- **MUST:** Keep top header navigation to <= 5 destinations plus 1 primary CTA, with interactive targets >= 24x24px (prefer 44x44px mobile) and visible keyboard focus rings.

## 5. Section Recipes

### Hero Stage
- **Observed:** High-contrast headline and value statement anchored above a real product frame or editorial visual.
- **Transfer:** Lead with one unmistakable claim, one primary CTA plus optional low-emphasis secondary link, and zero decorative clutter above the fold.
- **Build:** Single-column or asymmetric 7/5 layout on the 1280px rail; H1 in 1-2 lines; real product screenshot, live widget, or curated photography.
- **Avoid:** Cramped 50/50 split heroes, monospace compliance strips (\`SOC 2 | GDPR\`) under CTAs, or decorative eyebrow pills above H1.

### Proof / Product Stage
- **Observed:** Dedicated partner logo strip and real product mechanics shown at readable scale.
- **Transfer:** Prove capability with authentic screenshots, before/after evidence, or concrete workflow steps rather than abstract feature cards.
- **Build:** Balanced logo row (2, 4, or 5+ real monochrome marks) followed by a full-width or annotated real UI frame with 2-3 tight callouts.
- **Avoid:** Hand-drawn inline SVG fake dashboards, plastic AI stock photos, or generic 3-column icon-card grids repeated across sections.

### Technical Chapter
- **Observed:** High-contrast \`Level 2\` chapter showing real architecture, CLI output, code, or API schema.
- **Transfer:** Earn developer or B2B trust by showing exact inputs, outputs, and constraints in monospace with generous breathing room.
- **Build:** Contrast band (\`--bg-contrast\`) with structured two-pane spec/code view, tabular metrics, and copy-to-clipboard labels.
- **Avoid:** Repeating identical left-H2 / right-paragraph split headers across sections or coloring every stat with a different accent hue.

### Closing CTA
- **Observed:** Focused final decision band summarizing the concrete next step without repeating the full nav tree.
- **Transfer:** Convert bottom-of-page readers with one clear outcome and low-friction entry point.
- **Build:** Short headline, one-line scope note, and the single \`--accent-primary\` CTA matching the hero action.
- **Avoid:** Multi-column marketing walls, fake urgency timers, or competing primary buttons.
- **Only for: pricing pages:** Display billing cadence toggle, 2-4 aligned tiers, and exact included limits in a scannable comparison grid.

## 6. Forbidden AI-Slop & Hard Do's and Don'ts
- **NEVER:** Ship placeholder copy (Lorem ipsum, TODO, TBD), \`href="#"\` dead links, or leaked template tokens (\`{{...}}\`, \`[PLACEHOLDER]\`, \`[object Object]\`, \`undefined\`, \`NaN\`).
- **NEVER:** Fabricate product dashboards or UI screenshots using hand-drawn inline \`<svg>\` mockups.
- **NEVER:** Use decorative pulsing green status dots, glowing gradient borders, gradient-clipped headings, or decorative emojis in headings, nav, or buttons.
- **NEVER:** Display fabricated testimonials, invented logos, or unattributed vanity metrics (\`10,000+ teams\`, \`99.99% uptime\`) without a visible source cue.
- **Do not:** Repeat identical left-H2 / right-paragraph AI split headers across 2+ sections.
- **Do not:** Stack heavy blurred drop shadows on flat editorial cards.

## 7. Copy Voice & Proof
- **Voice:** Direct, concrete, calm. Short sentences grounded in real product mechanics and verifiable numbers.
- **MUST:** Write specific CTA labels naming the concrete outcome (e.g. "Install CLI", "Book a technical demo", never "Learn More" or "Get Started Now").
- **NEVER:** Use filler hype buzzwords ("revolutionize", "elevate", "seamless", "unlock the power of", "next-generation", "supercharge") or exclamation-mark headlines.

## 8. Motion, Responsive & Unknown
- **MUST:** Respect \`@media (prefers-reduced-motion: reduce)\` so hero and reveal blocks render immediately at \`opacity: 1\`.
- **Desktop only (1440px):** Display top navigation links inline on one row without wrapping.
- **Mobile only (390px):** Collapse navigation into a clean drawer/menu toggle and stack multi-column grids into one column with zero clipping.
- **Unknown:** Dark-mode theme toggle tokens, print stylesheets, and third-party checkout embeds are \`Unknown\` (do not flag until defined).

## 9. Intentional Exceptions
Sign off deliberate art-direction choices here so Brandon never flags them as brand violations or template/slop patterns (hard launch gates like broken images, JS errors, overflow, and unreadable body text still apply).

- **ALLOW:** [Optional: Deliberate decorative brand motif, ambient canvas/ASCII texture, or stylistic choice.]
- **EXCEPTION:** [Optional: Intentional interactive demo frame, showcase layout, or deliberate visual deviation.]
`;

const TIER1_HEADING_RE =
  /\b(enforcement|do['’]?s?\s*(?:and|&|\/)\s*don['’]?t'?s?|do\s+not|don['’]t'?s?|forbidden|avoid|rules?|overview|essentials|exceptions?|sign-?offs?|allow(?:list|ed)?)\b/i;
const TIER2_HEADING_RE = /\b(colors?|palette|typography|writing|copy|voice)\b/i;

function classifySectionPriority(section) {
  if (section.isPreamble) return 0;
  if (TIER1_HEADING_RE.test(section.title)) return 1;
  if (TIER2_HEADING_RE.test(section.title)) return 2;
  return 3;
}

function parseTopLevelSections(text) {
  const lines = text.split(/\r?\n/);
  const sections = [];
  let current = { title: 'Preamble', isPreamble: true, lines: [], index: 0 };
  let inFence = false;
  let fenceChar = null;

  for (const line of lines) {
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const ch = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceChar = ch;
      } else if (ch === fenceChar) {
        inFence = false;
        fenceChar = null;
      }
    }

    if (!inFence) {
      const h2Match = line.match(/^##\s+(.+?)\s*#*$/);
      if (h2Match) {
        const body = current.lines.join('\n').trim();
        if (body) {
          sections.push({
            title: current.title,
            isPreamble: current.isPreamble,
            text: body,
            index: sections.length,
          });
        }
        current = {
          title: h2Match[1].trim(),
          isPreamble: false,
          lines: [line],
          index: sections.length,
        };
        continue;
      }
    }
    current.lines.push(line);
  }

  const tail = current.lines.join('\n').trim();
  if (tail) {
    sections.push({
      title: current.title,
      isPreamble: current.isPreamble,
      text: tail,
      index: sections.length,
    });
  }
  return sections;
}

function trimSectionToBudget(text, budget) {
  if (text.length <= budget) return text;
  const marker = '\n[...section trimmed]';
  if (budget <= marker.length + 20) return text.slice(0, Math.max(0, budget));
  const sliceLen = budget - marker.length;
  const rawSlice = text.slice(0, sliceLen);
  const lastNewline = rawSlice.lastIndexOf('\n');
  const cut = lastNewline > sliceLen * 0.6 ? rawSlice.slice(0, lastNewline) : rawSlice;
  return `${cut.trimEnd()}${marker}`;
}

function allocateWaterFill(items, budget) {
  if (items.length === 0 || budget <= 0) return new Map();
  const sepTotal = Math.max(0, items.length - 1) * 2;
  const usable = Math.max(0, budget - sepTotal);
  const totalLen = items.reduce((sum, s) => sum + s.text.length, 0);
  const out = new Map();

  if (totalLen <= usable) {
    for (const s of items) out.set(s.index, s.text);
    return out;
  }

  let remaining = usable;
  const pending = [...items].sort((a, b) => a.text.length - b.text.length);
  for (let i = 0; i < pending.length; i++) {
    const share = Math.floor(remaining / (pending.length - i));
    const sec = pending[i];
    if (sec.text.length <= share) {
      out.set(sec.index, sec.text);
      remaining -= sec.text.length;
    } else {
      const trimmed = trimSectionToBudget(sec.text, share);
      out.set(sec.index, trimmed);
      remaining -= trimmed.length;
    }
  }
  return out;
}

/**
 * Smart section-aware truncation for large brandon.md / DESIGN.md specs.
 * Preserves preamble and high-priority enforcement sections (Overview/Essentials,
 * Do's and Don'ts, Enforcement, Forbidden, Avoid, Rules, Colors, Typography, Writing)
 * before filling remaining character budget with other sections in document order.
 */
export function truncateRulesSmart(raw, maxChars = MAX_RULES_CHARS) {
  const text = String(raw || '').trim();
  const limit = Number.isFinite(Number(maxChars)) && Number(maxChars) > 0
    ? Math.floor(Number(maxChars))
    : MAX_RULES_CHARS;

  if (text.length <= limit) {
    return {
      content: text,
      truncated: false,
      preservedSections: [],
      omittedSections: [],
    };
  }

  const sections = parseTopLevelSections(text);
  const hasH2 = sections.some((s) => !s.isPreamble);
  if (!hasH2) {
    const note = `\n\n[Truncated at ${limit} characters from ${text.length}; no top-level ## sections found]`;
    const sliceBudget = Math.max(0, limit - note.length);
    return {
      content: `${text.slice(0, sliceBudget).trimEnd()}${note}`,
      truncated: true,
      preservedSections: ['Preamble'],
      omittedSections: [],
    };
  }

  const buildNote = (preserved, omitted) => {
    const pList = preserved.length > 0 ? preserved.join(', ') : 'none';
    const oPart = omitted.length > 0 ? ` Omitted sections: ${omitted.join(', ')}.` : '';
    return `\n\n[Truncated at ${limit} characters from ${text.length} using section-priority preservation. Preserved sections: ${pList}.${oPart}]`;
  };

  // Reserve conservative space for the truncation footer note
  const estimatedNoteLen = Math.min(
    Math.floor(limit * 0.2),
    buildNote(
      sections.map((s) => s.title),
      sections.map((s) => s.title)
    ).length + 16
  );
  let remainingBudget = Math.max(200, limit - estimatedNoteLen);

  const selectedTexts = new Map();
  const byTier = [0, 1, 2, 3].map((tier) =>
    sections.filter((s) => classifySectionPriority(s) === tier)
  );

  // Tiers 0, 1, 2 are high-priority sections: fit whole if possible, otherwise water-fill so none are dropped
  for (const tier of [0, 1, 2]) {
    const group = byTier[tier];
    if (group.length === 0 || remainingBudget <= 0) continue;
    const sepBefore = selectedTexts.size > 0 ? 2 : 0;
    const avail = Math.max(0, remainingBudget - sepBefore);
    const allocated = allocateWaterFill(group, avail);
    let used = 0;
    for (const [idx, val] of allocated.entries()) {
      if (!val) continue;
      selectedTexts.set(idx, val);
      used += val.length;
    }
    if (allocated.size > 0) {
      used += sepBefore + Math.max(0, allocated.size - 1) * 2;
      remainingBudget = Math.max(0, remainingBudget - used);
    }
  }

  // Tier 3 (other sections): greedily include whole sections in document order
  for (const sec of byTier[3]) {
    const cost = (selectedTexts.size > 0 ? 2 : 0) + sec.text.length;
    if (cost <= remainingBudget) {
      selectedTexts.set(sec.index, sec.text);
      remainingBudget -= cost;
    }
  }

  const orderedSelected = sections.filter((s) => selectedTexts.has(s.index));
  const orderedOmitted = sections.filter((s) => !selectedTexts.has(s.index));
  const preservedSections = orderedSelected.map((s) => s.title);
  const omittedSections = orderedOmitted.map((s) => s.title);

  let body = orderedSelected.map((s) => selectedTexts.get(s.index)).join('\n\n');
  const note = buildNote(preservedSections, omittedSections);

  if (body.length + note.length > limit && limit > note.length) {
    body = body.slice(0, limit - note.length).trimEnd();
  }

  return {
    content: `${body}${note}`,
    truncated: true,
    preservedSections,
    omittedSections,
  };
}

export const SUPPORTED_INIT_MODES = ['auto', 'policy', 'full'];

export function normalizeInitMode(mode) {
  if (mode === undefined || mode === null || String(mode).trim() === '') return 'auto';
  const normalized = String(mode).trim().toLowerCase();
  if (!SUPPORTED_INIT_MODES.includes(normalized)) {
    throw new Error(
      `Unsupported init mode "${mode}". Use one of: ${SUPPORTED_INIT_MODES.join(', ')}.`
    );
  }
  return normalized;
}

/**
 * Scaffolds a starter `brandon.md` file in `dir`.
 * When `mode` is `'auto'` (default) and `DESIGN.md` already exists in `dir`,
 * scaffolds the compact policy & exceptions layer (`BRANDON_POLICY_TEMPLATE`)
 * so visual tokens stay in `DESIGN.md` without duplication.
 * Refuses to overwrite an existing file unless `overwrite: true`.
 */
export function initRules({
  dir = process.cwd(),
  overwrite = false,
  cwd = process.cwd(),
  mode = 'auto',
  workspaceRoot = null,
} = {}) {
  const resolvedMode = normalizeInitMode(mode);
  const targetDir = workspaceRoot
    ? resolveConfinedPath(String(dir || workspaceRoot), {
        rootDir: workspaceRoot,
        baseDir: workspaceRoot,
        label: 'dir',
      })
    : path.resolve(String(dir || process.cwd()));
  assertNotSymlink(targetDir, 'target directory');
  fs.mkdirSync(targetDir, { recursive: true });
  const targetPath = path.join(targetDir, 'brandon.md');
  assertNotSymlink(targetPath, 'brandon.md');
  const publicPath = formatPublicPath(targetPath, { cwd });
  const existed = fs.existsSync(targetPath);

  if (existed && !overwrite) {
    const err = new Error(
      `brandon.md already exists at ${publicPath}. Pass overwrite: true (or --overwrite) to replace it.`
    );
    err.code = 'EEXIST';
    throw err;
  }

  const designMdPath = path.join(targetDir, 'DESIGN.md');
  let hasDesignMd = false;
  try {
    const lstat = fs.lstatSync(designMdPath);
    hasDesignMd = lstat.isFile() && !lstat.isSymbolicLink();
  } catch {
    hasDesignMd = false;
  }
  const usePolicy = resolvedMode === 'policy' || (resolvedMode === 'auto' && hasDesignMd);
  const template = usePolicy ? BRANDON_POLICY_TEMPLATE : BRANDON_RULES_TEMPLATE;

  atomicWriteFileSync(targetPath, template);
  return {
    created: true,
    path: publicPath,
    overwritten: existed,
    mode: usePolicy ? 'policy' : 'full',
    template: usePolicy ? 'policy' : 'full',
    design_md_detected: hasDesignMd,
    paired_with: hasDesignMd ? formatPublicPath(designMdPath, { cwd }) : null,
    bytes: Buffer.byteLength(template, 'utf8'),
    next_step: usePolicy
      ? 'DESIGN.md detected — brandon.md was created as a compact enforcement & exception layer on top of it. Edit MUST/NEVER/ALLOW rules, then run npx getbrandon audit <url>.'
      : 'Replace the bracketed tokens in brandon.md with your brand palette, fonts, and component rules, then run brandon_audit.',
  };
}

function readRulesFile(resolvedPath, source, displayLabel) {
  const raw = fs.readFileSync(resolvedPath, 'utf8').trim();
  if (!raw) {
    return {
      active: false,
      source: 'none',
      path: null,
      filename: null,
      files: [],
      paths: [],
      layered: false,
      content: '',
      truncated: false,
      preservedSections: [],
    };
  }
  const { content, truncated, preservedSections } = truncateRulesSmart(raw, MAX_RULES_CHARS);

  return {
    active: true,
    source,
    path: resolvedPath,
    filename: displayLabel,
    files: [displayLabel],
    paths: [resolvedPath],
    layered: false,
    content,
    truncated,
    preservedSections,
  };
}

/**
 * Loads explicit `rulesPath` or auto-discovers `./brandon.md`, `./.brandon/rules.md`,
 * and `./DESIGN.md` relative to `cwd`.
 *
 * Layering behavior: when BOTH a policy file (`brandon.md` or `.brandon/rules.md`)
 * AND `DESIGN.md` exist in `cwd`, Brandon loads both together — design system tokens
 * from `DESIGN.md` plus enforcement rules and intentional exceptions from the policy
 * file — while keeping `filename` and `path` pointing to the primary policy file.
 */
function isSafeRegularRulesFile(filePath, baseDir) {
  try {
    // Reject symlinks on the file itself and any intermediate directory inside baseDir
    const rel = path.relative(baseDir, filePath);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return false;
    const parts = rel.split(path.sep);
    let cursor = baseDir;
    for (let i = 0; i < parts.length; i++) {
      cursor = path.join(cursor, parts[i]);
      const st = fs.lstatSync(cursor);
      if (st.isSymbolicLink()) return false;
      if (i === parts.length - 1) return st.isFile();
      if (!st.isDirectory()) return false;
    }
    return false;
  } catch {
    return false;
  }
}

export function discoverBrandRules({
  rulesPath = null,
  cwd = process.cwd(),
  workspaceRoot = null,
  requireExtensions = null,
} = {}) {
  const baseDir = workspaceRoot
    ? resolveConfinedPath(String(cwd || workspaceRoot), {
        rootDir: workspaceRoot,
        baseDir: workspaceRoot,
        label: 'cwd',
      })
    : path.resolve(String(cwd || process.cwd()));

  if (rulesPath && String(rulesPath).trim()) {
    const rawPath = String(rulesPath).trim();
    const resolved = workspaceRoot
      ? resolveConfinedPath(rawPath, {
          rootDir: workspaceRoot,
          baseDir,
          label: 'rules_path',
          requireExtensions,
        })
      : path.isAbsolute(rawPath)
        ? path.resolve(rawPath)
        : path.resolve(baseDir, rawPath);
    assertNotSymlink(resolved, 'rules_path');
    if (!fs.existsSync(resolved) || !fs.lstatSync(resolved).isFile()) {
      throw new Error(`Brand rules file not found: ${formatPublicPath(resolved, { cwd: baseDir })}`);
    }
    return readRulesFile(resolved, 'explicit', path.basename(resolved));
  }

  // Locate primary policy file (brandon.md > .brandon/rules.md) and optional DESIGN.md
  let policy = null;
  let design = null;

  for (const rel of AUTO_DISCOVER_RULE_PATHS) {
    const candidate = path.resolve(baseDir, rel);
    if (!isSafeRegularRulesFile(candidate, baseDir)) continue;
    const raw = fs.readFileSync(candidate, 'utf8').trim();
    if (!raw) continue;

    if (rel === 'DESIGN.md') {
      if (!design) design = { rel, resolved: candidate, raw };
    } else if (!policy) {
      policy = { rel, resolved: candidate, raw };
    }
  }

  if (policy && design) {
    const combinedRaw = [
      `<!-- Enforcement Policy & Exceptions: ${policy.rel} -->`,
      policy.raw,
      '',
      `<!-- Design System Tokens & Visual Language: ${design.rel} -->`,
      design.raw,
    ].join('\n');
    const { content, truncated, preservedSections } = truncateRulesSmart(combinedRaw, MAX_RULES_CHARS);
    return {
      active: true,
      source: 'auto_discovered',
      path: policy.resolved,
      filename: policy.rel,
      files: [design.rel, policy.rel],
      paths: [design.resolved, policy.resolved],
      layered: true,
      content,
      truncated,
      preservedSections,
    };
  }

  const single = policy || design;
  if (single) {
    return readRulesFile(single.resolved, 'auto_discovered', single.rel);
  }

  return {
    active: false,
    source: 'none',
    path: null,
    filename: null,
    files: [],
    paths: [],
    layered: false,
    content: '',
    truncated: false,
    preservedSections: [],
  };
}
