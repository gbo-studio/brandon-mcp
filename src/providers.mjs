/**
 * Zero-dependency multi-provider BYOK vision router.
 *
 * Supported providers & environment variables:
 *   - openrouter : OPENROUTER_API_KEY       (default: anthropic/claude-sonnet-5.5; supports --ensemble)
 *   - anthropic  : ANTHROPIC_API_KEY        (default: claude-sonnet-5-5)
 *   - openai     : OPENAI_API_KEY           (default: gpt-6.2-sol)
 *   - gemini     : GEMINI_API_KEY | GOOGLE_API_KEY (default: gemini-4-neon)
 *
 * All four providers use native fetch() with zero runtime dependencies.
 * API keys are read strictly from env at call time and are never logged or sent
 * in URL query parameters.
 */

import {
  DEFAULT_MODEL,
  ENSEMBLE_MODELS,
  FALLBACK_PRICING_PER_M,
  PROVIDER_DEFAULT_MODELS,
  PROVIDER_ENV_VARS,
  SUPPORTED_LLM_PROVIDERS,
} from './constants.mjs';
import { resolveProviderCredential } from './credentials.mjs';
import {
  buildMultimodalMessages,
  callOpenRouterVision,
  estimateCostUsd,
  isUnexpandedEnvPlaceholder,
} from './openrouter.mjs';

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2023-06-01';
const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';
const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

