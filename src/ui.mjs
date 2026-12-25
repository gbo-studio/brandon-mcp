// Brandon Terminal Design System — Cobalt Blue (#1F4FFF), ASCII wave mark, generous whitespace,
// aligned metadata, pillar bars, and clean plain-text fallback for pipes / CI / NO_COLOR.

const STATIC_WAVE = '·.:-~=+*';
const DEFAULT_WIDTH = 74;

/**
 * Resolves ANSI color tokens for stdout/stderr formatting.
 * Automatically disables colors on non-TTY streams, NO_COLOR, FORCE_COLOR=0, or TERM=dumb,
 * while supporting FORCE_COLOR=1/true for intentional colorized output.
 */
export function createPalette({
  stream = process.stdout,
  env = process.env,
  forceColor = null,
} = {}) {
  const noColor =
    (env.NO_COLOR !== undefined && env.NO_COLOR !== '') ||
    env.FORCE_COLOR === '0' ||
    String(env.TERM || '').toLowerCase() === 'dumb';

  const explicitlyForced =
    forceColor === true ||
    (forceColor !== false && (env.FORCE_COLOR === '1' || env.FORCE_COLOR === 'true' || env.FORCE_COLOR === '2' || env.FORCE_COLOR === '3'));

  const enabled =
    forceColor === false
      ? false
      : !noColor && (explicitlyForced || Boolean(stream?.isTTY));

  if (!enabled) {
    return {
      enabled: false,
      cobalt: '',
      cobaltSoft: '',
      green: '',
      red: '',
      yellow: '',
      bold: '',
      dim: '',
      reset: '',
    };
  }

  const truecolor =
    /truecolor|24bit/i.test(String(env.COLORTERM || '')) || env.FORCE_COLOR === '3';

  return {
    enabled: true,
    cobalt: truecolor ? '\x1b[38;2;31;79;255m' : '\x1b[38;5;27m',
    cobaltSoft: truecolor ? '\x1b[38;2;120;152;255m' : '\x1b[38;5;75m',
    green: truecolor ? '\x1b[38;2;22;163;74m' : '\x1b[32m',
    red: truecolor ? '\x1b[38;2;220;38;38m' : '\x1b[31m',
    yellow: truecolor ? '\x1b[38;2;217;119;6m' : '\x1b[33m',
    bold: '\x1b[1m',
    dim: '\x1b[2m',
    reset: '\x1b[0m',
  };
}

export function getLayoutWidth(stream = process.stdout) {
  const cols = Number(stream?.columns);
  if (Number.isFinite(cols) && cols >= 56) {
    return Math.min(82, cols - 4);
  }
  return DEFAULT_WIDTH;
}

export function toneColor(p, tone) {
  if (tone === 'pass' || tone === 'green') return p.green;
  if (tone === 'fail' || tone === 'red') return p.red;
  if (tone === 'warn' || tone === 'yellow') return p.yellow;
  if (tone === 'cobalt' || tone === 'accent') return p.cobalt;
  if (tone === 'dim') return p.dim;
  return '';
}

/**
 * Renders the top Brandon command header bar:
 *
 *   ·.:-~=+*  brandon  ·  audit                                  PASS
 *   ─────────────────────────────────────────────────────────────────
 */
export function renderHeader({
  title,
  badge = '',
  badgeTone = 'cobalt',
  palette,
  width = DEFAULT_WIDTH,
} = {}) {
  const p = palette || createPalette();
  const leftPlain = `${STATIC_WAVE}  brandon · ${title}`;
  const badgeStr = String(badge || '');
  const innerWidth = Math.max(52, width);
  const gap = Math.max(2, innerWidth - leftPlain.length - badgeStr.length);

  const leftStyled =
    `${p.cobalt}${STATIC_WAVE}${p.reset}  ` +
    `${p.bold}brandon${p.reset} ` +
    `${p.dim}·${p.reset} ${title}`;

  const badgeStyled = badgeStr
    ? `${p.bold}${toneColor(p, badgeTone)}${badgeStr}${p.reset}`
    : '';

  const rule = `${p.dim}${'─'.repeat(innerWidth)}${p.reset}`;

  return [
    '',
    `  ${leftStyled}${' '.repeat(gap)}${badgeStyled}`,
    `  ${rule}`,
    '',
  ];
}

/**
 * Renders a subtle Cobalt-accented section heading.
 */
export function renderSectionHeading(title, meta = '', { palette } = {}) {
  const p = palette || createPalette();
  const suffix = meta ? ` ${p.dim}${meta}${p.reset}` : '';
  return `  ${p.cobalt}▪${p.reset} ${p.bold}${title}${p.reset}${suffix}`;
}

/**
 * Renders aligned key-value rows with 2-space outer margin and dim labels.
 */
export function renderMetaRows(rows, { palette, labelWidth = 13 } = {}) {
  const p = palette || createPalette();
  const filtered = rows.filter(Boolean);
  const pad = Math.max(
    labelWidth,
    ...filtered.map(([k]) => String(k).length + 2)
  );
  return filtered.map(([label, value]) => {
    const keyText = String(label).padEnd(pad);
    return `  ${p.dim}${keyText}${p.reset}${value}`;
  });
}

