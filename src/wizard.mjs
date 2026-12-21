// Zero-dependency Cobalt-styled TTY prompts for `npx getbrandon install` and `npx getbrandon auth`.
// Handles arrow keys, Space toggle, Enter submit, masked secret input (with paste & Backspace),
// and Ctrl+C graceful exit while always restoring stdin raw mode cleanly.

import { createPalette } from './ui.mjs';

function waitForKeypress(stdin, onData) {
  return new Promise((resolve, reject) => {
    const wasRaw = Boolean(stdin.isRaw);
    if (typeof stdin.setRawMode === 'function') {
      stdin.setRawMode(true);
    }
    stdin.resume();

    const cleanup = () => {
      stdin.removeListener('data', handler);
      if (typeof stdin.setRawMode === 'function') {
        try {
          stdin.setRawMode(wasRaw);
        } catch {
          // Ignore if stream closed
        }
      }
      stdin.pause();
    };

    const handler = (buf) => {
      const chunk = Buffer.isBuffer(buf) ? buf.toString('utf8') : String(buf);
      // Ctrl+C cancels cleanly
      if (chunk === '\u0003') {
        cleanup();
        const err = new Error('Cancelled by user.');
        err.code = 'BRANDON_CANCELLED';
        reject(err);
        return;
      }
      const done = onData(chunk);
      if (done !== undefined) {
        cleanup();
        resolve(done);
      }
    };

    stdin.on('data', handler);
  });
}

function clearRenderedLines(stdout, count) {
  if (count <= 0) return;
  // Move up `count` lines and clear to end of screen
  stdout.write(`\x1b[${count}A\r\x1b[J`);
}

/**
 * Masked secret input prompt (echoes `•`, supports paste and Backspace, never enters shell history).
 */
export async function promptSecret({
  label = 'API key',
  hint = 'Input is masked and never saved to shell history',
  stdin = process.stdin,
  stdout = process.stdout,
  env = process.env,
} = {}) {
  const p = createPalette({ stream: stdout, env });
  let value = '';

  if (hint) {
    stdout.write(`  ${p.dim}${hint}${p.reset}\n`);
  }

  const renderLine = () => {
    const masked = '•'.repeat(Math.min(value.length, 48)) + (value.length > 48 ? ` (+${value.length - 48})` : '');
    stdout.write(`\r\x1b[2K  ${p.cobalt}?${p.reset} ${p.bold}${label}:${p.reset} ${masked}`);
  };

  renderLine();

  const result = await waitForKeypress(stdin, (chunk) => {
    // Handle multi-character paste or single keystroke
    for (let i = 0; i < chunk.length; i++) {
      const ch = chunk[i];
      if (ch === '\r' || ch === '\n') {
        stdout.write('\n');
        return value.trim();
      }
      if (ch === '\u007f' || ch === '\b') {
        if (value.length > 0) value = value.slice(0, -1);
      } else if (ch >= ' ' && ch !== '\u007f') {
        value += ch;
      }
    }
    renderLine();
    return undefined;
  });

  return result;
}

/**
 * Interactive Yes/No confirmation prompt.
 */
export async function promptConfirm({
  question,
  defaultValue = true,
  stdin = process.stdin,
  stdout = process.stdout,
  env = process.env,
} = {}) {
  const p = createPalette({ stream: stdout, env });
  const hint = defaultValue ? 'Y/n' : 'y/N';
  stdout.write(`  ${p.cobalt}?${p.reset} ${p.bold}${question}${p.reset} ${p.dim}(${hint})${p.reset} `);

  const answer = await waitForKeypress(stdin, (chunk) => {
    const ch = chunk[0];
    if (ch === '\r' || ch === '\n') return defaultValue;
    if (ch === 'y' || ch === 'Y') return true;
    if (ch === 'n' || ch === 'N') return false;
    return undefined;
  });

  stdout.write(`${p.cobalt}${answer ? 'Yes' : 'No'}${p.reset}\n`);
  return answer;
}

/**
 * Interactive single-choice arrow-key menu.
 * options: Array<{ value, label, hint? }>
 */
