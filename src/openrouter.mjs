/**
 * Zero-dependency OpenRouter vision chat-completions client (BYOK).
 * - Reads OPENROUTER_API_KEY strictly from process.env (never logged or persisted).
 * - Multimodal image_url content blocks (detail: "high").
 * - Exponential backoff + Retry-After handling for 429 / 5xx and transient network errors.
 * - Automatic HTTP-400 fallbacks when a provider rejects response_format, temperature, or reasoning.
 * - Token & USD cost accounting (native OpenRouter usage.cost + fallback pricing table).
 * - Deterministic dry_run simulator for zero-cost testing.
 */

import { FALLBACK_PRICING_PER_M } from './constants.mjs';
import { resolveProviderCredential } from './credentials.mjs';
import { EFFECT_CHECKS_CATALOG, deriveJuryBand } from './prompts.mjs';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isUnexpandedEnvPlaceholder(value) {
  return /^\$\{[^}]+\}$/.test(String(value || '').trim());
}

export function resolveOpenRouterApiKey({ env = process.env, cwd = null } = {}) {
  const resolved = resolveProviderCredential('openrouter', { env, cwd });
  return resolved.key || null;
}

export function estimateCostUsd({
  model,
  promptTokens,
  completionTokens,
  nativeCost,
  fallbackPricing = FALLBACK_PRICING_PER_M,
}) {
  if (
    nativeCost !== null &&
    nativeCost !== undefined &&
    nativeCost !== '' &&
    Number.isFinite(Number(nativeCost)) &&
    Number(nativeCost) >= 0
  ) {
    return { costUsd: Number(Number(nativeCost).toFixed(6)), costSource: 'openrouter' };
  }
  const rate = fallbackPricing?.[model];
  if (rate && Number.isFinite(promptTokens) && Number.isFinite(completionTokens)) {
    const usd =
      (promptTokens / 1_000_000) * (rate.input || 0) +
      (completionTokens / 1_000_000) * (rate.output || 0);
    return { costUsd: Number(usd.toFixed(6)), costSource: 'estimated' };
  }
  return { costUsd: null, costSource: 'unknown' };
}

export function buildMultimodalMessages({ system, userText, encodedImages }) {
  const userContent = [{ type: 'text', text: userText }];
  for (const img of encodedImages) {
    userContent.push({
      type: 'image_url',
      image_url: {
        url: img.dataUrl,
        detail: 'high',
      },
    });
  }
  return [
    { role: 'system', content: system },
    { role: 'user', content: userContent },
  ];
}

export function buildOpenRouterPayload({
  model,
  messages,
  maxTokens = 4096,
  temperature = null,
  reasoningEffort = null,
  useJsonResponseFormat = true,
}) {
  const payload = {
    model,
    max_tokens: maxTokens,
    messages,
    usage: { include: true },
  };
  if (temperature != null && typeof temperature === 'number' && Number.isFinite(temperature)) {
    payload.temperature = temperature;
  }
  if (typeof reasoningEffort === 'string' && reasoningEffort.trim()) {
    payload.reasoning = { effort: reasoningEffort.trim() };
  }
  if (useJsonResponseFormat) {
    payload.response_format = { type: 'json_object' };
  }
  return payload;
}