const ANSI_ESCAPE_RE = /\x1b\[[0-9;]*[A-Za-z]/g;
const ANSI_SGR_RE = /\x1b\[([0-9;]*)m/g;

export function stripAnsi(text) {
  return String(text || '').replace(ANSI_ESCAPE_RE, '');
}

export function visibleLength(text) {
  return stripAnsi(text).length;
}

function updateActiveAnsi(active, segment) {
  let state = active;
  for (const match of String(segment || '').matchAll(ANSI_SGR_RE)) {
    const code = match[1];
    if (code === '' || code === '0') {
      state = '';
    } else {
      state += match[0];
    }
  }
  return state;
}

/**
 * Word-wraps text cleanly to fit terminal width with uniform left indent.
 * Measures visible width (ignoring ANSI escape codes) and preserves active ANSI SGR
 * styles cleanly across wrapped line boundaries.
 */
export function wrapLines(text, { width = DEFAULT_WIDTH, indent = '  ', firstIndent = null } = {}) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const lead = firstIndent !== null ? firstIndent : indent;
  const indentWidth = visibleLength(indent);
  const leadWidth = visibleLength(lead);
  const maxContent = Math.max(28, width - indentWidth);
  const words = raw.split(/\s+/);
  const lines = [];
  let current = '';
  let currentVisible = 0;
  let activeAnsi = '';

  for (const word of words) {
    const wordVisible = visibleLength(word);
    const limit = lines.length === 0 ? Math.max(28, width - leadWidth) : maxContent;
    if (!current) {
      current = activeAnsi ? `${activeAnsi}${word}` : word;
      currentVisible = wordVisible;
      activeAnsi = updateActiveAnsi(activeAnsi, word);
    } else if (currentVisible + 1 + wordVisible <= limit) {
      current += ` ${word}`;
      currentVisible += 1 + wordVisible;
      activeAnsi = updateActiveAnsi(activeAnsi, word);
    } else {
      const prefix = lines.length === 0 ? lead : indent;
      const suffix = activeAnsi ? '\x1b[0m' : '';
      lines.push(prefix + current + suffix);
      current = activeAnsi ? `${activeAnsi}${word}` : word;
      currentVisible = wordVisible;
      activeAnsi = updateActiveAnsi(activeAnsi, word);
    }
  }
  if (current) {
    const prefix = lines.length === 0 ? lead : indent;
    lines.push(prefix + current);
  }
  return lines;
}

/**
 * Renders a 10-point Cobalt progress bar for Awwwards pillar scores.
 */
export function renderPillarBars(pillars, { palette, barWidth = 14 } = {}) {
  const p = palette || createPalette();
  const rows = [
    ['Design', pillars?.design, '40%'],
    ['Usability', pillars?.usability, '30%'],
    ['Creativity', pillars?.creativity, '20%'],
    ['Content', pillars?.content, '10%'],
  ];

  return rows.map(([name, val, weight]) => {
    const num = Number.isFinite(Number(val)) ? Number(val) : 0;
    const clamped = Math.max(0, Math.min(10, num));
    const filled = Math.round((clamped / 10) * barWidth);
    const empty = Math.max(0, barWidth - filled);
    const bar =
      `${p.cobalt}${'█'.repeat(filled)}${p.reset}` +
      `${p.dim}${'░'.repeat(empty)}${p.reset}`;
    const scoreStr = num.toFixed(2).padStart(5);
    return `    ${name.padEnd(12)} ${bar}  ${p.bold}${scoreStr}${p.reset}  ${p.dim}(${weight})${p.reset}`;
  });
}

/**
 * Renders a clean highlighted callout block (used for dry-run notice, guidance, or tips).
 */
export function renderCallout(label, body, { palette, tone = 'cobalt', width = DEFAULT_WIDTH } = {}) {
  const p = palette || createPalette();
  const bar = `${toneColor(p, tone)}│${p.reset}`;
  const wrapped = wrapLines(body, { width: width - 4, indent: '' });
  const lines = [`  ${bar} ${p.bold}${toneColor(p, tone)}${label}${p.reset}`];
  for (const w of wrapped) {
    lines.push(`  ${bar} ${w}`);
  }
  return lines;
}

/**
 * Renders an aligned Cobalt arrow list for Next Steps.
 */
export function renderNextSteps(steps, { palette } = {}) {
  const p = palette || createPalette();
  const lines = [renderSectionHeading('Next steps', '', { palette: p })];
  for (const step of steps) {
    if (typeof step === 'string') {
      lines.push(`    ${p.cobalt}→${p.reset} ${step}`);
    } else if (step && step.command) {
      const note = step.note ? `  ${p.dim}${step.note}${p.reset}` : '';
      lines.push(`    ${p.cobalt}→${p.reset} ${p.bold}${step.command}${p.reset}${note}`);
    }
  }
  return lines;
}
