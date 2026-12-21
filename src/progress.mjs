// Brandon ASCII ocean wave progress indicator for interactive CLI terminals.
// Writes strictly to stderr when attached to a TTY and never runs in --json or CI mode.

const WAVE_RAMP = '·.:-~=+*#';
const WAVE_WIDTH = 12;

export function renderWaveFrame(tick = 0, width = WAVE_WIDTH) {
  let out = '';
  const phase = tick * 0.45;
  for (let i = 0; i < width; i++) {
    const v =
      0.5 +
      0.34 * Math.sin(i * 0.58 - phase) +
      0.16 * Math.sin(i * 1.12 + phase * 0.65);
    const clamped = Math.max(0, Math.min(0.9999, v));
    out += WAVE_RAMP[Math.floor(clamped * WAVE_RAMP.length)];
  }
  return out;
}

export function formatTargetLabel(rawUrl) {
  try {
    const u = new URL(String(rawUrl));
    const pathname = u.pathname && u.pathname !== '/' ? u.pathname : '';
    const label = `${u.host}${pathname}`;
    return label.length > 36 ? `${label.slice(0, 35)}…` : label;
  } catch {
    return String(rawUrl || '').slice(0, 36);
  }
}

function getAnsiPalette(env = process.env) {
  if ((env.NO_COLOR !== undefined && env.NO_COLOR !== '') || env.FORCE_COLOR === '0') {
    return { cobalt: '', bold: '', dim: '', reset: '' };
  }
  const truecolor = /truecolor|24bit/i.test(String(env.COLORTERM || ''));
  return {
    cobalt: truecolor ? '\x1b[38;2;31;79;255m' : '\x1b[38;5;27m',
    bold: '\x1b[1m',
    dim: '\x1b[2m',
    reset: '\x1b[0m',
  };
}

function formatElapsed(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return `${sec}s`;
}

/**
 * Starts a single-line animated ASCII wave progress indicator on stderr.
 * Returns a `{ update(label), stop() }` handle; safe no-op when disabled.
 */
export function startCliProgress({
  stream = process.stderr,
  env = process.env,
  enabled = true,
  initialLabel = 'running',
  intervalMs = 95,
} = {}) {
  const isInteractive =
    Boolean(enabled) &&
    Boolean(stream?.isTTY) &&
    String(env.CI || '').toLowerCase() !== 'true' &&
    String(env.TERM || '').toLowerCase() !== 'dumb';

  if (!isInteractive) {
    return {
      active: false,
      update() {},
      stop() {},
    };
  }

  const palette = getAnsiPalette(env);
  const startedAt = Date.now();
  let label = String(initialLabel || 'running');
  let tick = 0;
  let stopped = false;

  const render = () => {
    if (stopped) return;
    const wave = renderWaveFrame(tick++);
    const elapsed = formatElapsed(Date.now() - startedAt);
    const cols = Number.isFinite(stream.columns) && stream.columns >= 30 ? stream.columns : 80;
    const prefixPlain = `${wave}  brandon · `;
    const suffixPlain = ` · ${elapsed}`;
    const maxLabelLen = Math.max(8, cols - prefixPlain.length - suffixPlain.length - 1);
    const trimmedLabel =
      label.length > maxLabelLen ? `${label.slice(0, Math.max(1, maxLabelLen - 1))}…` : label;

    const line =
      `${palette.cobalt}${wave}${palette.reset}  ` +
      `${palette.bold}brandon${palette.reset} ` +
      `${palette.dim}·${palette.reset} ${trimmedLabel} ` +
      `${palette.dim}· ${elapsed}${palette.reset}`;

    stream.write(`\r\x1b[2K${line}`);
  };

  render();
  const timer = setInterval(render, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();

  return {
    active: true,
    update(nextLabel) {
      if (stopped || !nextLabel) return;
      label = String(nextLabel);
      render();
    },
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      stream.write('\r\x1b[2K');
    },
  };
}
