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

export const SUPPORTED_LLM_PROVIDERS = ['openrouter', 'anthropic', 'openai', 'gemini'];

export const PROVIDER_ENV_VARS = {
  openrouter: ['OPENROUTER_API_KEY'],
  anthropic: ['ANTHROPIC_API_KEY'],
  openai: ['OPENAI_API_KEY'],
  gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
};

export const PROVIDER_DEFAULT_MODELS = {
  openrouter: 'anthropic/claude-sonnet-5.5',
  anthropic: 'claude-sonnet-5-5',
  openai: 'gpt-6.2-sol',
  gemini: 'gemini-4-neon',
};

export const DEFAULT_MODEL = PROVIDER_DEFAULT_MODELS.openrouter;
export const ENSEMBLE_MODELS = [
  'anthropic/claude-sonnet-5.5',
  'google/gemini-4-neon',
  'openai/gpt-6.2-sol',
];

export const DEFAULT_THRESHOLD = 6.46;
export const DEFAULT_GATE_MODE = 'ship';
export const SUPPORTED_GATE_MODES = ['ship', 'award'];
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
 * Fallback per-1M-token USD pricing used when native usage.cost is not returned
 * (direct Anthropic, OpenAI, Gemini calls or OpenRouter responses without usage.cost).
 */
export const FALLBACK_PRICING_PER_M = {
  'anthropic/claude-sonnet-5.5': { input: 2.0, output: 10.0 },
  'anthropic/claude-opus-5.5': { input: 4.0, output: 20.0 },
  'google/gemini-4-neon': { input: 3.0, output: 15.0 },
  'openai/gpt-6.2-sol': { input: 2.0, output: 10.0 },
  'claude-sonnet-5-5': { input: 2.0, output: 10.0 },
  'claude-opus-5-5': { input: 4.0, output: 20.0 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'gpt-6.2-sol': { input: 2.0, output: 10.0 },
  'gpt-6.3-astra': { input: 8.0, output: 40.0 },
  'gpt-6.1-terra': { input: 1.0, output: 5.0 },
  'gemini-4-neon': { input: 3.0, output: 15.0 },
  'gemini-4-carbon': { input: 3.0, output: 15.0 },
};
