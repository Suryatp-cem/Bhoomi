export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import {
  checkGeminiHealth,
  detectAiConfig,
  getRuntimeLlmEnv,
  isPlaceholderKey,
  isSarvamQuotaExhausted,
  markSarvamQuotaExhausted,
  sanitizeProviderError,
} from "@/lib/aiChat";

export async function GET() {
  const env = getRuntimeLlmEnv();
  const cfg = detectAiConfig(env);

  if (cfg.configuredProviders.length === 0) {
    const reason =
      cfg.sarvamKeyStatus === "placeholder"
        ? "SARVAM_API_KEY in .env.local is still a placeholder value and GEMINI_API_KEY is not set."
        : "No AI provider API key is configured on the server. Set GEMINI_API_KEY (free tier at https://aistudio.google.com/apikey) in .env.local.";

    return NextResponse.json(
      {
        ok: false,
        provider_configured: false,
        provider: cfg.preferredProvider || "gemini",
        configured_providers: [],
        gemini_configured: false,
        gemini_model: cfg.geminiModel,
        sarvam_key_status: cfg.sarvamKeyStatus,
        sarvam_credits_exhausted: false,
        model: cfg.geminiModel,
        api_connectivity: cfg.sarvamKeyStatus === "placeholder" ? "Placeholder Key" : "Not configured",
        error: reason,
      },
      { status: 200 }
    );
  }

  const active = cfg.primaryProvider!;
  let connectivity: "Connected" | "Failed" = "Failed";
  let errorDetail: string | null = null;
  let model = active === "gemini" ? cfg.geminiModel : cfg.sarvamModel;

  try {
    if (active === "sarvam") {
      if (isSarvamQuotaExhausted(env)) {
        connectivity = "Failed";
        errorDetail = "No credits available on Sarvam AI account (402) — add GEMINI_API_KEY in .env.local for free-tier chat.";
      } else {
        const key = (env.SARVAM_API_KEY || "").trim();
        const subscriptionKey = (env.SARVAM_SUBSCRIPTION_KEY || "").trim();
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (!isPlaceholderKey(subscriptionKey)) headers["api-subscription-key"] = subscriptionKey;
        if (!isPlaceholderKey(key)) {
          headers["Authorization"] = `Bearer ${key}`;
          if (!headers["api-subscription-key"]) headers["api-subscription-key"] = key;
        }

        const res = await fetch(`${cfg.sarvamBaseUrl}/v1/chat/completions`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            model: cfg.sarvamModel,
            messages: [{ role: "user", content: "Hello" }],
            temperature: 0.1,
            max_tokens: 5,
          }),
          signal: AbortSignal.timeout(10000),
        });

        if (res.ok) {
          connectivity = "Connected";
        } else {
          const j = await res.json().catch(() => ({}));
          const rawMsg = typeof j?.error?.message === "string" ? j.error.message : `API returned status ${res.status}`;
          connectivity = "Failed";
          if (res.status === 402) {
            markSarvamQuotaExhausted(env);
            errorDetail = "No credits available on Sarvam AI account (402) — add GEMINI_API_KEY in .env.local for free-tier chat.";
          } else {
            errorDetail =
              res.status === 401 || res.status === 403
                ? `Invalid Sarvam API key (${res.status})`
                : res.status === 429
                  ? "Rate limit reached (429)"
                  : sanitizeProviderError(rawMsg);
          }
        }
      }
    } else if (active === "openai") {
      model = (env.OPENAI_MODEL || "gpt-4o-mini").trim();
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.OPENAI_API_KEY}` },
        body: JSON.stringify({ model, messages: [{ role: "user", content: "Hi" }], max_tokens: 5 }),
        signal: AbortSignal.timeout(10000),
      });
      connectivity = res.ok ? "Connected" : "Failed";
      if (!res.ok) errorDetail = `OpenAI returned status ${res.status}`;
    } else if (active === "groq") {
      model = (env.GROQ_MODEL || "llama-3.1-8b-instant").trim();
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.GROQ_API_KEY}` },
        body: JSON.stringify({ model, messages: [{ role: "user", content: "Hi" }], max_tokens: 5 }),
        signal: AbortSignal.timeout(10000),
      });
      connectivity = res.ok ? "Connected" : "Failed";
      if (!res.ok) errorDetail = `Groq returned status ${res.status}`;
    } else if (active === "gemini") {
      const health = await checkGeminiHealth(env);
      model = health.model;
      connectivity = health.ok ? "Connected" : "Failed";
      errorDetail = health.error;
    } else if (active === "anthropic") {
      model = (env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest").trim();
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": String(env.ANTHROPIC_API_KEY || ""),
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({ model, max_tokens: 5, messages: [{ role: "user", content: "Hi" }] }),
        signal: AbortSignal.timeout(10000),
      });
      connectivity = res.ok ? "Connected" : "Failed";
      if (!res.ok) errorDetail = `Anthropic returned status ${res.status}`;
    } else if (active === "ollama") {
      model = (env.OLLAMA_MODEL || "llama3.1").trim();
      const base = (env.OLLAMA_BASE_URL || "").trim().replace(/\/$/, "");
      const res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(5000) });
      connectivity = res.ok ? "Connected" : "Failed";
      if (!res.ok) errorDetail = `Ollama returned status ${res.status}`;
    }
  } catch (e) {
    connectivity = "Failed";
    errorDetail = sanitizeProviderError(e instanceof Error ? e.message : "Unknown error");
  }

  return NextResponse.json(
    {
      ok: connectivity === "Connected",
      provider_configured: true,
      provider: active,
      configured_providers: cfg.configuredProviders,
      gemini_configured: cfg.geminiKeyStatus === "configured",
      sarvam_configured: cfg.sarvamKeyStatus === "configured",
      sarvam_credits_exhausted: isSarvamQuotaExhausted(env),
      model,
      api_connectivity: connectivity,
      error: errorDetail,
    },
    { status: 200 }
  );
}