const PROVIDER_ALIASES = {
  openrouter: 'openrouter',
  anthropic: 'anthropic',
  claude: 'anthropic',
  openai: 'openai',
  gemini: 'gemini',
  google: 'gemini',
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(headerVal) {
  if (!headerVal) return null;
  const sec = Number(headerVal);
  if (Number.isFinite(sec) && sec >= 0) return Math.min(sec * 1000, 30000);
  const ts = Date.parse(headerVal);
  if (Number.isFinite(ts)) return Math.max(0, Math.min(ts - Date.now(), 30000));
  return null;
}

function parseDataUrl(dataUrl) {
  const m = String(dataUrl || '').match(/^data:([^;]+);base64,(.+)$/s);
  if (!m) {
    throw new Error('Invalid encoded screenshot data URL (expected base64 data URI).');
  }
  return { mediaType: m[1], data: m[2] };
}

function extractErrorDetail(raw) {
  try {
    const parsed = JSON.parse(raw);
    return parsed?.error?.message || parsed?.message || raw.slice(0, 300);
  } catch {
    return String(raw || '').slice(0, 300);
  }
}

export function readEnvKey(env, varName) {
  const raw = typeof env?.[varName] === 'string' ? env[varName].trim() : '';
  if (!raw || isUnexpandedEnvPlaceholder(raw)) return null;
  return raw;
}

export function normalizeProviderName(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const key = String(raw).trim().toLowerCase();
  if (!key || key === 'auto') return null;
  const normalized = PROVIDER_ALIASES[key];
  if (!normalized) {
    throw new Error(
      `Unknown provider "${raw}". Supported providers: auto, ${SUPPORTED_LLM_PROVIDERS.join(', ')}.`
    );
  }
  return normalized;
}

export function resolveProviderApiKey(provider, { env = process.env, cwd = null } = {}) {
  const resolved = resolveProviderCredential(provider, { env, cwd });
  if (!resolved.key) return null;
  return { apiKey: resolved.key, envVar: resolved.envVar, source: resolved.source };
}

export function detectAvailableProviders({ env = process.env, cwd = null } = {}) {
  return SUPPORTED_LLM_PROVIDERS.filter((provider) =>
    Boolean(resolveProviderApiKey(provider, { env, cwd }))
  );
}

export function inferProviderFromModel(modelId) {
  const m = String(modelId || '').trim().toLowerCase();
  if (!m) return null;
  if (m.startsWith('anthropic/') || m.startsWith('claude-')) return 'anthropic';
  if (m.startsWith('openai/') || /^(gpt-|o1|o3|o4)/.test(m)) return 'openai';
  if (m.startsWith('google/') || m.startsWith('models/gemini-') || m.startsWith('gemini-')) return 'gemini';
  return null;
}

export function normalizeModelForProvider(modelId, provider) {
  const raw = String(modelId || '').trim();
  if (!raw) return PROVIDER_DEFAULT_MODELS[provider] || DEFAULT_MODEL;

  if (provider === 'openrouter') {
    if (raw.includes('/')) return raw;
    if (/^claude-/i.test(raw)) {
      // OpenRouter uses dotted minor versions for Claude 5.x (e.g. anthropic/claude-sonnet-5.5)
      const dotted = raw.replace(/^(claude-(?:sonnet|opus|haiku|fable)-)(\d+)-(\d+)$/i, '$1$2.$3');
      return `anthropic/${dotted}`;
    }
    if (/^(gpt-|o1|o3|o4)/i.test(raw)) return `openai/${raw}`;
    if (/^gemini-/i.test(raw)) return `google/${raw}`;
    return raw;
  }

  if (provider === 'anthropic') {
    const stripped = raw.replace(/^anthropic\//i, '');
    return stripped.replace(/^(claude-(?:sonnet|opus|haiku|fable)-)(\d+)\.(\d+)$/i, '$1$2-$3');
  }

  if (provider === 'openai') {
    return raw.replace(/^openai\//i, '');
  }

  if (provider === 'gemini') {
    return raw.replace(/^(?:google\/|models\/)/i, '');
  }

  return raw;
}

export function formatMissingApiKeyError(provider = null) {
  if (provider) {
    const vars = (PROVIDER_ENV_VARS[provider] || []).join(' or ');
    return `${vars} is not configured for provider "${provider}". Run "npx getbrandon auth" (stored locally with 0600 permissions, never in shell history), add ${vars} to .env.local, switch --provider, run brandon_gates (zero-key), or pass --dry-run.`;
  }
  return (
    'No vision API key found. Run "npx getbrandon auth" to save a key securely (chmod 600, zero shell history) ' +
    'or add one of ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY (or GOOGLE_API_KEY), or OPENROUTER_API_KEY to .env.local — ' +
    'or run brandon_gates (zero-key) or pass dry_run: true (--dry-run).'
  );
}

/**
 * Resolves the exact provider + model execution targets for a Brandon audit run.
 * Validates API key presence up front when dryRun is false so Chrome capture never
 * runs only to fail at the critic stage.
 */
export function resolveAuditTargets({
  provider = null,
  model = null,
  ensemble = false,
  dryRun = false,
  env = process.env,
  cwd = null,
} = {}) {
  const rawProvider =
    provider !== undefined && provider !== null && String(provider).trim() !== ''
      ? provider
      : env?.BRANDON_PROVIDER ?? null;
  const explicitProvider = normalizeProviderName(rawProvider);
  const requestedModel =
    (typeof model === 'string' && model.trim() ? model.trim() : null) ||
    (typeof env?.BRANDON_MODEL === 'string' && env.BRANDON_MODEL.trim() ? env.BRANDON_MODEL.trim() : null);

  if (explicitProvider) {
    if (!dryRun && !resolveProviderApiKey(explicitProvider, { env, cwd })) {
      throw new Error(formatMissingApiKeyError(explicitProvider));
    }
    if (ensemble) {
      if (explicitProvider === 'openrouter') {
        return ENSEMBLE_MODELS.map((m) => ({ provider: 'openrouter', model: m }));
      }
      throw new Error(
        `--ensemble with --provider=${explicitProvider} is not supported (single direct provider). ` +
          'Use OPENROUTER_API_KEY for the 3-model ensemble, or omit --provider with at least two direct keys (ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY).'
      );
    }
    const targetModel = normalizeModelForProvider(
      requestedModel || PROVIDER_DEFAULT_MODELS[explicitProvider],
      explicitProvider
    );
    return [{ provider: explicitProvider, model: targetModel }];
  }

  const available = detectAvailableProviders({ env, cwd });

  // Dry-run mode preserves zero-key execution with canonical model labels
  if (dryRun) {
    if (ensemble) {
      if (available.includes('openrouter') || available.length < 2) {
        return ENSEMBLE_MODELS.map((m) => ({ provider: 'openrouter', model: m }));
      }
      const directProviders = ['anthropic', 'gemini', 'openai'].filter((p) => available.includes(p));
      return directProviders.map((p) => ({ provider: p, model: PROVIDER_DEFAULT_MODELS[p] }));
    }
    if (requestedModel) {
      const inferred = inferProviderFromModel(requestedModel);
      const chosenProvider =
        requestedModel.includes('/')
          ? 'openrouter'
          : inferred && available.includes(inferred)
            ? inferred
            : available[0] || 'openrouter';
      return [{ provider: chosenProvider, model: normalizeModelForProvider(requestedModel, chosenProvider) }];
    }
    const chosenProvider = available[0] || 'openrouter';
    return [{ provider: chosenProvider, model: PROVIDER_DEFAULT_MODELS[chosenProvider] }];
  }

  // Live mode requires at least one usable API key
  if (available.length === 0) {
    throw new Error(formatMissingApiKeyError());
  }

  if (ensemble) {
    if (available.includes('openrouter')) {
      return ENSEMBLE_MODELS.map((m) => ({ provider: 'openrouter', model: m }));
    }
    const directOrder = ['anthropic', 'gemini', 'openai'].filter((p) => available.includes(p));
    if (directOrder.length >= 2) {
      return directOrder.map((p) => ({ provider: p, model: PROVIDER_DEFAULT_MODELS[p] }));
    }
    throw new Error(
      `--ensemble requires OPENROUTER_API_KEY or at least two direct provider keys (ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY). ` +
        `Only "${available[0]}" is configured; omit --ensemble to run a single-model audit with ${available[0]}.`
    );
  }

  if (requestedModel) {
    const inferred = inferProviderFromModel(requestedModel);
    if (requestedModel.includes('/')) {
      if (available.includes('openrouter')) {
        return [{ provider: 'openrouter', model: requestedModel }];
      }
      if (inferred && available.includes(inferred)) {
        return [{ provider: inferred, model: normalizeModelForProvider(requestedModel, inferred) }];
      }
      throw new Error(
        `Model "${requestedModel}" requires OPENROUTER_API_KEY${inferred ? ` (or ${(PROVIDER_ENV_VARS[inferred] || []).join(' / ')})` : ''}.`
      );
    }

    if (inferred && available.includes(inferred)) {
      return [{ provider: inferred, model: normalizeModelForProvider(requestedModel, inferred) }];
    }
    if (available.includes('openrouter')) {
      return [{ provider: 'openrouter', model: normalizeModelForProvider(requestedModel, 'openrouter') }];
    }
    if (inferred) {
      throw new Error(
        `Model "${requestedModel}" belongs to ${inferred}, but ${(PROVIDER_ENV_VARS[inferred] || []).join(' / ')} is not set (available: ${available.join(', ')}).`
      );
    }
    return [{ provider: available[0], model: requestedModel }];
  }

  const chosenProvider = available[0];
  return [{ provider: chosenProvider, model: PROVIDER_DEFAULT_MODELS[chosenProvider] }];
}

function buildAnthropicPayload({ model, system, userText, encodedImages, temperature, maxTokens }) {
  const content = [{ type: 'text', text: userText }];
  for (const img of encodedImages) {
    const { mediaType, data } = parseDataUrl(img.dataUrl);
    content.push({
      type: 'image',
      source: {
        type: 'base64',
        media_type: mediaType,
        data,
      },
    });
  }
  const payload = {
    model,
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content }],
  };
  if (typeof temperature === 'number') payload.temperature = temperature;
  return payload;
}

export async function callAnthropicVision({
  model = PROVIDER_DEFAULT_MODELS.anthropic,
  system,
  userText,
  encodedImages,
  temperature = 0.1,
  maxTokens = 4096,
  timeoutMs = 120000,
  maxRetries = 3,
  fallbackPricing = FALLBACK_PRICING_PER_M,
  env = process.env,
  cwd = null,
  fetchImpl = globalThis.fetch,
}) {
  const resolved = resolveProviderApiKey('anthropic', { env, cwd });
  if (!resolved) throw new Error(formatMissingApiKeyError('anthropic'));
  if (typeof fetchImpl !== 'function') {
    throw new Error('Global fetch() is unavailable in this Node runtime (Node >= 18 required).');
  }

  let currentTemperature = temperature;
  let lastError = null;
  const startedAt = Date.now();

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const payload = buildAnthropicPayload({
      model,
      system,
      userText,
      encodedImages,
      temperature: currentTemperature,
      maxTokens,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    let bodyText = '';
    try {
      response = await fetchImpl(ANTHROPIC_URL, {
        method: 'POST',
        headers: {
          'x-api-key': resolved.apiKey,
          'anthropic-version': ANTHROPIC_VERSION,
          'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      bodyText = await response.text();
    } catch (err) {
      clearTimeout(timer);
      lastError = err?.name === 'AbortError'
        ? new Error(`Anthropic request timed out after ${timeoutMs}ms (model: ${model})`)
        : new Error(`Anthropic network error (model: ${model}): ${err?.message || String(err)}`);
      if (attempt < maxRetries) {
        await sleep(Math.min(1000 * 2 ** attempt, 8000));
        continue;
      }
      throw lastError;
    }
    clearTimeout(timer);

    if (response.ok) {
      let json;
      try {
        json = JSON.parse(bodyText);
      } catch (err) {
        throw new Error(`Anthropic returned invalid JSON envelope: ${err.message}`);
      }
      const blocks = Array.isArray(json?.content) ? json.content : [];
      const rawText = blocks
        .filter((b) => b?.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('\n');
      if (!rawText.trim()) {
        throw new Error(`Anthropic returned empty content for model ${model}.`);
      }
      const promptTokens = Number(json?.usage?.input_tokens ?? 0);
      const completionTokens = Number(json?.usage?.output_tokens ?? 0);
      const totalTokens = promptTokens + completionTokens;
      const { costUsd, costSource } = estimateCostUsd({
        model,
        promptTokens,
        completionTokens,
        nativeCost: null,
        fallbackPricing,
      });

      return {
        provider: 'anthropic',
        model: json?.model || model,
        requestedModel: model,
        rawText,
        usage: {
          promptTokens,
          completionTokens,
          totalTokens,
          costUsd,
          costSource,
        },
        latencyMs: Date.now() - startedAt,
      };
    }

    const detail = extractErrorDetail(bodyText);
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        `Anthropic authentication failed (HTTP ${response.status}): invalid or revoked ANTHROPIC_API_KEY. Verify your key at https://console.anthropic.com/settings/keys (${detail})`
      );
    }

    if (response.status === 400 && currentTemperature !== undefined) {
      currentTemperature = undefined;
      continue;
    }

    if (response.status === 429 || response.status === 529 || response.status >= 500) {
      lastError = new Error(`Anthropic HTTP ${response.status} (${model}): ${detail}`);
      if (attempt < maxRetries) {
        const retryMs = parseRetryAfterMs(response.headers?.get?.('retry-after')) ?? Math.min(1500 * 2 ** attempt, 12000);
        await sleep(retryMs);
        continue;
      }
      throw lastError;
    }

    throw new Error(`Anthropic HTTP ${response.status} (${model}): ${detail}`);
  }

  throw lastError || new Error(`Anthropic call failed for model ${model}`);
}

function buildOpenAiPayload({
  model,
  system,
  userText,
  encodedImages,
  temperature,
  reasoningEffort,
  maxTokens,
  useMaxCompletionTokens = true,
  includeResponseFormat = true,
  includeReasoning = true,
}) {
  const payload = {
    model,
    messages: buildMultimodalMessages({ system, userText, encodedImages }),
  };
  if (useMaxCompletionTokens) payload.max_completion_tokens = maxTokens;
  else payload.max_tokens = maxTokens;
  if (typeof temperature === 'number') payload.temperature = temperature;
  if (includeResponseFormat) payload.response_format = { type: 'json_object' };
  if (includeReasoning && reasoningEffort && reasoningEffort !== 'none') {
    payload.reasoning_effort = reasoningEffort;
  }
  return payload;
}

export async function callOpenAiVision({
  model = PROVIDER_DEFAULT_MODELS.openai,
  system,
  userText,
  encodedImages,
  temperature = 0.1,
  reasoningEffort = 'low',
  maxTokens = 4096,
  timeoutMs = 120000,
  maxRetries = 3,
  fallbackPricing = FALLBACK_PRICING_PER_M,
  env = process.env,
  cwd = null,
  fetchImpl = globalThis.fetch,
}) {
  const resolved = resolveProviderApiKey('openai', { env, cwd });
  if (!resolved) throw new Error(formatMissingApiKeyError('openai'));
  if (typeof fetchImpl !== 'function') {
    throw new Error('Global fetch() is unavailable in this Node runtime (Node >= 18 required).');
  }

  let useMaxCompletionTokens = true;
  let includeResponseFormat = true;
  let includeReasoning = Boolean(reasoningEffort && reasoningEffort !== 'none');
  let currentTemperature = temperature;
  let lastError = null;
  const startedAt = Date.now();

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const payload = buildOpenAiPayload({
      model,
      system,
      userText,
      encodedImages,
      temperature: currentTemperature,
      reasoningEffort,
      maxTokens,
      useMaxCompletionTokens,
      includeResponseFormat,
      includeReasoning,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    let bodyText = '';
    try {
      response = await fetchImpl(OPENAI_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resolved.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      bodyText = await response.text();
    } catch (err) {
      clearTimeout(timer);
      lastError = err?.name === 'AbortError'
        ? new Error(`OpenAI request timed out after ${timeoutMs}ms (model: ${model})`)
        : new Error(`OpenAI network error (model: ${model}): ${err?.message || String(err)}`);
      if (attempt < maxRetries) {
        await sleep(Math.min(1000 * 2 ** attempt, 8000));
        continue;
      }
      throw lastError;
    }
    clearTimeout(timer);

    if (response.ok) {
      let json;
      try {
        json = JSON.parse(bodyText);
      } catch (err) {
        throw new Error(`OpenAI returned invalid JSON envelope: ${err.message}`);
      }
      const messageContent = json?.choices?.[0]?.message?.content;
      let rawText = '';
      if (typeof messageContent === 'string') {
        rawText = messageContent;
      } else if (Array.isArray(messageContent)) {
        rawText = messageContent
          .map((part) => (typeof part === 'string' ? part : part?.text || ''))
          .join('\n');
      }
      if (!rawText.trim()) {
        throw new Error(`OpenAI returned empty content for model ${model}.`);
      }

      const promptTokens = Number(json?.usage?.prompt_tokens ?? 0);
      const completionTokens = Number(json?.usage?.completion_tokens ?? 0);
      const totalTokens = Number(json?.usage?.total_tokens ?? promptTokens + completionTokens);
      const { costUsd, costSource } = estimateCostUsd({
        model,
        promptTokens,
        completionTokens,
        nativeCost: null,
        fallbackPricing,
      });

      return {
        provider: 'openai',
        model: json?.model || model,
        requestedModel: model,
        rawText,
        usage: {
          promptTokens,
          completionTokens,
          totalTokens,
          costUsd,
          costSource,
        },
        latencyMs: Date.now() - startedAt,
      };
    }

    const detail = extractErrorDetail(bodyText);
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        `OpenAI authentication failed (HTTP ${response.status}): invalid or revoked OPENAI_API_KEY. Verify your key at https://platform.openai.com/api-keys (${detail})`
      );
    }

    if (response.status === 400) {
      const lower = detail.toLowerCase();
      if (useMaxCompletionTokens && lower.includes('max_completion_tokens')) {
        useMaxCompletionTokens = false;
        continue;
      }
      if (includeReasoning && lower.includes('reasoning')) {
        includeReasoning = false;
        continue;
      }
      if (currentTemperature !== undefined && lower.includes('temperature')) {
        currentTemperature = undefined;
        continue;
      }
      if (includeResponseFormat && lower.includes('response_format')) {
        includeResponseFormat = false;
        continue;
      }
      if (includeReasoning || includeResponseFormat || currentTemperature !== undefined) {
        includeReasoning = false;
        includeResponseFormat = false;
        currentTemperature = undefined;
        continue;
      }
    }

    if (response.status === 429 || response.status >= 500) {
      lastError = new Error(`OpenAI HTTP ${response.status} (${model}): ${detail}`);
      if (attempt < maxRetries) {
        const retryMs = parseRetryAfterMs(response.headers?.get?.('retry-after')) ?? Math.min(1500 * 2 ** attempt, 12000);
        await sleep(retryMs);
        continue;
      }
      throw lastError;
    }

    throw new Error(`OpenAI HTTP ${response.status} (${model}): ${detail}`);
  }

  throw lastError || new Error(`OpenAI call failed for model ${model}`);
}

function buildGeminiPayload({
  system,
  userText,
  encodedImages,
  temperature,
  maxTokens,
  includeResponseMimeType = true,
}) {
  const parts = [{ text: userText }];
  for (const img of encodedImages) {
    const { mediaType, data } = parseDataUrl(img.dataUrl);
    parts.push({
      inlineData: {
        mimeType: mediaType,
        data,
      },
    });
  }
  const generationConfig = { maxOutputTokens: maxTokens };
  if (typeof temperature === 'number') generationConfig.temperature = temperature;
  if (includeResponseMimeType) generationConfig.responseMimeType = 'application/json';

  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts }],
    generationConfig,
  };
}

export async function callGeminiVision({
  model = PROVIDER_DEFAULT_MODELS.gemini,
  system,
  userText,
  encodedImages,
  temperature = 0.1,
  maxTokens = 8192,
  timeoutMs = 120000,
  maxRetries = 3,
  fallbackPricing = FALLBACK_PRICING_PER_M,
  env = process.env,
  cwd = null,
  fetchImpl = globalThis.fetch,
}) {
  const resolved = resolveProviderApiKey('gemini', { env, cwd });
  if (!resolved) throw new Error(formatMissingApiKeyError('gemini'));
  if (typeof fetchImpl !== 'function') {
    throw new Error('Global fetch() is unavailable in this Node runtime (Node >= 18 required).');
  }

  let includeResponseMimeType = true;
  let currentTemperature = temperature;
  let lastError = null;
  const startedAt = Date.now();
  const endpoint = `${GEMINI_BASE_URL}/${encodeURIComponent(model)}:generateContent`;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const payload = buildGeminiPayload({
      system,
      userText,
      encodedImages,
      temperature: currentTemperature,
      maxTokens,
      includeResponseMimeType,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    let bodyText = '';
    try {
      response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'x-goog-api-key': resolved.apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      bodyText = await response.text();
    } catch (err) {
      clearTimeout(timer);
      lastError = err?.name === 'AbortError'
        ? new Error(`Gemini request timed out after ${timeoutMs}ms (model: ${model})`)
        : new Error(`Gemini network error (model: ${model}): ${err?.message || String(err)}`);
      if (attempt < maxRetries) {
        await sleep(Math.min(1000 * 2 ** attempt, 8000));
        continue;
      }
      throw lastError;
    }
    clearTimeout(timer);

    if (response.ok) {
      let json;
      try {
        json = JSON.parse(bodyText);
      } catch (err) {
        throw new Error(`Gemini returned invalid JSON envelope: ${err.message}`);
      }
      const parts = Array.isArray(json?.candidates?.[0]?.content?.parts)
        ? json.candidates[0].content.parts
        : [];
      const rawText = parts
        .filter((p) => !p?.thought && typeof p?.text === 'string')
        .map((p) => p.text)
        .join('\n');
      if (!rawText.trim()) {
        const blockReason = json?.promptFeedback?.blockReason || json?.candidates?.[0]?.finishReason;
        throw new Error(
          `Gemini returned empty content for model ${model}${blockReason ? ` (${blockReason})` : ''}.`
        );
      }

      const usageMeta = json?.usageMetadata || {};
      const promptTokens = Number(usageMeta.promptTokenCount ?? 0);
      const candidatesTokens = Number(usageMeta.candidatesTokenCount ?? 0);
      const thoughtsTokens = Number(usageMeta.thoughtsTokenCount ?? 0);
      const completionTokens = candidatesTokens + thoughtsTokens;
      const totalTokens = Number(usageMeta.totalTokenCount ?? promptTokens + completionTokens);
      const { costUsd, costSource } = estimateCostUsd({
        model,
        promptTokens,
        completionTokens,
        nativeCost: null,
        fallbackPricing,
      });

      return {
        provider: 'gemini',
        model: json?.modelVersion || model,
        requestedModel: model,
        rawText,
        usage: {
          promptTokens,
          completionTokens,
          totalTokens,
          costUsd,
          costSource,
        },
        latencyMs: Date.now() - startedAt,
      };
    }

    const detail = extractErrorDetail(bodyText);
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        `Gemini authentication failed (HTTP ${response.status}): invalid or revoked ${resolved.envVar}. Verify your key at https://aistudio.google.com/apikey (${detail})`
      );
    }

    if (response.status === 400 && (includeResponseMimeType || currentTemperature !== undefined)) {
      includeResponseMimeType = false;
      currentTemperature = undefined;
      continue;
    }

    if (response.status === 429 || response.status === 503 || response.status >= 500) {
      lastError = new Error(`Gemini HTTP ${response.status} (${model}): ${detail}`);
      if (attempt < maxRetries) {
        const retryMs = parseRetryAfterMs(response.headers?.get?.('retry-after')) ?? Math.min(1500 * 2 ** attempt, 12000);
        await sleep(retryMs);
        continue;
      }
      throw lastError;
    }

    throw new Error(`Gemini HTTP ${response.status} (${model}): ${detail}`);
  }

  throw lastError || new Error(`Gemini call failed for model ${model}`);
}

