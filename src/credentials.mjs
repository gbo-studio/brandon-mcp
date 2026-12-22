// Zero-history BYOK credential storage and .env loader.
// Precedence: process.env > <cwd>/.env.local > <cwd>/.env > ~/.config/getbrandon/credentials.json (chmod 600).
// Never writes raw keys to logs or JSON outputs.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isUnexpandedEnvPlaceholder } from './openrouter.mjs';
import { assertNotSymlink, atomicWriteFileSync } from './security.mjs';

export const CREDENTIAL_PROVIDERS = ['anthropic', 'openai', 'gemini', 'openrouter'];

const PROVIDER_ENV_VARS = {
  anthropic: ['ANTHROPIC_API_KEY'],
  openai: ['OPENAI_API_KEY'],
  gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  openrouter: ['OPENROUTER_API_KEY'],
};

function isUsableSecret(val) {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed || isUnexpandedEnvPlaceholder(trimmed)) return false;
  return true;
}

/**
 * Masks an API key so users can verify which key is active without exposing secrets.
 */
export function maskApiKey(key) {
  const s = String(key || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  const prefixLen = s.startsWith('sk-ant-') ? 7 : s.startsWith('sk-or-') ? 6 : Math.min(4, s.length - 4);
  return `${s.slice(0, prefixLen)}••••${s.slice(-4)}`;
}

/**
 * Resolves the user-level credentials.json path.
 * Returns null if BRANDON_NO_CREDENTIALS=1 or if a synthetic test env has no HOME/XDG/APPDATA.
 */
export function resolveCredentialsPath({ env = process.env, allowHomedirFallback = false } = {}) {
  if (String(env.BRANDON_NO_CREDENTIALS || '') === '1') {
    return null;
  }
  if (env.BRANDON_CREDENTIALS_PATH && String(env.BRANDON_CREDENTIALS_PATH).trim()) {
    return path.resolve(String(env.BRANDON_CREDENTIALS_PATH).trim());
  }
  if (env.XDG_CONFIG_HOME && String(env.XDG_CONFIG_HOME).trim()) {
    return path.join(path.resolve(String(env.XDG_CONFIG_HOME).trim()), 'getbrandon', 'credentials.json');
  }
  if (process.platform === 'win32' && env.APPDATA && String(env.APPDATA).trim()) {
    return path.join(path.resolve(String(env.APPDATA).trim()), 'getbrandon', 'credentials.json');
  }
  const home = env.HOME || env.USERPROFILE || (allowHomedirFallback ? os.homedir() : '');
  if (!home) return null;
  return path.join(path.resolve(home), '.config', 'getbrandon', 'credentials.json');
}

/**
 * Returns a home-redacted display path (e.g. ~/.config/getbrandon/credentials.json)
 * safe to print in terminal UX without exposing raw host usernames.
 */
export function formatCredentialsDisplayPath(filePath, { env = process.env } = {}) {
  if (!filePath) return '~/.config/getbrandon/credentials.json';
  const home = env.HOME || env.USERPROFILE || os.homedir();
  const resolved = path.resolve(filePath);
  if (home) {
    const resolvedHome = path.resolve(home);
    if (resolved === resolvedHome || resolved.startsWith(`${resolvedHome}${path.sep}`)) {
      const rel = path.relative(resolvedHome, resolved).split(path.sep).join('/');
      return `~/${rel}`;
    }
  }
  return path.basename(resolved);
}

/**
 * Minimal, safe .env file parser (handles optional `export `, quotes, comments, and ignores placeholders).
 */
export function parseDotEnv(content) {
  const result = {};
  const lines = String(content || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const stripped = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eqIdx = stripped.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = stripped.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = stripped.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    } else {
      // Strip trailing inline comment separated by whitespace
      const commentIdx = value.search(/\s+#/);
      if (commentIdx >= 0) value = value.slice(0, commentIdx).trim();
    }
    if (isUsableSecret(value)) {
      result[key] = value.trim();
    }
  }
  return result;
}

/**
 * Reads `.env.local` and `.env` from `cwd` without mutating process.env.
 */
export function loadDotEnvFiles(cwd) {
  const merged = {};
  const sources = {};
  if (!cwd) return { values: merged, sources };

  // .env.local takes priority over .env (never follow symlinks)
  for (const filename of ['.env', '.env.local']) {
    const full = path.join(cwd, filename);
    try {
      const stat = fs.lstatSync(full);
      if (stat.isSymbolicLink() || !stat.isFile() || stat.size > 256 * 1024) continue;
      const parsed = parseDotEnv(fs.readFileSync(full, 'utf8'));
      for (const [k, v] of Object.entries(parsed)) {
        merged[k] = v;
        sources[k] = filename;
      }
    } catch {
      // Ignore missing or unreadable dotenv files gracefully
    }
  }
  return { values: merged, sources };
}

/**
 * Loads saved keys from ~/.config/getbrandon/credentials.json.
 */
export function loadCredentialsFile({ env = process.env, allowHomedirFallback = false } = {}) {
  const filePath = resolveCredentialsPath({ env, allowHomedirFallback });
  if (!filePath) {
    return { path: filePath, keys: {} };
  }
  try {
    const stat = fs.lstatSync(filePath);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size > 256 * 1024) {
      return { path: filePath, keys: {} };
    }
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const keys = {};
    const sourceObj = raw && typeof raw.keys === 'object' && raw.keys ? raw.keys : {};
    for (const provider of CREDENTIAL_PROVIDERS) {
      if (isUsableSecret(sourceObj[provider])) {
        keys[provider] = sourceObj[provider].trim();
      }
    }
    return { path: filePath, keys };
  } catch {
    return { path: filePath, keys: {} };
  }
}

