// Tagging configurations evaluated in AC1 (holdout60 blind review, /ac1test questionnaire).
// Prices: research/retrieval/formal-study/pricing/pricing-catalog.v1.json (verified 2026-10).
// Costs computed from them are estimates, not invoices.

export const TAGGING_CONFIGS = {
  flash: {
    provider: "deepseek",
    model: "deepseek-flash",
    reasoningEffort: null,
    request: { temperature: 0, thinking: { type: "disabled" }, reasoning_effort: "none" },
    pricing: { input: 0.3, cachedInput: 0.006, output: 1.2 },
  },
  "luna-low": {
    provider: "openai",
    model: "gpt-6-luna",
    reasoningEffort: "low",
    request: { omit_temperature: true, reasoning_effort: "low" },
    pricing: { input: 0.1, cachedInput: 0.01, output: 0.5 },
  },
  "luna-medium": {
    provider: "openai",
    model: "gpt-6-luna",
    reasoningEffort: "medium",
    request: { omit_temperature: true, reasoning_effort: "medium" },
    pricing: { input: 0.1, cachedInput: 0.01, output: 0.5 },
  },
};

/**
 * 1.4 publishing rule (Daniel, 2026-12-10): a tag is shown when every one of these
 * configurations proposed it. Blind review (holdout60): 96% 合适, 1% clearly wrong,
 * 1.7 tags per quote. All votes are stored, so the rule can change without re-running.
 *
 * Themes (Daniel, 2026-12-10, trial): one vote is enough. Missing a theme hides the
 * quote from that filter, which is worse than an extra, skippable theme. Rhetoric and
 * technique still need both votes.
 */
export const PUBLISH_CONFIGS = ["flash", "luna-low"];
export const PUBLISH_MIN_VOTES = 2;
export const PUBLISH_MIN_VOTES_BY_DIMENSION = { theme: 1 };

export const PROMPT_SETTINGS = {
  dimensions: ["theme", "rhetoric", "technique"],
  themeScope: "full",
  evidence: true,
  batchSize: 20,
};

export function estimateUsd(pricing, usage) {
  const input = usage.input_tokens ?? 0;
  const cached = Math.min(usage.cached_tokens ?? 0, input);
  const output = usage.output_tokens ?? 0;
  return ((input - cached) * pricing.input + cached * pricing.cachedInput + output * pricing.output) / 1e6;
}