export async function callOpenRouterVision({
  model,
  system,
  userText,
  encodedImages,
  temperature = null,
  reasoningEffort = null,
  maxTokens = 4096,
  timeoutMs = 120000,
  maxRetries = 3,
  fallbackPricing = FALLBACK_PRICING_PER_M,
  env = process.env,
  cwd = null,
  fetchImpl = globalThis.fetch,
}) {
  const apiKey = resolveOpenRouterApiKey({ env, cwd });
  if (!apiKey) {
    throw new Error(
      'OPENROUTER_API_KEY is not configured. Run "npx getbrandon auth" (stored locally with 0600 permissions), add OPENROUTER_API_KEY to .env.local, run brandon_gates for zero-key checks, or pass dry_run: true (--dry-run).'
    );
  }

  const messages = buildMultimodalMessages({ system, userText, encodedImages });
  let useJsonResponseFormat = true;
  let activeTemperature =
    temperature != null && typeof temperature === 'number' && Number.isFinite(temperature)
      ? temperature
      : null;
  let activeReasoningEffort =
    typeof reasoningEffort === 'string' && reasoningEffort.trim() ? reasoningEffort.trim() : null;
  let transientAttempt = 0;

  while (true) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const payload = buildOpenRouterPayload({
        model,
        messages,
        maxTokens,
        temperature: activeTemperature,
        reasoningEffort: activeReasoningEffort,
        useJsonResponseFormat,
      });

      const startedAt = Date.now();
      const res = await fetchImpl(OPENROUTER_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://getbrandon.io',
          'X-Title': 'Brandon MCP Critic',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const latencyMs = Date.now() - startedAt;
      const text = await res.text();
      clearTimeout(timer);

      if (res.status === 400) {
        let stripped = false;
        if (useJsonResponseFormat && /response_format|json_object/i.test(text)) {
          useJsonResponseFormat = false;
          stripped = true;
        }
        if (activeTemperature !== null && /temperature/i.test(text)) {
          activeTemperature = null;
          stripped = true;
        }
        if (activeReasoningEffort !== null && /reasoning/i.test(text)) {
          activeReasoningEffort = null;
          stripped = true;
        }
        if (stripped) continue;
      }

      if (res.status === 429 || res.status >= 500) {
        const retryAfterSec = Number(res.headers?.get?.('retry-after'));
        const baseBackoff =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? retryAfterSec * 1000
            : Math.min(30000, 1500 * 2 ** transientAttempt);
        const jitter = Math.round(Math.random() * 400);
        const err = new Error(`OpenRouter HTTP ${res.status}: ${text.slice(0, 300)}`);
        if (transientAttempt < maxRetries) {
          transientAttempt++;
          await sleep(baseBackoff + jitter);
          continue;
        }
        throw err;
      }

      if (res.status === 401 || res.status === 403) {
        throw new Error(
          `OpenRouter authentication failed (HTTP ${res.status}): invalid or revoked OPENROUTER_API_KEY. Verify your key at https://openrouter.ai/keys`
        );
      }

      if (!res.ok) {
        throw new Error(`OpenRouter HTTP ${res.status}: ${text.slice(0, 400)}`);
      }

      const json = JSON.parse(text);
      const choice = json?.choices?.[0];
      let content = choice?.message?.content;
      if (Array.isArray(content)) {
        content = content
          .map((part) => (typeof part === 'string' ? part : part?.text || ''))
          .join('\n');
      }
      if (typeof content !== 'string' || !content.trim()) {
        const finishReason = choice?.finish_reason ? ` (finish_reason=${choice.finish_reason})` : '';
        throw new Error(`OpenRouter returned empty message content${finishReason}`);
      }

      const usage = json?.usage || {};
      const promptTokens = Number(usage.prompt_tokens ?? 0);
      const completionTokens = Number(usage.completion_tokens ?? 0);
      const totalTokens = Number(usage.total_tokens ?? promptTokens + completionTokens);
      const nativeCost = usage.cost ?? usage.total_cost ?? null;
      const { costUsd, costSource } = estimateCostUsd({
        model,
        promptTokens,
        completionTokens,
        nativeCost,
        fallbackPricing,
      });

      return {
        model,
        rawText: content,
        latencyMs,
        usage: {
          promptTokens,
          completionTokens,
          totalTokens,
          costUsd,
          costSource,
        },
      };
    } catch (err) {
      clearTimeout(timer);
      const isTransient =
        err.name === 'AbortError' ||
        /fetch failed|ECONNRESET|ETIMEDOUT|socket/i.test(err.message || '');
      if (isTransient && transientAttempt < maxRetries) {
        transientAttempt++;
        await sleep(1500 * 2 ** (transientAttempt - 1));
        continue;
      }
      throw err;
    }
  }
}