/**
 * Saves one provider API key into credentials.json with owner-only permissions (0o700 dir, 0o600 file).
 */
export function saveProviderKey(provider, apiKey, { env = process.env } = {}) {
  const id = String(provider || '').trim().toLowerCase();
  if (!CREDENTIAL_PROVIDERS.includes(id)) {
    throw new Error(
      `Unknown provider "${provider}". Supported providers: ${CREDENTIAL_PROVIDERS.join(', ')}.`
    );
  }
  const trimmed = String(apiKey || '').trim();
  if (!trimmed || trimmed.length < 8 || isUnexpandedEnvPlaceholder(trimmed)) {
    throw new Error('API key appears empty or invalid. Paste your full provider API key.');
  }

  const filePath = resolveCredentialsPath({ env, allowHomedirFallback: true });
  if (!filePath) {
    throw new Error('Could not determine a writable config directory for Brandon credentials.');
  }

  const dir = path.dirname(filePath);
  assertNotSymlink(dir, 'credentials directory');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    // Ignore on platforms where chmod is unsupported
  }
  assertNotSymlink(filePath, 'credentials.json');

  const existing = loadCredentialsFile({ env, allowHomedirFallback: true }).keys;
  const payload = {
    version: 1,
    updated_at: new Date().toISOString(),
    keys: {
      ...existing,
      [id]: trimmed,
    },
  };

  atomicWriteFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, {
    mode: 0o600,
  });

  return {
    provider: id,
    masked: maskApiKey(trimmed),
    path: formatCredentialsDisplayPath(filePath, { env }),
  };
}

/**
 * Removes one provider key (or all keys when provider is omitted) from credentials.json.
 */
export function clearProviderKeys(provider = null, { env = process.env } = {}) {
  const filePath = resolveCredentialsPath({ env, allowHomedirFallback: true });
  if (!filePath || !fs.existsSync(filePath)) {
    return {
      cleared: [],
      path: formatCredentialsDisplayPath(filePath, { env }),
    };
  }
  assertNotSymlink(filePath, 'credentials.json');

  const existing = loadCredentialsFile({ env, allowHomedirFallback: true }).keys;
  if (!provider) {
    const cleared = Object.keys(existing);
    try {
      fs.unlinkSync(filePath);
    } catch {
      // Ignore if already removed
    }
    return {
      cleared,
      path: formatCredentialsDisplayPath(filePath, { env }),
    };
  }

  const id = String(provider).trim().toLowerCase();
  if (!CREDENTIAL_PROVIDERS.includes(id)) {
    throw new Error(
      `Unknown provider "${provider}". Supported providers: ${CREDENTIAL_PROVIDERS.join(', ')}.`
    );
  }
  const hadKey = Boolean(existing[id]);
  delete existing[id];

  if (Object.keys(existing).length === 0) {
    try {
      fs.unlinkSync(filePath);
    } catch {
      // Ignore
    }
  } else {
    const payload = {
      version: 1,
      updated_at: new Date().toISOString(),
      keys: existing,
    };
    atomicWriteFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, {
      mode: 0o600,
    });
  }

  return {
    cleared: hadKey ? [id] : [],
    path: formatCredentialsDisplayPath(filePath, { env }),
  };
}

/**
 * Resolves a provider's API key across:
 *   1. process.env (or supplied env)
 *   2. <cwd>/.env.local then <cwd>/.env
 *   3. ~/.config/getbrandon/credentials.json
 *
 * Returns `{ key, source, envVar }` or `{ key: '', source: null, envVar: null }`.
 */
export function resolveProviderCredential(providerId, { env = process.env, cwd = null } = {}) {
  const vars = PROVIDER_ENV_VARS[providerId] || [];

  // 1. Direct env vars
  for (const name of vars) {
    const val = env?.[name];
    if (isUsableSecret(val)) {
      return { key: val.trim(), source: 'env', envVar: name };
    }
  }

  // 2. Project .env.local / .env (only when cwd is explicitly provided, or when running with real process.env and credentials enabled)
  const disableFileLookup = String(env?.BRANDON_NO_CREDENTIALS || '') === '1';
  const effectiveCwd =
    cwd || (!disableFileLookup && env === process.env ? process.cwd() : null);

  if (effectiveCwd && !disableFileLookup) {
    const dotEnv = loadDotEnvFiles(effectiveCwd);
    for (const name of vars) {
      if (isUsableSecret(dotEnv.values[name])) {
        return { key: dotEnv.values[name], source: dotEnv.sources[name], envVar: name };
      }
    }
  }

  // 3. Saved user credentials file (~/.config/getbrandon/credentials.json)
  if (!disableFileLookup) {
    const stored = loadCredentialsFile({ env });
    if (isUsableSecret(stored.keys[providerId])) {
      return {
        key: stored.keys[providerId],
        source: 'credentials',
        envVar: vars[0] || null,
      };
    }
  }

  return { key: '', source: null, envVar: null };
}

/**
 * Returns safe status entries for all 4 BYOK providers (masked keys + source, zero secrets).
 */
export function getAuthStatus({ env = process.env, cwd = process.cwd() } = {}) {
  const filePath = resolveCredentialsPath({ env, allowHomedirFallback: true });
  const entries = CREDENTIAL_PROVIDERS.map((provider) => {
    const resolved = resolveProviderCredential(provider, { env, cwd });
    return {
      provider,
      env_var: PROVIDER_ENV_VARS[provider][0],
      configured: Boolean(resolved.key),
      source: resolved.source,
      masked: resolved.key ? maskApiKey(resolved.key) : null,
    };
  });

  return {
    credentials_path: formatCredentialsDisplayPath(filePath, { env }),
    configured_count: entries.filter((e) => e.configured).length,
    providers: entries,
  };
}