export async function callVisionProvider({
  provider = 'openrouter',
  model,
  system,
  userText,
  encodedImages,
  temperature = 0.1,
  reasoningEffort = 'low',
  maxTokens = 4096,
  timeoutMs = 120000,
  maxRetries = 3,
  fallbackPricing = FALLBACK_PRICING_PER_M,
  env = process.env,
  cwd = null,
  fetchImpl = globalThis.fetch,
}) {
  if (provider === 'openrouter') {
    const res = await callOpenRouterVision({
      model,
      system,
      userText,
      encodedImages,
      temperature,
      reasoningEffort,
      maxTokens,
      timeoutMs,
      maxRetries,
      fallbackPricing,
      env,
      cwd,
      fetchImpl,
    });
    return { provider: 'openrouter', ...res };
  }
  if (provider === 'anthropic') {
    return callAnthropicVision({
      model,
      system,
      userText,
      encodedImages,
      temperature,
      maxTokens,
      timeoutMs,
      maxRetries,
      fallbackPricing,
      env,
      cwd,
      fetchImpl,
    });
  }
  if (provider === 'openai') {
    return callOpenAiVision({
      model,
      system,
      userText,
      encodedImages,
      temperature,
      reasoningEffort,
      maxTokens,
      timeoutMs,
      maxRetries,
      fallbackPricing,
      env,
      cwd,
      fetchImpl,
    });
  }
  if (provider === 'gemini') {
    return callGeminiVision({
      model,
      system,
      userText,
      encodedImages,
      temperature,
      maxTokens: Math.max(maxTokens, 8192),
      timeoutMs,
      maxRetries,
      fallbackPricing,
      env,
      cwd,
      fetchImpl,
    });
  }
  throw new Error(`Unsupported vision provider: ${provider}`);
}
