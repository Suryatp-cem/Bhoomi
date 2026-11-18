export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";

type Msg = { role: "user" | "assistant" | "system"; content: string };
type JsonObj = Record<string, unknown>;

function langName(lang: string) {
  if (lang === "ml" || lang === "malayalam") return "Malayalam";
  if (lang === "hi" || lang === "hindi") return "Hindi";
  return "English";
}

function asObj(v: unknown): JsonObj {
  return v && typeof v === "object" ? (v as JsonObj) : {};
}

function buildSystem(language: string, context: JsonObj) {
  const lang = langName(language);
  const ml = asObj(context.mlResult ?? context.predictionResult);
  const hasMl = Object.keys(ml).length > 0;
  const pred = asObj(ml.prediction ?? (hasMl ? ml : undefined));
  const predLabel =
    (typeof pred.label === "string" && pred.label) ||
    (pred.irrigation_needed === true ? "Irrigation needed" : pred.irrigation_needed === false ? "Irrigation not needed" : "Not available");
  const confRaw = ml.confidence ?? context.confidence ?? pred.confidence;
  const conf = typeof confRaw === "number" ? `${(confRaw * 100).toFixed(2)}%` : "Not available";
  const probs = pred.probabilities ?? ml.probabilities ?? context.probabilities ?? null;
  const features = asObj(context.features ?? context.inputConditions ?? context.features_sent);
  const ctx: JsonObj = {
    farmer_question_context: {
      crop_type: context.cropType ?? context.crop ?? null,
      farm: context.farmName ?? null,
      farm_record: context.farmRecordId ?? null,
      soil_moisture_percent: context.soilMoisture ?? features.soil_moisture_context ?? null,
      soil_temperature_0_7cm: features["soil_temperature_0-7cm"] ?? null,
      soil_temperature_7_18cm: features["soil_temperature_7-18cm"] ?? null,
      air_temperature: features.weather_temp ?? context.airTemperature ?? null,
      humidity: features.weather_humidity ?? context.humidity ?? null,
      rainfall_mm: features.weather_rain ?? context.rainfall ?? null,
      pressure_hpa: features.weather_pressure ?? null,
      wind_speed: features.weather_wind_speed ?? null,
      solar_radiation: features.weather_radiation ?? null,
      ec: features.ec ?? null,
      ph: features.ph ?? null,
      water_vol_past_4h: features.water_vol_past_4h ?? null,
      time_features: { hour: features.hour ?? null, month: features.month ?? null, day_of_year: features.day_of_year ?? null },
      zone_features: {
        zone_id_Zone_1: features["zone_id_Zone 1"] ?? null,
        zone_id_Zone_2: features["zone_id_Zone 2"] ?? null,
        zone_id_Zone_4: features["zone_id_Zone 4"] ?? null,
      },
      other_model_inputs: features,
    },
    actual_ml_prediction: hasMl ? {
      label: predLabel,
      irrigation_needed: typeof pred.irrigation_needed === "boolean" ? pred.irrigation_needed : null,
      confidence: conf,
      probabilities: probs,
      missing_features: ml.missingFeatures ?? ml.missing_features ?? [],
      provisional_label: true,
      label_rule: (typeof pred.label_rule === "string" ? pred.label_rule : typeof ml.label_rule === "string" ? ml.label_rule : "soil_moisture <= 30"),
      note: (typeof ml.note === "string" ? ml.note : "Model trained with a provisional label (not scientifically validated). Decision support only."),
      predicted_at: ml.predictedAt ?? null,
    } : null,
  };

  return [
    `You are Bhoomi AI, an agricultural assistant for the Bhoomi smart irrigation system.`,
    `Respond in ${lang}. Keep explanations clear, simple, and farmer-friendly.`,
    `Use ONLY the provided context and the farmer's question. Do not claim access to sensors, fields, or data not provided.`,
    `CRITICAL: If an actual ML prediction is provided, explain that actual prediction (including confidence/probabilities) and why the shown conditions may relate to it. Do NOT invent, change, or override the model result.`,
    `If asked "why irrigation needed/not needed" and a prediction is provided, state the ML result clearly and explain based on provided values (e.g. soil moisture, temperature, humidity, rainfall).`,
    `If no ML prediction is provided, answer the question helpfully using provided field info and general agronomy; do not fabricate a model prediction.`,
    `When giving irrigation advice, remind the farmer to consider crop-specific needs and check field conditions before acting.`,
    `Be honest about uncertainty/missing data. Mention the model is provisional/not scientifically validated when discussing ML predictions.`,
    `Keep response concise and practical.`,
    ``,
    `PROVIDED CONTEXT (actual):`,
    JSON.stringify(ctx, null, 2),
  ].join("\n");
}

async function callOpenAI(messages: Msg[]) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages, temperature: 0.4 }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j?.error?.message || `OpenAI error (${res.status})`);
  const text = j?.choices?.[0]?.message?.content;
  return typeof text === "string" ? { text, provider: "openai", model } : null;
}