const GENERIC_CSS_FONTS = new Set([
  'sans-serif',
  'serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  '-apple-system',
  'blinkmacsystemfont',
  'emoji',
  'math',
  'fangsong',
  'inherit',
  'initial',
  'unset',
]);

const GENERIC_FONT_RULE_STOPWORDS = new Set([
  'display',
  'sans',
  'serif',
  'mono',
  'text',
  'body',
  'heading',
  'font',
  'fonts',
  'type',
  'typeface',
  'light',
  'regular',
  'medium',
  'bold',
  'italic',
  'variable',
  'thin',
  'black',
  'title',
  'brand',
  'system',
  'default',
  'custom',
  'primary',
  'secondary',
  'fallback',
  'web',
  'clean',
  'modern',
  'classic',
  'caption',
  'label',
  'impact',
  'ui',
]);

const BANS_GLASS_BLUR_RE =
  /\b(glassmorphism|frosted[- ]?glass|backdrop[- ]?filter|backdrop[- ]?blur|glass\s*\/\s*blur|glass\s+(?:cards?|panels?|surfaces?|effects?|overlays?|blur|ui|nav(?:bar)?s?|headers?|modals?|bars?|backgrounds?|containers?)|blur(?:red)?\s+(?:glass|backdrop))\b/i;

