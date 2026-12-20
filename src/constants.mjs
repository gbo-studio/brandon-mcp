import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PACKAGE_ROOT = path.resolve(__dirname, '..');
export const ASSETS_DIR = path.join(PACKAGE_ROOT, 'assets');

export const AUDIT_SCRIPT_PATH = path.join(ASSETS_DIR, 'audit.mjs');
export const DIRECTIONS_PATH = path.join(ASSETS_DIR, 'directions.md');
export const RUBRIC_PATH = path.join(ASSETS_DIR, 'rubric.md');
export const EFFECT_READ_PATH = path.join(ASSETS_DIR, 'effect-read.md');

const pkgJson = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'));
export const PACKAGE_NAME = pkgJson.name || 'getbrandon';
export const PACKAGE_VERSION = pkgJson.version || '1.0.0';

export const SUPPORTED_MCP_PROTOCOLS = ['2025-03-26', '2024-11-05'];

export const DEFAULT_MODEL = 'anthropic/claude-sonnet-5.5';
export const ENSEMBLE_MODELS = [
  'anthropic/claude-sonnet-5.5',
  'google/gemini-4-neon',
  'openai/gpt-6.2-sol',
];

export const DEFAULT_THRESHOLD = 6.46;
export const DEFAULT_MAX_BLOCKERS = 5;
export const DEFAULT_WIDTHS = [1440, 390];
export const DEFAULT_REGION = 'eu';
export const DEFAULT_LEGAL = 'auto';
export const DEFAULT_TIMEOUT_MS = 25000;
export const DEFAULT_MAX_DESKTOP_FRAMES = 5;
export const DEFAULT_MAX_MOBILE_FRAMES = 3;
export const DEFAULT_REASONING_EFFORT = 'low';

export const MAX_RULES_CHARS = 32000;
export const AUTO_DISCOVER_RULE_PATHS = [
  'brandon.md',
  path.join('.brandon', 'rules.md'),
  'DESIGN.md',
];

/**
 * Fallback per-1M-token USD pricing used only when OpenRouter does not return
 * native usage.cost in the API response.
 */
export const FALLBACK_PRICING_PER_M = {
  'anthropic/claude-sonnet-5.5': { input: 2.0, output: 10.0 },
  'google/gemini-4-neon': { input: 3.0, output: 15.0 },
  'openai/gpt-6.2-sol': { input: 2.0, output: 10.0 },
};
