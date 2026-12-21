// Deterministic zero-cost repository design scanner.
// Extracts real stack, fonts, CSS custom properties, Tailwind tokens, and palette samples
// from a local project to seed an honest DESIGN.md (marking anything undetected as Unknown).

import fs from 'node:fs';
import path from 'node:path';

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.astro',
  '.vercel',
  '.output',
  'dist',
  'build',
  'coverage',
  '.cache',
  '.turbo',
  'out',
  'vendor',
]);

const STYLE_EXTENSIONS = new Set(['.css', '.scss', '.sass', '.less', '.pcss']);
const MARKUP_EXTENSIONS = new Set(['.html', '.htm', '.astro', '.svelte', '.vue', '.jsx', '.tsx', '.js', '.ts', '.mjs', '.cjs']);
const MAX_FILES_TO_SCAN = 90;
const MAX_FILE_BYTES = 180 * 1024;
const MAX_DEPTH = 4;

const FRAMEWORK_DEPS = [
  ['next', 'Next.js'],
  ['astro', 'Astro'],
  ['nuxt', 'Nuxt'],
  ['@sveltejs/kit', 'SvelteKit'],
  ['svelte', 'Svelte'],
  ['vite', 'Vite'],
  ['react', 'React'],
  ['vue', 'Vue'],
  ['tailwindcss', 'Tailwind CSS'],
  ['gsap', 'GSAP'],
  ['lenis', 'Lenis'],
  ['three', 'Three.js'],
];

const GENERIC_FONT_NAMES = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  '-apple-system',
  'blinkmacsystemfont',
  'segoe ui',
  'roboto',
  'helvetica neue',
  'helvetica',
  'arial',
  'noto sans',
  'apple color emoji',
  'segoe ui emoji',
  'inherit',
  'initial',
  'unset',
]);

function walkProjectFiles(rootDir) {
  const results = {
    styles: [],
    configs: [],
    markup: [],
  };
  let scanned = 0;

  function visit(dir, depth) {
    if (depth > MAX_DEPTH || scanned >= MAX_FILES_TO_SCAN) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    // Sort deterministically so results are reproducible
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (scanned >= MAX_FILES_TO_SCAN) break;
      const name = entry.name;
      if (IGNORED_DIRS.has(name)) continue;
      if (name.startsWith('.') && name !== '.brandon') continue;

      const full = path.join(dir, name);
      if (entry.isDirectory()) {
        visit(full, depth + 1);
      } else if (entry.isFile()) {
        const ext = path.extname(name).toLowerCase();
        const lower = name.toLowerCase();
        if (/^tailwind\.config\.(js|cjs|mjs|ts)$/.test(lower)) {
          results.configs.push(full);
          scanned++;
        } else if (STYLE_EXTENSIONS.has(ext)) {
          results.styles.push(full);
          scanned++;
        } else if (
          MARKUP_EXTENSIONS.has(ext) &&
          (depth <= 2 ||
            /layout|app|document|head|index|page|root|main|theme|font/i.test(lower))
        ) {
          results.markup.push(full);
          scanned++;
        }
      }
    }
  }

  visit(rootDir, 0);
  return results;
}

function safeReadFile(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return '';
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
}