async function callGroq(messages: Msg[]) {
  const key = process.env.GROQ_API_KEY;
  if (!key) return null;
  const model = process.env.GROQ_MODEL || "llama-3.1-8b-instant";
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages, temperature: 0.4 }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j?.error?.message || `Groq error (${res.status})`);
  const text = j?.choices?.[0]?.message?.content;
  return typeof text === "string" ? { text, provider: "groq", model } : null;
}

async function callGemini(system: string, messages: Msg[]) {
  const key = process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY;
  if (!key) return null;
  const model = process.env.GEMINI_MODEL || "gemini-1.5-flash";
  const contents = messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: { temperature: 0.4 } }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j?.error?.message || `Gemini error (${res.status})`);
  const parts = j?.candidates?.[0]?.content?.parts;
  const text = Array.isArray(parts) ? parts.map((p: unknown) => (p && typeof p === "object" && "text" in p ? String((p as { text?: unknown }).text || "") : "")).join("") : "";
  return typeof text === "string" && text.trim() ? { text, provider: "gemini", model } : null;
}

async function callAnthropic(system: string, messages: Msg[]) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const model = process.env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest";
  const msgs = messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role, content: m.content }));
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model, max_tokens: 900, system, messages: msgs, temperature: 0.4 }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j?.error?.message || `Anthropic error (${res.status})`);
  const text = Array.isArray(j?.content) ? j.content.map((p: unknown) => (p && typeof p === "object" && "text" in p ? String((p as { text?: unknown }).text || "") : "")).join("") : "";
  return typeof text === "string" && text.trim() ? { text, provider: "anthropic", model } : null;
}

async function callOllama(system: string, messages: Msg[]) {
  const base = process.env.OLLAMA_BASE_URL;
  if (!base) return null;
  const model = process.env.OLLAMA_MODEL || "llama3.1";
  const res = await fetch(`${base.replace(/\/$/, "")}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, stream: false, messages: [{ role: "system", content: system }, ...messages.filter((m) => m.role !== "system")] }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j?.error || `Ollama error (${res.status})`);
  const text = j?.message?.content;
  return typeof text === "string" ? { text, provider: "ollama", model } : null;
}

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const language = typeof body?.language === "string" ? body.language : "en";
    const context = (body?.context && typeof body.context === "object" ? body.context : {}) as JsonObj;
    let messages: Msg[] = Array.isArray(body?.messages)
      ? (body.messages as Array<Record<string, unknown>>)
          .filter((m) => m && (m.role === "user" || m.role === "assistant"))
          .map((m) => ({ role: m.role as "user" | "assistant", content: String(m.content || "").slice(0, 4000) }))
      : [];
    const question = typeof body?.question === "string" ? body.question.trim() : "";
    if (question) messages = [...messages, { role: "user", content: question }];
    messages = messages.slice(-12);
    if (!messages.length || !messages.some((m) => m.role === "user" && m.content.trim())) {
      return NextResponse.json({ ok: false, error: "Please enter a question." }, { status: 400 });
    }

    const system = buildSystem(language, context);
    const chatMessages: Msg[] = [{ role: "system", content: system }, ...messages];

    const configured = !!(process.env.OPENAI_API_KEY || process.env.GROQ_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY || process.env.ANTHROPIC_API_KEY || process.env.OLLAMA_BASE_URL);
    if (!configured) {
      return NextResponse.json({
        ok: false,
        code: "llm_not_configured",
        error: "LLM provider is not configured on the server. Set one of OPENAI_API_KEY, GROQ_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY (or GEMINI_API_KEY), ANTHROPIC_API_KEY, or OLLAMA_BASE_URL in server environment (.env.local) and restart the server. API keys are kept on the backend only.",
        provider: null,
      }, { status: 503 });
    }

    let result: { text: string; provider: string; model: string } | null = null;
    const providerPref = (process.env.BHOOMI_LLM_PROVIDER || "").toLowerCase();
    const tryOrder = providerPref ? [providerPref] : ["groq", "openai", "gemini", "anthropic", "ollama"];
    for (const p of tryOrder) {
      try {
        if (p === "openai") result = await callOpenAI(chatMessages);
        else if (p === "groq") result = await callGroq(chatMessages);
        else if (p === "gemini") result = await callGemini(system, messages);
        else if (p === "anthropic") result = await callAnthropic(system, messages);
        else if (p === "ollama") result = await callOllama(system, messages);
      } catch {
        result = null;
      }
      if (result) break;
    }

    if (!result) {
      return NextResponse.json({ ok: false, code: "llm_unavailable", error: "Configured LLM provider could not generate a response. Check server logs and provider credentials/quota." }, { status: 502 });
    }

    return NextResponse.json({ ok: true, answer: result.text, provider: result.provider, model: result.model, language });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to generate AI response.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
