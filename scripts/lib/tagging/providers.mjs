// Model API calls for tagging. Request bodies match research/annotation-competition/src/providers.mjs.
// API keys come from the environment and are never logged.

function requireEnv(env, name) {
  const value = env[name];
  if (!value) throw new Error(`STOP: ${name} is not set`);
  return value;
}

function usageFrom(body) {
  const u = body?.usage ?? {};
  const n = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return {
    input_tokens: n(u.prompt_tokens),
    output_tokens: n(u.completion_tokens),
    reasoning_tokens: n(u.completion_tokens_details?.reasoning_tokens ?? u.reasoning_tokens),
    cached_tokens: n(u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens),
  };
}

async function postJson(url, apiKey, body, timeoutMs, provider) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      const err = new Error(`${provider} HTTP ${res.status}: ${text.slice(0, 200)}`);
      err.status = res.status;
      throw err;
    }
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
  }
}

export function createProvider(config, { env = process.env, timeoutMs = 300000 } = {}) {
  if (config.provider === "openai") {
    const root = (env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
    return async ({ system, user, schema }) => {
      const body = {
        model: config.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { name: "quote_annotation", strict: true, schema },
        },
      };
      if (config.request.omit_temperature !== true) body.temperature = config.request.temperature ?? 0;
      if (config.request.reasoning_effort) body.reasoning_effort = config.request.reasoning_effort;
      const res = await postJson(`${root}/chat/completions`, requireEnv(env, "OPENAI_API_KEY"), body, timeoutMs, "openai");
      return { text: res?.choices?.[0]?.message?.content ?? "", usage: usageFrom(res), model: res?.model ?? config.model };
    };
  }
  if (config.provider === "deepseek") {
    const root = (env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/$/, "");
    return async ({ system, user, quoteCount }) => {
      const body = {
        model: config.model,
        temperature: config.request.temperature ?? 0,
        max_tokens: 256 + 220 * quoteCount,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        response_format: { type: "json_object" },
        thinking: { type: config.request.thinking?.type ?? "disabled" },
        reasoning_effort: config.request.reasoning_effort ?? "none",
      };
      const res = await postJson(`${root}/chat/completions`, requireEnv(env, "DEEPSEEK_API_KEY"), body, timeoutMs, "deepseek");
      return { text: res?.choices?.[0]?.message?.content ?? "", usage: usageFrom(res), model: res?.model ?? config.model };
    };
  }
  throw new Error(`STOP: unknown provider ${config.provider}`);
}