function cleanFontName(raw) {
  const name = String(raw || '')
    .replace(/['"]/g, '')
    .replace(/\+/g, ' ')
    .replace(/_/g, ' ')
    .trim();
  if (!name || name.length < 2 || name.length > 48) return null;
  if (name.startsWith('var(') || name.startsWith('--') || name.includes('$')) return null;
  if (GENERIC_FONT_NAMES.has(name.toLowerCase())) return null;
  return name;
}

function formatFontsourceName(pkgName) {
  const raw = pkgName
    .replace(/^@fontsource(?:-variable)?\//, '')
    .replace(/-/g, ' ')
    .trim();
  if (!raw) return null;
  return raw.replace(/\b\w/g, (c) => c.toUpperCase());
}

function isColorValue(value) {
  const v = String(value || '').trim();
  return (
    /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})\b/i.test(v) ||
    /^(?:oklch|oklab|rgb|rgba|hsl|hsla|lch|lab|color-mix)\(/i.test(v)
  );
}

function normalizeHex(hex) {
  const raw = String(hex || '').trim().toUpperCase();
  if (/^#[0-9A-F]{3}$/.test(raw)) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
  }
  return raw;
}

/**
 * Scans a repository directory and returns deterministic detected design tokens.
 */
export function scanRepoDesignTokens(dir = process.cwd()) {
  const rootDir = path.resolve(dir);
  const stack = [];
  const fontSet = new Set();
  const colorTokens = new Map(); // tokenName -> value
  const radiusTokens = new Map();
  const fontTokens = new Map();
  const hexCounts = new Map();

  // 1. package.json: stack + @fontsource packages
  const pkgPath = path.join(rootDir, 'package.json');
  let projectName = path.basename(rootDir);
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg.name && typeof pkg.name === 'string') projectName = pkg.name;
      const allDeps = {
        ...(pkg.dependencies || {}),
        ...(pkg.devDependencies || {}),
      };
      for (const [dep, label] of FRAMEWORK_DEPS) {
        if (allDeps[dep]) stack.push(label);
      }
      for (const dep of Object.keys(allDeps)) {
        if (dep.startsWith('@fontsource/') || dep.startsWith('@fontsource-variable/')) {
          const pretty = formatFontsourceName(dep);
          if (pretty) fontSet.add(pretty);
        }
      }
    } catch {
      // Ignore malformed package.json
    }
  }

  const files = walkProjectFiles(rootDir);

  function extractCssTokens(content) {
    // @font-face font-family
    for (const match of content.matchAll(/@font-face\s*\{[^}]*font-family\s*:\s*([^;}\n]+)/gi)) {
      const name = cleanFontName(match[1].split(',')[0]);
      if (name) fontSet.add(name);
    }

    // Google Fonts CSS2 @import URLs inside stylesheets
    for (const match of content.matchAll(/fonts\.googleapis\.com\/css2?\?[^"'`\s)]+/gi)) {
      for (const fam of match[0].matchAll(/family=([^:&|"'`\s)]+)/gi)) {
        const cleaned = cleanFontName(decodeURIComponent(fam[1]));
        if (cleaned) fontSet.add(cleaned);
      }
    }

    // Standard CSS font-family declarations (takes the primary quoted or named family)
    for (const match of content.matchAll(/font-family\s*:\s*([^;}\n]+)/gi)) {
      const firstFamily = cleanFontName(match[1].split(',')[0]);
      if (firstFamily) fontSet.add(firstFamily);
    }

    // CSS custom properties (--color-*, --bg-*, --font-*, --radius-*, etc.)
    for (const match of content.matchAll(/(--[a-zA-Z0-9_-]+)\s*:\s*([^;}\n]+);/g)) {
      const varName = match[1].trim();
      const varVal = match[2].trim();
      if (!varVal || varVal.includes('var(')) continue;

      if (isColorValue(varVal)) {
        if (!colorTokens.has(varName) && colorTokens.size < 16) {
          colorTokens.set(varName, varVal);
        }
      } else if (/^--(?:font|ff|type)/i.test(varName)) {
        if (!fontTokens.has(varName) && fontTokens.size < 6) {
          fontTokens.set(varName, varVal);
        }
        const firstFamily = cleanFontName(varVal.split(',')[0]);
        if (firstFamily) fontSet.add(firstFamily);
      } else if (/^--(?:radius|rad|rounded)/i.test(varName) && /\d/.test(varVal)) {
        if (!radiusTokens.has(varName) && radiusTokens.size < 6) {
          radiusTokens.set(varName, varVal);
        }
      }
    }

    // Track recurring hex colors as fallback if CSS variables are sparse
    for (const match of content.matchAll(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g)) {
      const hex = normalizeHex(match[0]);
      hexCounts.set(hex, (hexCounts.get(hex) || 0) + 1);
    }
  }

  // 2. Scan CSS / SCSS files for custom properties, @font-face, and palette hexes
  for (const stylePath of files.styles) {
    const content = safeReadFile(stylePath);
    if (!content) continue;
    extractCssTokens(content);
  }

  // 3. Scan tailwind.config.* for theme colors & fonts
  for (const cfgPath of files.configs) {
    const content = safeReadFile(cfgPath);
    if (!content) continue;
    for (const match of content.matchAll(
      /['"]?([a-zA-Z0-9_-]+)['"]?\s*:\s*['"](#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})|oklch\([^)]+\))['"]/g
    )) {
      const key = match[1];
      const val = match[2];
      if (!colorTokens.has(key) && colorTokens.size < 16) {
        colorTokens.set(key, val);
      }
    }
    const fontFamilyBlock = content.match(/fontFamily\s*:\s*\{([\s\S]{0,600}?)\}/);
    if (fontFamilyBlock) {
      for (const fm of fontFamilyBlock[1].matchAll(/['"]([^'"]+)['"]/g)) {
        const cleaned = cleanFontName(fm[1]);
        if (cleaned) fontSet.add(cleaned);
      }
    }
  }

  // 4. Scan HTML / Astro / Svelte / Vue / layout files for Google Fonts, next/font, and inline <style> blocks
  for (const markupPath of files.markup) {
    const content = safeReadFile(markupPath);
    if (!content) continue;

    // Extract CSS tokens from embedded <style>...</style> blocks (HTML, Astro, Svelte, Vue)
    for (const styleMatch of content.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
      extractCssTokens(styleMatch[1]);
    }

    // Google Fonts CSS2 URLs: family=Instrument+Serif:ital...
    for (const match of content.matchAll(/fonts\.googleapis\.com\/css2?\?[^"'`\s>]+/gi)) {
      for (const fam of match[0].matchAll(/family=([^:&|"'`\s>]+)/gi)) {
        const cleaned = cleanFontName(decodeURIComponent(fam[1]));
        if (cleaned) fontSet.add(cleaned);
      }
    }

    // next/font/google imports: import { Inter, Instrument_Serif } from 'next/font/google'
    for (const match of content.matchAll(
      /import\s*\{([^}]+)\}\s*from\s*['"]next\/font\/google['"]/g
    )) {
      for (const raw of match[1].split(',')) {
        const cleaned = cleanFontName(raw.split(/\s+as\s+/i)[0]);
        if (cleaned) fontSet.add(cleaned);
      }
    }

    // geist/font imports
    if (/from\s*['"]geist\/font/i.test(content)) {
      fontSet.add('Geist');
    }
  }

  const topHexes = [...hexCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([hex]) => hex);

  const fonts = [...fontSet].slice(0, 8);
  const colors = [...colorTokens.entries()].map(([token, value]) => ({ token, value }));
  const radii = [...radiusTokens.entries()].map(([token, value]) => ({ token, value }));

  if (stack.length === 0 && files.markup.some((f) => f.endsWith('.html'))) {
    stack.push('Static HTML');
  }

  return {
    projectName,
    stack,
    fonts,
    fontTokens: [...fontTokens.entries()].map(([token, value]) => ({ token, value })),
    colors,
    fallbackHexes: colors.length < 3 ? topHexes : [],
    radii,
    filesScanned: files.styles.length + files.configs.length + files.markup.length,
    detectedCount: colors.length + fonts.length + radii.length,
  };
}

/**
 * Generates an honest, repo-grounded DESIGN.md populated ONLY with detected tokens
 * (marking undetected categories explicitly as `Unknown` so Brandon never invents false rules).
 */
export function generateScannedDesignMd(scan) {
  const title = scan.projectName || 'Project';
  const stackLine = scan.stack.length > 0 ? scan.stack.join(' · ') : 'Unknown';

  const colorLines =
    scan.colors.length > 0
      ? scan.colors.map((c) => `| \`${c.token}\` | \`${c.value}\` | Detected in repository styles |`)
      : scan.fallbackHexes.length > 0
        ? scan.fallbackHexes.map((hex, i) => `| palette-${i + 1} | \`${hex}\` | Recurring stylesheet color |`)
        : ['| primary-surface | `Unknown` | Add your canonical background hex or OKLCH value |', '| primary-ink | `Unknown` | Add your canonical primary text color |', '| accent | `Unknown` | Add your single primary accent color |'];

  const fontLines =
    scan.fonts.length > 0
      ? scan.fonts.map((f) => `- **Detected family:** \`${f}\``)
      : ['- **Display / Body font:** `Unknown` (add your brand font families here)'];

  if (scan.fontTokens.length > 0) {
    for (const ft of scan.fontTokens.slice(0, 4)) {
      fontLines.push(`- **Token \`${ft.token}\`:** \`${ft.value}\``);
    }
  }

  const radiusLines =
    scan.radii.length > 0
      ? scan.radii.map((r) => `- \`${r.token}\`: \`${r.value}\``)
      : ['- **Radii / Spacing scale:** `Unknown`'];

  return [
    `# ${title} — DESIGN.md`,
    '',
    `> Auto-scanned by Brandon from repository files (${scan.filesScanned} source files inspected).`,
    '> Edit this file to refine your visual design system. Items marked `Unknown` are treated as unspecified (never flagged as violations).',
    '> Pair with `brandon.md` for hard `MUST`/`NEVER` audit blockers and `ALLOW:` exceptions.',
    '',
    '## 1. Stack & Aesthetic Context',
    `- **Detected stack:** ${stackLine}`,
    '- **Visual direction:** `Unknown` (describe the intended mood and reference standard in 1-2 sentences)',
    '- **Primary canvas mode:** `Unknown` (light / dark / hybrid)',
    '',
    '## 2. Color Palette & Tokens',
    '| Token | Value | Notes |',
    '| --- | --- | --- |',
    ...colorLines,
    '',
    '## 3. Typography',
    ...fontLines,
    '- **Type scale discipline:** Keep each desktop viewport to <= 5 distinct font sizes.',
    '',
    '## 4. Layout & Surface Tokens',
    ...radiusLines,
    '',
    '## 5. Do\'s and Don\'ts',
    '- **Do:** Keep hierarchy unmistakable and maintain WCAG AA contrast on every surface.',
    '- **Do not:** Ship placeholder copy, broken images, horizontal overflow, or fake inline SVG UI mockups.',
    '',
  ].join('\n');
}

/**
 * Formats a concise one-line scan summary for terminal display.
 */
export function formatScanSummary(scan) {
  const parts = [];
  if (scan.stack.length > 0) parts.push(scan.stack.slice(0, 3).join(' + '));
  if (scan.colors.length > 0) {
    parts.push(`${scan.colors.length} color token${scan.colors.length === 1 ? '' : 's'}`);
  } else if (scan.fallbackHexes.length > 0) {
    parts.push(`${scan.fallbackHexes.length} hex color${scan.fallbackHexes.length === 1 ? '' : 's'}`);
  }
  if (scan.fonts.length > 0) {
    const sample = scan.fonts.slice(0, 2).join(', ');
    parts.push(`${scan.fonts.length} font${scan.fonts.length === 1 ? '' : 's'} (${sample}${scan.fonts.length > 2 ? ', …' : ''})`);
  }
  if (parts.length === 0) return 'no explicit tokens detected (will seed clean template with Unknowns)';
  return parts.join(' · ');
}