const BANS_PILL_BADGE_RE =
  /\b(pill[- ]?badges?|badge[- ]?pills?|eyebrow[- ]?pills?|status[- ]?pills?|floating[- ]?pills?|decorative[- ]?pills?|generic[- ]?pills?|pill[- ]?shaped\s+(?:badges?|tags?|chips?|labels?)|pill\s+(?:chips?|tags?)|rounded[- ]?full\s+(?:badges?|pills?|tags?|chips?))\b/i;

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function collectActiveFonts(auditSummary, fp) {
  const activeFonts = [];
  const seenLower = new Set();
  const pushFont = (raw) => {
    const name = String(raw || '').replace(/^['"]|['"]$/g, '').trim();
    if (!name) return;
    const lower = name.toLowerCase();
    if (seenLower.has(lower) || GENERIC_CSS_FONTS.has(lower)) return;
    seenLower.add(lower);
    activeFonts.push(name);
  };
  for (const f of auditSummary?.loadedFonts || []) pushFont(f);
  for (const f of fp.fonts?.loaded || []) pushFont(f);
  pushFont(fp.fonts?.h1);
  pushFont(fp.fonts?.body);
  for (const f of fp.fonts?.used || []) pushFont(f);
  return activeFonts;
}

function matchesBannedFont(bannedSlice, fontName, { hasFontContext }) {
  const candidates = [fontName];
  const withoutVariable = fontName.replace(/\s+variable$/i, '').trim();
  if (withoutVariable && withoutVariable.toLowerCase() !== fontName.toLowerCase()) {
    candidates.push(withoutVariable);
  }
  for (const candidate of candidates) {
    if (candidate.length < 3) continue;
    const escaped = escapeRegExp(candidate);
    const quotedRe = new RegExp(`(?:\`|["'])${escaped}(?:\`|["'])`, 'i');
    if (quotedRe.test(bannedSlice)) return true;
    if (!hasFontContext) continue;
    if (GENERIC_FONT_RULE_STOPWORDS.has(candidate.toLowerCase())) continue;
    const bareRe = new RegExp(`(?<![A-Za-z0-9-])${escaped}(?![A-Za-z0-9-])`, 'i');
    if (bareRe.test(bannedSlice)) return true;
  }
  return false;
}

/**
 * Evaluates measurable brand rules deterministically against Chrome DOM telemetry
 * (banned fonts, banned hex colors, drop shadows, glass/backdrop blur, pill badges,
 * gradient text, and placeholder leaks) at zero LLM cost.
 */
export function checkDeterministicBrandRules(brandRules, auditSummary, primaryScreen) {
  if (!brandRules?.active || !brandRules?.content) return [];
  const violations = [];
  const lines = brandRules.content.split(/\r?\n/);
  const fp = auditSummary?.fingerprint || {};
  const paletteUpper = (fp.palette || []).map((c) => String(c).toUpperCase());
  const activeFonts = collectActiveFonts(auditSummary, fp);
  const gateIds = new Set((auditSummary?.gates || []).map((g) => g.id));
  let inExceptionsSection = false;
  let inTypographySection = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const headingMatch = line.match(/^#{2,6}\s+(.+)$/);
    if (headingMatch) {
      inExceptionsSection = /\b(exceptions?|sign-?offs?|allow(?:list|ed)?)\b/i.test(headingMatch[1]);
      inTypographySection =
        !inExceptionsSection && /\b(typography|fonts?|typefaces?)\b/i.test(headingMatch[1]);
      continue;
    }
    if (line.startsWith('#') || inExceptionsSection) continue;
    if (/^[-*]?\s*(?:\*\*)?(?:ALLOW|EXCEPTION)\b/i.test(line)) continue;

    // Only inspect the prohibition slice starting at NEVER / FORBIDDEN / Do not / Don't
    // and stop before any positive MUST / ALLOW / APPROVED / INSTEAD USE clause so lines like
    // "MUST use #F7F8FA — NEVER use #0D0A1A" or "NEVER use Inter (MUST use Geist)" never flag approved tokens.
    const banMatch = line.match(/\b(NEVER|FORBIDDEN|DO\s+NOT|DON['’]T)\b/i);
    if (!banMatch) continue;

    const afterBan = line.slice(banMatch.index);
    const positiveClause = afterBan.search(/\b(?:MUST|ALLOW\s*:|APPROVED|INSTEAD\s+USE)\b/i);
    const bannedSlice = positiveClause > 0 ? afterBan.slice(0, positiveClause) : afterBan;
    const cleanRule = line.replace(/^[-*]\s*/, '');

    // 1. Banned hex colors present in audit fingerprint palette
    const hexMatches = [...bannedSlice.matchAll(/#[0-9A-Fa-f]{6}\b/g)].map((m) => m[0].toUpperCase());
    for (const hex of hexMatches) {
      if (paletteUpper.includes(hex)) {
        violations.push({
          severity: 'critical',
          rule: cleanRule,
          screen: primaryScreen,
          observation: `Forbidden palette color ${hex} detected in page fingerprint (${paletteUpper.join(', ')}).`,
          fix: `Replace ${hex} in your CSS tokens with an approved palette color from ${brandRules.filename}.`,
        });
      }
    }

    // 2. Banned fonts loaded or declared on rendered page elements
    if (activeFonts.length > 0) {
      const hasFontContext =
        inTypographySection || /\b(fonts?|typefaces?|font-family|typography)\b/i.test(line);
      for (const fontName of activeFonts) {
        if (matchesBannedFont(bannedSlice, fontName, { hasFontContext })) {
          violations.push({
            severity: 'critical',
            rule: cleanRule,
            screen: primaryScreen,
            observation: `Forbidden font family "${fontName}" detected on the rendered page (active fonts: ${activeFonts.join(', ')}).`,
            fix: `Remove "${fontName}" from @font-face / font-family declarations and use an approved typeface from ${brandRules.filename}.`,
          });
        }
      }
    }

    // 3. Forbidden heavy drop shadows when audit measured heavyShadowCount > 0
    if (/\bshadow/i.test(bannedSlice) && Number(fp.heavyShadowCount || 0) > 0) {
      violations.push({
        severity: 'critical',
        rule: cleanRule,
        screen: primaryScreen,
        observation: `Detected ${fp.heavyShadowCount} heavy drop shadow(s) on rendered elements.`,
        fix: 'Remove blurred box-shadow values and replace with flat hairline borders per your brand rules.',
      });
    }

    // 4. Forbidden glassmorphism / backdrop-filter blur when audit measured backdropBlurCount > 0
    if (BANS_GLASS_BLUR_RE.test(bannedSlice) && Number(fp.backdropBlurCount || 0) > 0) {
      violations.push({
        severity: 'critical',
        rule: cleanRule,
        screen: primaryScreen,
        observation: `Detected ${fp.backdropBlurCount} rendered element(s) using backdrop-filter blur / glassmorphism.`,
        fix: `Remove backdrop-filter / -webkit-backdrop-filter blur styles and use solid or hairline surfaces per ${brandRules.filename}.`,
      });
    }

    // 5. Forbidden generic pill badges when audit measured pillBadgeCount > 0
    if (BANS_PILL_BADGE_RE.test(bannedSlice) && Number(fp.pillBadgeCount || 0) > 0) {
      violations.push({
        severity: 'critical',
        rule: cleanRule,
        screen: primaryScreen,
        observation: `Detected ${fp.pillBadgeCount} pill badge element(s) on the rendered page.`,
        fix: `Remove decorative pill/badge chrome (or replace with plain typographic labels) per ${brandRules.filename}.`,
      });
    }

    // 6. Forbidden gradient text when audit measured gradientTextCount > 0
    if (/\bgradient/i.test(bannedSlice) && Number(fp.gradientTextCount || 0) > 0) {
      violations.push({
        severity: 'critical',
        rule: cleanRule,
        screen: primaryScreen,
        observation: `Detected ${fp.gradientTextCount} gradient-clipped text element(s).`,
        fix: 'Remove background-clip: text gradients and style headlines with solid brand ink tokens.',
      });
    }

    // 7. Placeholder/unfinished rule paired with unfinished launch gate
    if (/(lorem|placeholder|href="#")/i.test(bannedSlice) && gateIds.has('unfinished')) {
      violations.push({
        severity: 'critical',
        rule: cleanRule,
        screen: primaryScreen,
        observation: 'Placeholder copy or href="#" links were detected on the rendered page.',
        fix: 'Replace all placeholder text and href="#" links with real copy and working destinations.',
      });
    }
  }

  // Deduplicate by observation
  const seen = new Set();
  return violations.filter((v) => {
    const key = `${v.rule}|${v.observation}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Deterministic zero-cost simulator for `dry_run: true`.
 * Reflects real audit.mjs launch gates, defects, and measurable brandon.md violations.
 */
export function simulateDryRunVision({
  model,
  encodedImages,
  auditSummary,
  brandRules = null,
  system = '',
  userText = '',
  fallbackPricing = FALLBACK_PRICING_PER_M,
}) {
  const primaryScreen = encodedImages[0]?.filename || 'w1440-top.jpg';
  const mobileScreen =
    encodedImages.find((i) => i.filename.startsWith('w390-'))?.filename || primaryScreen;

  const failedGatesCount = Array.isArray(auditSummary?.gates) ? auditSummary.gates.length : 0;
  const advisoryDefectsCount = Array.isArray(auditSummary?.defects) ? auditSummary.defects.length : 0;
  const brandViolations = checkDeterministicBrandRules(brandRules, auditSummary, primaryScreen);
  const criticalBrandCount = brandViolations.filter((v) => v.severity === 'critical').length;

  // Deterministic score derived strictly from measured audit health
  let base = 7.45;
  base -= failedGatesCount * 0.9;
  base -= criticalBrandCount * 0.6;
  base -= Math.min(0.8, advisoryDefectsCount * 0.04);
  if ((auditSummary?.h1ToBodyRatioDesktop ?? 0) >= 2.2) base += 0.15;
  if (auditSummary?.hasSkipLink) base += 0.1;

  // Small deterministic model offset so ensemble dry-run exercises averaging cleanly
  const modelBias = model.includes('gemini') ? 0.1 : model.includes('gpt') ? -0.05 : 0;
  base = Number(Math.min(8.6, Math.max(2.2, base + modelBias)).toFixed(2));

  const pillars = {
    design: Number(Math.min(9.0, Math.max(2.0, base + 0.1)).toFixed(1)),
    usability: Number(Math.min(9.0, Math.max(2.0, base - (failedGatesCount > 0 ? 0.3 : 0))).toFixed(1)),
    creativity: Number(Math.min(9.0, Math.max(2.0, base - 0.1)).toFixed(1)),
    content: Number(Math.min(9.0, Math.max(2.0, base)).toFixed(1)),
  };
  const weighted = Number(
    (
      0.4 * pillars.design +
      0.3 * pillars.usability +
      0.2 * pillars.creativity +
      0.1 * pillars.content
    ).toFixed(2)
  );

  const checks = EFFECT_CHECKS_CATALOG.map((c) => {
    let status = 'pass';
    if (c.id === 1 && failedGatesCount > 0) status = 'fail';
    else if (c.id === 11 && advisoryDefectsCount > 6) status = 'weak';
    else if (weighted < 6.0 && c.id <= 4) status = 'weak';
    return {
      id: c.id,
      name: c.name,
      status,
      evidence: `[DRY-RUN] Evaluated ${c.id === 7 ? mobileScreen : primaryScreen} using audit.mjs telemetry.`,
    };
  });

  const topDefects = [];
  if (failedGatesCount > 0) {
    topDefects.push({
      rank: 1,
      severity: 'critical',
      pillar: 'usability',
      effect_check_id: 1,
      evidence_screen: primaryScreen,
      defect: `[DRY-RUN] Page failed ${failedGatesCount} deterministic launch gate(s), breaking finished presentation.`,
      fix: 'Resolve every failing launch gate before running visual polish.',
    });
  }
  if (advisoryDefectsCount > 0) {
    const sample = auditSummary.defects[0];
    topDefects.push({
      rank: topDefects.length + 1,
      severity: weighted < 6.46 ? 'major' : 'minor',
      pillar: 'design',
      effect_check_id: 11,
      evidence_screen: mobileScreen,
      defect: `[DRY-RUN] ${sample.criterion}: ${sample.message}`,
      fix: 'Address the reported markup, spacing, or responsive detail in source templates.',
    });
  }
  if (topDefects.length === 0) {
    topDefects.push({
      rank: 1,
      severity: 'minor',
      pillar: 'creativity',
      effect_check_id: 10,
      evidence_screen: primaryScreen,
      defect: '[DRY-RUN] No critical defects detected; run without dry_run for live multimodal visual critique.',
      fix: 'Run "npx getbrandon auth" (or add a vision API key to .env.local) and re-run without --dry-run for real calibrated visual scoring.',
    });
  }

  const payloadObj = {
    inferred_core_decision: '[DRY-RUN] Deterministic local simulation using real Chrome audit.mjs evidence.',
    effect_checks: checks,
    pillars,
    dev_criteria: {
      functionality: pillars.usability,
      semantics: pillars.usability,
      standards: pillars.usability,
      performance: base,
      animation_tech: 7.0,
      mobile: pillars.usability,
    },
    overall_score: weighted,
    jury_band: deriveJuryBand(weighted),
    summary: `[DRY-RUN] Simulated score from headless Chrome telemetry (no vision API call was made — not a real visual critique).`,
    brand_violations: brandViolations,
    top_defects: topDefects,
  };

  const rawText = JSON.stringify(payloadObj);
  const promptTokens =
    Math.round((system.length + userText.length) / 4) + encodedImages.length * 1000;
  const completionTokens = Math.round(rawText.length / 4);
  estimateCostUsd({ model, promptTokens, completionTokens, nativeCost: null, fallbackPricing });

  return {
    model,
    rawText,
    latencyMs: 1,
    usage: {
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      costUsd: 0,
      costSource: 'dry_run',
    },
  };
}