export async function promptSelect({
  question,
  options,
  defaultIndex = 0,
  stdin = process.stdin,
  stdout = process.stdout,
  env = process.env,
} = {}) {
  const p = createPalette({ stream: stdout, env });
  let cursor = Math.max(0, Math.min(options.length - 1, defaultIndex));
  let renderedLines = 0;

  const render = (finalized = false) => {
    if (renderedLines > 0) clearRenderedLines(stdout, renderedLines);
    const lines = [];
    if (finalized) {
      const chosen = options[cursor];
      lines.push(
        `  ${p.green}✓${p.reset} ${p.bold}${question}${p.reset} ${p.cobalt}${chosen.label}${p.reset}`
      );
    } else {
      lines.push(
        `  ${p.cobalt}?${p.reset} ${p.bold}${question}${p.reset} ${p.dim}(↑/↓ + Enter)${p.reset}`
      );
      for (let i = 0; i < options.length; i++) {
        const opt = options[i];
        const active = i === cursor;
        const pointer = active ? `${p.cobalt}›${p.reset}` : ' ';
        const label = active ? `${p.bold}${opt.label}${p.reset}` : opt.label;
        const hint = opt.hint ? `  ${p.dim}${opt.hint}${p.reset}` : '';
        lines.push(`    ${pointer} ${label}${hint}`);
      }
    }
    stdout.write(`${lines.join('\n')}\n`);
    renderedLines = lines.length;
  };

  render(false);

  const selected = await waitForKeypress(stdin, (chunk) => {
    if (chunk === '\x1b[A' || chunk === 'k') {
      cursor = (cursor - 1 + options.length) % options.length;
      render(false);
      return undefined;
    }
    if (chunk === '\x1b[B' || chunk === 'j') {
      cursor = (cursor + 1) % options.length;
      render(false);
      return undefined;
    }
    if (chunk === '\r' || chunk === '\n') {
      render(true);
      return options[cursor].value;
    }
    return undefined;
  });

  return selected;
}

/**
 * Interactive multi-select checkbox list (↑/↓ move, Space toggle, Enter confirm).
 * options: Array<{ value, label, hint?, checked? }>
 */
export async function promptMultiSelect({
  question,
  options,
  stdin = process.stdin,
  stdout = process.stdout,
  env = process.env,
} = {}) {
  const p = createPalette({ stream: stdout, env });
  let cursor = 0;
  const checked = new Set(options.filter((o) => o.checked).map((o) => o.value));
  let renderedLines = 0;

  const render = (finalized = false) => {
    if (renderedLines > 0) clearRenderedLines(stdout, renderedLines);
    const lines = [];
    if (finalized) {
      const names = options.filter((o) => checked.has(o.value)).map((o) => o.label);
      const summary = names.length > 0 ? names.join(', ') : 'none';
      lines.push(
        `  ${p.green}✓${p.reset} ${p.bold}${question}${p.reset} ${p.cobalt}${summary}${p.reset}`
      );
    } else {
      lines.push(
        `  ${p.cobalt}?${p.reset} ${p.bold}${question}${p.reset} ${p.dim}(Space to toggle · Enter to confirm)${p.reset}`
      );
      for (let i = 0; i < options.length; i++) {
        const opt = options[i];
        const active = i === cursor;
        const isChecked = checked.has(opt.value);
        const pointer = active ? `${p.cobalt}›${p.reset}` : ' ';
        const box = isChecked ? `${p.cobalt}◉${p.reset}` : `${p.dim}◯${p.reset}`;
        const label = active ? `${p.bold}${opt.label}${p.reset}` : opt.label;
        const hint = opt.hint ? `  ${p.dim}${opt.hint}${p.reset}` : '';
        lines.push(`    ${pointer} ${box} ${label}${hint}`);
      }
    }
    stdout.write(`${lines.join('\n')}\n`);
    renderedLines = lines.length;
  };

  render(false);

  const selected = await waitForKeypress(stdin, (chunk) => {
    if (chunk === '\x1b[A' || chunk === 'k') {
      cursor = (cursor - 1 + options.length) % options.length;
      render(false);
      return undefined;
    }
    if (chunk === '\x1b[B' || chunk === 'j') {
      cursor = (cursor + 1) % options.length;
      render(false);
      return undefined;
    }
    if (chunk === ' ') {
      const val = options[cursor].value;
      if (checked.has(val)) checked.delete(val);
      else checked.add(val);
      render(false);
      return undefined;
    }
    if (chunk === '\r' || chunk === '\n') {
      render(true);
      return options.filter((o) => checked.has(o.value)).map((o) => o.value);
    }
    return undefined;
  });

  return selected;
}
