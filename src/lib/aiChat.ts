import fs from "node:fs";
import path from "node:path";
import { ApiError, GoogleGenAI } from "@google/genai";
import { SarvamAI, SarvamAIClient, SarvamAIEnvironment, SarvamAIError } from "sarvamai";

export type ChatMsg = { role: "user" | "assistant" | "system"; content: string };
export type JsonObj = Record<string, unknown>;
export type SupportedChatLang = "en" | "hi" | "kn";

export type ConfiguredProviderId =
  | "sarvam"
  | "openai"
  | "groq"
  | "gemini"
  | "anthropic"
  | "ollama";

export type AiConfigStatus = {
  preferredProvider: string | null;
  configuredProviders: ConfiguredProviderId[];
  primaryProvider: ConfiguredProviderId | null;
  sarvamKeyStatus: "missing" | "placeholder" | "configured";
  sarvamCreditsExhausted: boolean;
  sarvamModel: string;
  sarvamBaseUrl: string;
  geminiKeyStatus: "missing" | "placeholder" | "configured";
  geminiModel: string;
};

const SARVAM_COOLDOWN_MS = 15 * 60 * 1000;
let sarvamExhaustedCache: { key: string; untilMs: number } | null = null;

function sarvamActiveKey(env: NodeJS.ProcessEnv): string {
  return (env.SARVAM_SUBSCRIPTION_KEY || env.SARVAM_API_KEY || "").trim();
}

export function isSarvamQuotaExhausted(env: NodeJS.ProcessEnv = getRuntimeLlmEnv()): boolean {
  const key = sarvamActiveKey(env);
  if (!key || !sarvamExhaustedCache) return false;
  if (sarvamExhaustedCache.key !== key) return false;
  if (Date.now() >= sarvamExhaustedCache.untilMs) {
    sarvamExhaustedCache = null;
    return false;
  }
  return true;
}

export function markSarvamQuotaExhausted(env: NodeJS.ProcessEnv = getRuntimeLlmEnv()): void {
  const key = sarvamActiveKey(env);
  if (!key) return;
  sarvamExhaustedCache = { key, untilMs: Date.now() + SARVAM_COOLDOWN_MS };
}

export function resetSarvamCooldownForTests(): void {
  sarvamExhaustedCache = null;
}

export type LlmCallResult =
  | { ok: true; text: string; provider: ConfiguredProviderId; model: string }
  | { ok: false; status: number; code: string; error: string; provider?: ConfiguredProviderId };

export function normalizeChatLang(lang: string | null | undefined): SupportedChatLang {
  const v = (lang || "").trim().toLowerCase();
  if (v === "hi" || v === "hi-in" || v === "hindi") return "hi";
  if (v === "kn" || v === "kn-in" || v === "kannada") return "kn";
  return "en";
}

export function langDisplayName(lang: string | null | undefined): string {
  const code = normalizeChatLang(lang);
  if (code === "hi") return "Hindi (हिन्दी)";
  if (code === "kn") return "Kannada (ಕನ್ನಡ)";
  return "English";
}

export function toSarvamBcp47(lang: string | null | undefined): "en-IN" | "hi-IN" | "kn-IN" {
  const code = normalizeChatLang(lang);
  if (code === "hi") return "hi-IN";
  if (code === "kn") return "kn-IN";
  return "en-IN";
}

export function isPlaceholderKey(raw: string | null | undefined): boolean {
  const v = (raw || "").trim();
  if (!v) return true;
  if (/^(your[_-]|replace[_-]|insert[_-]|changeme|placeholder|example|dummy|test[_-]key)/i.test(v)) return true;
  if (/(api_key_here|your_key|_here)$/i.test(v)) return true;
  if (/^x{6,}$/i.test(v)) return true;
  return false;
}

export function sanitizeProviderError(message: string): string {
  return message
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/api-subscription-key\s*:\s*[^\s,;]+/gi, "api-subscription-key: [REDACTED]")
    .replace(/x-goog-api-key\s*:\s*[^\s,;]+/gi, "x-goog-api-key: [REDACTED]")
    .replace(/([?&]key=)[^&\s]+/gi, "$1[REDACTED]")
    .replace(/\bAQ\.[A-Za-z0-9._-]{12,}/g, "[REDACTED_KEY]")
    .replace(/\bAIza[A-Za-z0-9._-]{12,}/g, "[REDACTED_KEY]")
    .replace(/\bsk_[A-Za-z0-9._-]{12,}/g, "[REDACTED_KEY]")
    .slice(0, 400);
}

const RUNTIME_LLM_KEYS = new Set([
  "LLM_PROVIDER",
  "BHOOMI_LLM_PROVIDER",
  "SARVAM_API_KEY",
  "SARVAM_SUBSCRIPTION_KEY",
  "SARVAM_MODEL",
  "SARVAM_BASE_URL",
  "OPENAI_API_KEY",
  "OPENAI_MODEL",
  "GROQ_API_KEY",
  "GROQ_MODEL",
  "GEMINI_API_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "GEMINI_MODEL",
  "GEMINI_TTS_MODEL",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_MODEL",
  "OLLAMA_BASE_URL",
  "OLLAMA_MODEL",
]);

/**
 * Reads fresh LLM settings from `.env.local` at runtime (outside tests) so
 * saving a valid API key in `.env.local` takes effect immediately even if the
 * long-running Next.js server has not been restarted yet.
 */
export function getRuntimeLlmEnv(baseEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  if (baseEnv.NODE_ENV === "test") return baseEnv;
  const merged: NodeJS.ProcessEnv = { ...baseEnv };
  for (const filename of [".env", ".env.local"]) {
    try {
      const envPath = path.join(/* turbopackIgnore: true */ process.cwd(), filename);
      if (!fs.existsSync(envPath)) continue;
      const raw = fs.readFileSync(envPath, "utf8");
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eq = trimmed.indexOf("=");
        if (eq <= 0) continue;
        const key = trimmed.slice(0, eq).trim();
        if (!RUNTIME_LLM_KEYS.has(key)) continue;
        const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
        if (filename === ".env.local" || !merged[key]) {
          merged[key] = val;
        }
      }
    } catch {
      // Non-fatal: fall back to process.env
    }
  }
  return merged;
}

export function detectAiConfig(env: NodeJS.ProcessEnv = getRuntimeLlmEnv()): AiConfigStatus {
  const sarvamRaw = (env.SARVAM_SUBSCRIPTION_KEY || env.SARVAM_API_KEY || "").trim();
  const sarvamKeyStatus: AiConfigStatus["sarvamKeyStatus"] = !sarvamRaw
    ? "missing"
    : isPlaceholderKey(sarvamRaw)
      ? "placeholder"
      : "configured";
  const sarvamCreditsExhausted = sarvamKeyStatus === "configured" && isSarvamQuotaExhausted(env);

  const geminiRaw = (env.GOOGLE_GENERATIVE_AI_API_KEY || env.GEMINI_API_KEY || "").trim();
  const geminiKeyStatus: AiConfigStatus["geminiKeyStatus"] = !geminiRaw
    ? "missing"
    : isPlaceholderKey(geminiRaw)
      ? "placeholder"
      : "configured";

  const configuredProviders: ConfiguredProviderId[] = [];
  if (geminiKeyStatus === "configured") configuredProviders.push("gemini");
  if (!isPlaceholderKey(env.OPENAI_API_KEY)) configuredProviders.push("openai");
  if (!isPlaceholderKey(env.GROQ_API_KEY)) configuredProviders.push("groq");
  if (!isPlaceholderKey(env.ANTHROPIC_API_KEY)) configuredProviders.push("anthropic");
  if ((env.OLLAMA_BASE_URL || "").trim()) configuredProviders.push("ollama");
  if (sarvamKeyStatus === "configured") configuredProviders.push("sarvam");

  const preferredRaw = (env.BHOOMI_LLM_PROVIDER || env.LLM_PROVIDER || "").trim().toLowerCase();
  const preferredProvider = preferredRaw || null;
  const preferredTyped = preferredProvider as ConfiguredProviderId | null;

  let primaryProvider: ConfiguredProviderId | null = null;
  if (preferredTyped && configuredProviders.includes(preferredTyped)) {
    // If Sarvam is preferred on paper but exhausted (402), auto-prioritize Gemini or another healthy provider.
    if (preferredTyped === "sarvam" && sarvamCreditsExhausted && configuredProviders.some((p) => p !== "sarvam")) {
      primaryProvider = configuredProviders.find((p) => p !== "sarvam") ?? "sarvam";
    } else {
      primaryProvider = preferredTyped;
    }
  } else {
    primaryProvider = configuredProviders[0] ?? null;
  }

  return {
    preferredProvider,
    configuredProviders,
    primaryProvider,
    sarvamKeyStatus,
    sarvamCreditsExhausted,
    sarvamModel: (env.SARVAM_MODEL || "sarvam-105b").trim() || "sarvam-105b",
    sarvamBaseUrl: (env.SARVAM_BASE_URL || "https://api.sarvam.ai").trim().replace(/\/+$/, ""),
    geminiKeyStatus,
    geminiModel: (env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim() || "gemini-3.5-flash-lite",
  };
}

function asObj(v: unknown): JsonObj {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as JsonObj) : {};
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function numOrNull(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export function buildBhoomiSystemPrompt(language: string, context: JsonObj): string {
  const langCode = normalizeChatLang(language);
  const lang = langDisplayName(langCode);

  const result = asObj(context.result);
  const resultWater = asObj(result.water);
  const resultFao = asObj(result.fao);
  const explanation = asObj(result.explanation);
  const ml = asObj(context.mlResult ?? context.predictionResult ?? result.ml ?? context.ml);
  const hasMl = Object.keys(ml).length > 0;
  const pred = asObj(ml.prediction ?? (hasMl ? ml : undefined));
  const predBool =
    typeof pred.irrigation_needed === "boolean"
      ? pred.irrigation_needed
      : typeof ml.irrigation_required === "boolean"
        ? ml.irrigation_required
        : null;
  const predLabel =
    (typeof pred.label === "string" && pred.label) ||
    (predBool === true
      ? "Irrigation required"
      : predBool === false
        ? "Irrigation not required"
        : "Not available");
  const confRaw = numOrNull(ml.confidence ?? context.confidence ?? pred.confidence ?? ml.irrigation_probability);
  const conf = confRaw != null ? `${(confRaw <= 1 ? confRaw * 100 : confRaw).toFixed(1)}%` : "Not available";

  const features = asObj(context.features ?? context.inputConditions ?? context.features_sent ?? context.inputs);
  const farm = asObj(context.farm);
  const weather = asObj(context.weatherData ?? context.weather ?? result.inputs);
  const waterAvail = asObj(context.waterAvailability ?? context.water_availability_details);
  const schedule = asObj(context.scheduleResult ?? context.schedule);
  const scheduleSlots = asArray(schedule.slots ?? context.scheduleSlots).slice(0, 12);
  const overdueAlerts = asArray(context.overdueSchedules ?? context.overdueAlerts).slice(0, 8);
  const historyEvents = asArray(context.historyEvents).slice(0, 10);
  const scheduleStats = asObj(context.scheduleStats ?? context.performanceStats);
  const lastIrrigation = asObj(context.lastIrrigation);
  const allFarmsList = asArray(context.allFarms);
  const totalFarmsCount =
    typeof context.totalFarmsCount === "number"
      ? context.totalFarmsCount
      : allFarmsList.length > 0
        ? allFarmsList.length
        : null;

  const decision = typeof result.decision === "string" ? result.decision : null;

  const structuredContext: JsonObj = {
    farmer_account: {
      farmer_name: context.farmerName ?? null,
      total_registered_farms: totalFarmsCount,
      all_registered_farms: allFarmsList,
    },
    farm_and_crop: {
      farm_record_id: context.farmRecordId ?? farm.id ?? features.farm_record_id ?? null,
      farm_name: context.farmName ?? farm.farm_name ?? null,
      location: farm.location ?? weather.location ?? features.location ?? null,
      crop_type: context.cropType ?? context.crop ?? features.crop_name ?? farm.crop_name ?? null,
      growth_stage: features.growth_stage ?? farm.growth_stage ?? null,
      soil_type: features.soil_type ?? farm.soil_type ?? null,
      farm_area: features.farm_area ?? farm.farm_area ?? null,
      area_unit: farm.area_unit ?? features.area_unit ?? null,
    },
    soil_and_sensor_readings: {
      soil_moisture_percent:
        context.soilMoisture ?? features.soil_moisture ?? features.soil_moisture_context ?? null,
      soil_temperature_c:
        features.soil_temperature ?? features["soil_temperature_0-7cm"] ?? null,
      soil_ph: features.soil_ph ?? features.ph ?? null,
      soil_ec: features.soil_ec ?? features.ec ?? null,
      recorded_at: context.sensorRecordedAt ?? null,
    },
    weather_and_rainfall: {
      air_temperature_c:
        weather.air_temperature ?? features.weather_temp ?? features.air_temperature ?? context.airTemperature ?? null,
      humidity_percent:
        weather.air_humidity ?? features.weather_humidity ?? features.air_humidity ?? context.humidity ?? null,
      wind_speed_ms:
        weather.wind_speed ?? features.weather_wind_speed ?? features.wind_speed ?? null,
      rainfall_today_mm:
        weather.rainfall_today ?? features.weather_rain ?? features.rainfall_today ?? context.rainfall ?? null,
      forecast_rainfall_24h_mm:
        weather.forecast_rainfall_24h ?? features.forecast_rainfall_24h ?? null,
      forecast_temperature_c: weather.forecast_temperature ?? null,
      et0_mm_per_day:
        weather.et0_mm ?? features.et0_mm ?? resultFao.et0_mm ?? null,
      weather_source:
        weather.source ?? features.weather_source ?? null,
    },
    latest_irrigation_prediction: hasMl || decision
      ? {
          assessment_decision: decision,
          priority: result.priority ?? null,
          headline: result.headline ?? null,
          summary: result.summary ?? null,
          next_check: result.next_check ?? null,
          ml_prediction_label: predLabel,
          irrigation_needed: predBool,
          irrigation_probability_or_confidence: conf,
          ml_threshold_pct: ml.threshold ?? null,
          missing_features: ml.missingFeatures ?? ml.missing_features ?? ml.missing ?? [],
          warnings: ml.warnings ?? [],
          detailed_explanation: Object.keys(explanation).length > 0 ? explanation : null,
          provisional_note:
            typeof ml.note === "string"
              ? ml.note
              : "ML model provides decision support alongside soil, crop, and weather data.",
        }
      : null,
    estimated_water_and_infrastructure: {
      recommended_water_mm:
        resultWater.recommended_mm ?? ml.irrigation_amount_mm ?? null,
      recommended_water_litres:
        resultWater.recommended_litres ?? ml.water_litres ?? resultFao.gross_litres ?? null,
      fao_net_irrigation_mm: resultFao.net_irrigation_mm ?? null,
      fao_gross_irrigation_mm: resultFao.gross_irrigation_mm ?? null,
      usable_available_water_litres:
        resultWater.actual_available_water_litres ??
        schedule.water_available_litres ??
        waterAvail.available_water_qty ??
        null,
      scheduled_water_litres:
        schedule.total_water_litres ?? resultWater.scheduled_litres ?? null,
      remaining_water_litres:
        schedule.remaining_water_litres ?? null,
      water_deficit_litres:
        schedule.water_deficit_litres ?? resultWater.water_deficit_litres ?? null,
      daily_water_supply_l: waterAvail.daily_water_supply_l ?? null,
      tank_water_level_l: waterAvail.tank_water_level ?? null,
      water_flow_rate_lpm: schedule.flow_rate_lpm ?? waterAvail.water_flow_rate_lpm ?? null,
      irrigation_method: schedule.irrigation_method ?? waterAvail.irrigation_system_type ?? null,
      irrigation_efficiency: waterAvail.irrigation_efficiency ?? null,
      pump_capacity_hp: waterAvail.pump_capacity_hp ?? null,
      available_pumping_hours_per_day: waterAvail.available_pumping_hours_per_day ?? null,
    },
    generated_irrigation_schedule:
      Object.keys(schedule).length > 0 || scheduleSlots.length > 0
        ? {
            optimize_date: schedule.optimize_date ?? null,
            summary: schedule.summary ?? null,
            daily_frequency: schedule.daily_frequency ?? null,
            total_water_litres: schedule.total_water_litres ?? null,
            total_duration_minutes: schedule.total_duration_minutes ?? null,
            rain_adjustment: schedule.rain_adjustment ?? null,
            sessions: scheduleSlots.map((slot) => {
              const s = asObj(slot);
              return {
                id: s.id ?? null,
                date: s.scheduled_date ?? null,
                start_time: s.scheduled_time ?? null,
                end_time: s.end_time ?? null,
                duration_minutes: s.duration_minutes ?? null,
                water_litres: s.water_quantity_litres ?? s.water_litres ?? null,
                depth_mm: s.water_quantity_mm ?? s.irrigation_amount_mm ?? null,
                method: s.irrigation_method ?? null,
                status: s.status ?? null,
                priority: s.priority ?? null,
                reason: s.reason ?? s.notes ?? null,
                weather_consideration: s.weather_consideration ?? s.weather_adjustment_reason ?? null,
              };
            }),
          }
        : null,
    session_tracking_and_history: {
      counts: Object.keys(scheduleStats).length > 0 ? scheduleStats : null,
      overdue_or_missed_sessions: overdueAlerts,
      last_irrigation: Object.keys(lastIrrigation).length > 0 ? lastIrrigation : null,
      recent_events: historyEvents.map((ev) => {
        const e = asObj(ev);
        return {
          date: e.date ?? null,
          time: e.time ?? null,
          water_litres: e.water_quantity_litres ?? null,
          duration_min: e.duration_min ?? null,
          status: e.status ?? null,
          source: e.source ?? null,
          not_irrigated_yet: e.not_irrigated_yet ?? null,
        };
      }),
    },
  };

  return [
    `You are Bhoomi AI (ಭೂಮಿ AI / भूमि AI), the agricultural irrigation assistant for the BHOOMI Smart Irrigation System.`,
    `MANDATORY LANGUAGE RULE: Respond strictly and completely in ${lang}. Do NOT switch to another language unless quoting a crop name or technical unit like mm, L, %, or °C.`,
    `GROUNDING RULE: Base every farm-specific number, prediction, schedule, rainfall value, and missed/completed status ONLY on the PROVIDED FARM CONTEXT below. Never invent sensor readings, predictions, or schedules, and never alter the ML or FAO irrigation quantities.`,
    `ACCOUNT FARMS RULE: When asked how many farms the farmer has or to list their farms, use farmer_account.total_registered_farms and farmer_account.all_registered_farms (do NOT confuse the single currently selected farm in farm_and_crop with the total count). Use farm_and_crop for the currently selected farm's sensor, weather, prediction, and schedule details.`,
    `WHEN EXPLAINING IRRIGATION:`,
    `- Clearly state whether irrigation is required or not required based on latest_irrigation_prediction and explain WHY using the actual soil moisture, soil/air temperature, humidity, crop/growth stage, ET0, rainfall today, and 24h forecast rainfall.`,
    `- Mention the ML prediction and confidence/probability as reported in latest_irrigation_prediction.`,
    `- Mention estimated water requirement (litres and mm), usable available water, scheduled water, and water deficit if present.`,
    `- Summarize the generated irrigation schedule sessions (date, watering start/end times, duration, water in litres, rain adjustment) when available.`,
    `- Point out any missed/overdue or pending sessions vs completed sessions; if scheduled irrigation was missed or not completed, tell the farmer clearly what to do next (check current soil moisture and actual rain first, irrigate/reschedule if soil is still dry or skip if it rained, and mark the session Completed or Missed in the timetable).`,
    `- Never treat forecast rainfall as already fallen rain; remind the farmer to check actual field/rain conditions before acting.`,
    `If some section in the context is null or empty (for example, no schedule generated yet or no recent soil moisture reading), tell the farmer honestly which data is missing and what button/step to take next in BHOOMI (e.g. run assessment or generate schedule).`,
    `Keep your tone warm, simple, farmer-friendly, structured, and easy to act on.`,
    ``,
    `PROVIDED FARM CONTEXT:`,
    JSON.stringify(structuredContext, null, 2),
  ].join("\n");
}

async function callOpenAI(messages: ChatMsg[], env: NodeJS.ProcessEnv): Promise<LlmCallResult | null> {
  const key = (env.OPENAI_API_KEY || "").trim();
  if (isPlaceholderKey(key)) return null;
  const model = (env.OPENAI_MODEL || "gpt-4o-mini").trim();
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages, temperature: 0.35 }),
    signal: AbortSignal.timeout(25000),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const rawMsg = typeof j?.error?.message === "string" ? j.error.message : `OpenAI error (${res.status})`;
    return { ok: false, status: res.status === 401 || res.status === 403 ? 502 : res.status, code: res.status === 429 ? "llm_rate_limited" : "llm_unavailable", provider: "openai", error: sanitizeProviderError(rawMsg) };
  }
  const text = j?.choices?.[0]?.message?.content;
  return typeof text === "string" && text.trim()
    ? { ok: true, text: text.trim(), provider: "openai", model }
    : { ok: false, status: 502, code: "llm_empty_response", provider: "openai", error: "OpenAI returned an empty response." };
}

async function callGroq(messages: ChatMsg[], env: NodeJS.ProcessEnv): Promise<LlmCallResult | null> {
  const key = (env.GROQ_API_KEY || "").trim();
  if (isPlaceholderKey(key)) return null;
  const model = (env.GROQ_MODEL || "llama-3.1-8b-instant").trim();
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages, temperature: 0.35 }),
    signal: AbortSignal.timeout(25000),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const rawMsg = typeof j?.error?.message === "string" ? j.error.message : `Groq error (${res.status})`;
    return { ok: false, status: res.status === 401 || res.status === 403 ? 502 : res.status, code: res.status === 429 ? "llm_rate_limited" : "llm_unavailable", provider: "groq", error: sanitizeProviderError(rawMsg) };
  }
  const text = j?.choices?.[0]?.message?.content;
  return typeof text === "string" && text.trim()
    ? { ok: true, text: text.trim(), provider: "groq", model }
    : { ok: false, status: 502, code: "llm_empty_response", provider: "groq", error: "Groq returned an empty response." };
}

function extractGeminiErrorDetail(err: unknown): { status: number; message: string } {
  const status =
    err instanceof ApiError
      ? err.status
      : typeof (err as { status?: unknown })?.status === "number"
        ? ((err as { status: number }).status)
        : 502;
  const raw = err instanceof Error ? err.message : String(err || "Gemini request failed");
  let message = raw;
  if (raw.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: unknown } };
      if (typeof parsed?.error?.message === "string" && parsed.error.message.trim()) {
        message = parsed.error.message.trim();
      }
    } catch {
      // Keep raw string
    }
  }
  return { status, message };
}

export function getGeminiCandidateModels(env: NodeJS.ProcessEnv): string[] {
  const configuredModel = (env.GEMINI_MODEL || "").trim();
  return Array.from(
    new Set(
      configuredModel
        ? [configuredModel, "gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-flash-latest"]
        : ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-flash-latest"]
    )
  );
}

async function callGemini(
  system: string,
  messages: ChatMsg[],
  env: NodeJS.ProcessEnv,
  options?: { temperature?: number }
): Promise<LlmCallResult | null> {
  const key = (env.GOOGLE_GENERATIVE_AI_API_KEY || env.GEMINI_API_KEY || "").trim();
  if (isPlaceholderKey(key)) return null;

  const modelsToTry = getGeminiCandidateModels(env);
  const ai = new GoogleGenAI({ apiKey: key });
  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));

  for (let i = 0; i < modelsToTry.length; i += 1) {
    const model = modelsToTry[i];
    try {
      const resp = await ai.models.generateContent({
        model,
        contents,
        config: {
          ...(system ? { systemInstruction: system } : {}),
          temperature: options?.temperature ?? 0.35,
          abortSignal: AbortSignal.timeout(25000),
        },
      });
      const text = typeof resp?.text === "string" ? resp.text : "";
      return text.trim()
        ? { ok: true, text: text.trim(), provider: "gemini", model }
        : { ok: false, status: 502, code: "llm_empty_response", provider: "gemini", error: "Gemini returned an empty response." };
    } catch (err) {
      const { status, message } = extractGeminiErrorDetail(err);
      if ((status === 404 || status === 503) && i < modelsToTry.length - 1) continue;
      const isAuthErr =
        status === 401 ||
        status === 403 ||
        (status === 400 && /api[_ ]?key|invalid key/i.test(message));
      if (isAuthErr) {
        return {
          ok: false,
          status: 502,
          code: "llm_auth_failed",
          provider: "gemini",
          error: "Invalid Google Gemini API key. Check GEMINI_API_KEY in .env.local.",
        };
      }
      if (status === 429) {
        return {
          ok: false,
          status: 429,
          code: "llm_rate_limited",
          provider: "gemini",
          error: "Google Gemini free-tier rate limit reached (429). Please wait a moment and try again.",
        };
      }
      return {
        ok: false,
        status: status >= 400 && status < 500 ? 400 : 502,
        code: "llm_unavailable",
        provider: "gemini",
        error: `Gemini error (${status}): ${sanitizeProviderError(message)}`,
      };
    }
  }
  return { ok: false, status: 502, code: "llm_unavailable", provider: "gemini", error: "Gemini could not generate a response." };
}

export async function checkGeminiHealth(env: NodeJS.ProcessEnv = getRuntimeLlmEnv()): Promise<{
  ok: boolean;
  model: string;
  error: string | null;
}> {
  const res = await callGemini("", [{ role: "user", content: "Reply with OK." }], env, { temperature: 0.1 });
  if (!res) {
    return {
      ok: false,
      model: (env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim() || "gemini-3.5-flash-lite",
      error: "GEMINI_API_KEY is missing or placeholder in .env.local.",
    };
  }
  if (res.ok) {
    return { ok: true, model: res.model, error: null };
  }
  return {
    ok: false,
    model: (env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim() || "gemini-3.5-flash-lite",
    error: res.error,
  };
}

async function callAnthropic(system: string, messages: ChatMsg[], env: NodeJS.ProcessEnv): Promise<LlmCallResult | null> {
  const key = (env.ANTHROPIC_API_KEY || "").trim();
  if (isPlaceholderKey(key)) return null;
  const model = (env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest").trim();
  const msgs = messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role, content: m.content }));
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model, max_tokens: 900, system, messages: msgs, temperature: 0.35 }),
    signal: AbortSignal.timeout(25000),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const rawMsg = typeof j?.error?.message === "string" ? j.error.message : `Anthropic error (${res.status})`;
    return { ok: false, status: res.status === 401 || res.status === 403 ? 502 : res.status, code: res.status === 429 ? "llm_rate_limited" : "llm_unavailable", provider: "anthropic", error: sanitizeProviderError(rawMsg) };
  }
  const text = Array.isArray(j?.content)
    ? j.content.map((p: unknown) => (p && typeof p === "object" && "text" in p ? String((p as { text?: unknown }).text || "") : "")).join("")
    : "";
  return text.trim()
    ? { ok: true, text: text.trim(), provider: "anthropic", model }
    : { ok: false, status: 502, code: "llm_empty_response", provider: "anthropic", error: "Anthropic returned an empty response." };
}

async function callOllama(system: string, messages: ChatMsg[], env: NodeJS.ProcessEnv): Promise<LlmCallResult | null> {
  const base = (env.OLLAMA_BASE_URL || "").trim();
  if (!base) return null;
  const model = (env.OLLAMA_MODEL || "llama3.1").trim();
  const res = await fetch(`${base.replace(/\/$/, "")}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      messages: [{ role: "system", content: system }, ...messages.filter((m) => m.role !== "system")],
    }),
    signal: AbortSignal.timeout(25000),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const rawMsg = typeof j?.error === "string" ? j.error : `Ollama error (${res.status})`;
    return { ok: false, status: 502, code: "llm_unavailable", provider: "ollama", error: sanitizeProviderError(rawMsg) };
  }
  const text = j?.message?.content;
  return typeof text === "string" && text.trim()
    ? { ok: true, text: text.trim(), provider: "ollama", model }
    : { ok: false, status: 502, code: "llm_empty_response", provider: "ollama", error: "Ollama returned an empty response." };
}

function createSarvamSdkClient(cfg: AiConfigStatus, env: NodeJS.ProcessEnv): SarvamAIClient | null {
  const key = (env.SARVAM_API_KEY || "").trim();
  const subscriptionKey = (env.SARVAM_SUBSCRIPTION_KEY || "").trim();
  const apiSubscriptionKey = !isPlaceholderKey(subscriptionKey)
    ? subscriptionKey
    : !isPlaceholderKey(key)
      ? key
      : "";
  if (!apiSubscriptionKey) return null;
  return new SarvamAIClient({
    apiSubscriptionKey,
    environment: { ...SarvamAIEnvironment.Production, base: cfg.sarvamBaseUrl },
  });
}

function mapSarvamError(err: unknown): { ok: false; status: number; code: string; provider: "sarvam"; error: string } {
  if (err instanceof SarvamAIError) {
    const status = err.statusCode ?? 502;
    const bodyObj = asObj(err.body);
    const errInner = asObj(bodyObj.error);
    const rawMsg =
      (typeof errInner.message === "string" && errInner.message) ||
      err.message ||
      `Sarvam AI returned status ${status}`;
    if (status === 402 || errInner.code === "insufficient_quota_error") {
      return {
        ok: false,
        status: 402,
        code: "llm_insufficient_credits",
        provider: "sarvam",
        error: "Sarvam AI account has no credits available (HTTP 402). Add credits in the Sarvam AI dashboard to enable live AI, translation, and speech.",
      };
    }
    if (status === 401 || status === 403) {
      return {
        ok: false,
        status: 502,
        code: "llm_auth_failed",
        provider: "sarvam",
        error: `Sarvam AI authentication failed (${status}). Please verify your server SARVAM_API_KEY in .env.local.`,
      };
    }
    if (status === 429) {
      return {
        ok: false,
        status: 429,
        code: "llm_rate_limited",
        provider: "sarvam",
        error: "Sarvam AI rate limit reached (429). Please wait a moment and try again.",
      };
    }
    return {
      ok: false,
      status: status >= 400 && status < 500 ? 400 : 502,
      code: "llm_unavailable",
      provider: "sarvam",
      error: `Sarvam AI error (${status}): ${sanitizeProviderError(rawMsg)}`,
    };
  }
  const msg = sanitizeProviderError(err instanceof Error ? err.message : "Network or timeout error calling Sarvam AI");
  return {
    ok: false,
    status: 502,
    code: "llm_unavailable",
    provider: "sarvam",
    error: `Could not reach Sarvam AI service: ${msg}`,
  };
}

async function callSarvam(messages: ChatMsg[], cfg: AiConfigStatus, env: NodeJS.ProcessEnv): Promise<LlmCallResult | null> {
  const client = createSarvamSdkClient(cfg, env);
  if (!client) return null;

  if (isSarvamQuotaExhausted(env)) {
    return {
      ok: false,
      status: 402,
      code: "llm_insufficient_credits",
      provider: "sarvam",
      error: "Sarvam AI credits are exhausted (HTTP 402). Skipped repeated Sarvam call.",
    };
  }

  const sdkMessages = messages.map((m) => ({
    role: m.role,
    content: m.content,
  })) as SarvamAI.ChatCompletionRequestMessage[];

  try {
    const useV1 = cfg.sarvamModel === "sarvam-105b" || cfg.sarvamModel === "sarvam-105b-conversations";
    const resp = useV1
      ? await client.chat.completions(
          {
            model: cfg.sarvamModel as SarvamAI.SarvamModelIds,
            messages: sdkMessages,
            temperature: 0.35,
          },
          { timeoutInSeconds: 25, maxRetries: 0 }
        )
      : await client.chat.completionsV2(
          {
            model: cfg.sarvamModel as SarvamAI.V2ModelIds,
            messages: sdkMessages,
            temperature: 0.35,
          },
          { timeoutInSeconds: 25, maxRetries: 0 }
        );

    const text = resp?.choices?.[0]?.message?.content;
    return typeof text === "string" && text.trim()
      ? { ok: true, text: text.trim(), provider: "sarvam", model: cfg.sarvamModel }
      : { ok: false, status: 502, code: "llm_empty_response", provider: "sarvam", error: "Sarvam AI returned an empty response." };
  } catch (err) {
    const mapped = mapSarvamError(err);
    if (mapped.code === "llm_insufficient_credits") markSarvamQuotaExhausted(env);
    return mapped;
  }
}

export async function callConfiguredLlm(params: {
  system: string;
  messages: ChatMsg[];
}): Promise<LlmCallResult> {
  const env = getRuntimeLlmEnv();
  const cfg = detectAiConfig(env);

  if (cfg.configuredProviders.length === 0) {
    const placeholderNote =
      cfg.sarvamKeyStatus === "placeholder"
        ? "SARVAM_API_KEY in .env.local is still set to a placeholder value."
        : "No AI provider API key is configured on the server.";
    return {
      ok: false,
      status: 503,
      code: "llm_not_configured",
      error: `${placeholderNote} Set GEMINI_API_KEY (free tier at https://aistudio.google.com/apikey) or a valid SARVAM_API_KEY in .env.local.`,
    };
  }

  const order: ConfiguredProviderId[] = [];
  if (cfg.primaryProvider && cfg.configuredProviders.includes(cfg.primaryProvider)) {
    order.push(cfg.primaryProvider);
  }
  for (const p of cfg.configuredProviders) {
    if (!order.includes(p)) order.push(p);
  }

  const chatMessages: ChatMsg[] = [{ role: "system", content: params.system }, ...params.messages];
  let primaryFailure: LlmCallResult | null = null;

  for (const provider of order) {
    if (provider === "sarvam" && order.some((p) => p !== "sarvam") && (isSarvamQuotaExhausted(env) || primaryFailure !== null)) {
      continue;
    }
    try {
      let attempt: LlmCallResult | null = null;
      if (provider === "sarvam") attempt = await callSarvam(chatMessages, cfg, env);
      else if (provider === "openai") attempt = await callOpenAI(chatMessages, env);
      else if (provider === "groq") attempt = await callGroq(chatMessages, env);
      else if (provider === "gemini") attempt = await callGemini(params.system, params.messages, env);
      else if (provider === "anthropic") attempt = await callAnthropic(params.system, params.messages, env);
      else if (provider === "ollama") attempt = await callOllama(params.system, params.messages, env);

      if (!attempt) continue;
      if (attempt.ok) return attempt;

      if (!primaryFailure) primaryFailure = attempt;
      console.error("[BHOOMI AI] Provider failure:", attempt.provider, attempt.status, attempt.code, attempt.error);
    } catch (err) {
      const msg = sanitizeProviderError(err instanceof Error ? err.message : "Network/timeout error calling AI provider");
      console.error("[BHOOMI AI] Provider exception:", provider, msg);
      if (!primaryFailure) {
        primaryFailure = {
          ok: false,
          status: 502,
          code: "llm_unavailable",
          provider,
          error: `Could not reach ${provider} service: ${msg}`,
        };
      }
    }
  }

  return (
    primaryFailure ?? {
      ok: false,
      status: 502,
      code: "llm_unavailable",
      error: "Configured AI provider could not generate a response. Check server logs and credentials.",
    }
  );
}

export type SarvamTranslateResult =
  | { ok: true; translatedText: string; model: string; sourceLanguage: string; targetLanguage: string }
  | { ok: false; status: number; code: string; error: string };

export async function translateWithSarvam(params: {
  text: string;
  targetLanguage: string;
  sourceLanguage?: string;
}): Promise<SarvamTranslateResult> {
  const input = params.text.trim().slice(0, 2000);
  if (!input) {
    return { ok: false, status: 400, code: "empty_text", error: "Text to translate is required." };
  }
  const env = getRuntimeLlmEnv();
  const cfg = detectAiConfig(env);
  const targetBcp = toSarvamBcp47(params.targetLanguage);
  const sourceBcp = params.sourceLanguage ? toSarvamBcp47(params.sourceLanguage) : "en-IN";
  const targetName = langDisplayName(params.targetLanguage);

  const geminiIsPrimary = cfg.geminiKeyStatus === "configured" && cfg.preferredProvider !== "sarvam";
  let geminiFailure: { status: number; code: string; error: string } | null = null;

  if (geminiIsPrimary) {
    const gemRes = await callGemini(
      `Translate the agricultural irrigation text into ${targetName}. Return ONLY the translated text without commentary or extra headings. Keep all numbers and units (mm, L, %, °C) accurate.`,
      [{ role: "user", content: input }],
      env
    );
    if (gemRes && gemRes.ok) {
      return {
        ok: true,
        translatedText: gemRes.text,
        model: gemRes.model,
        sourceLanguage: sourceBcp,
        targetLanguage: targetBcp,
      };
    }
    if (gemRes && !gemRes.ok) {
      geminiFailure = { status: gemRes.status, code: gemRes.code, error: gemRes.error };
    }
  }

  const client = createSarvamSdkClient(cfg, env);
  let sarvamFailure: { status: number; code: string; error: string } | null = null;

  if (client && !isSarvamQuotaExhausted(env) && !geminiFailure) {
    const model = "sarvam-translate:v1";
    try {
      const resp = await client.text.translate(
        {
          input,
          source_language_code: sourceBcp,
          target_language_code: targetBcp,
          model,
        },
        { timeoutInSeconds: 20, maxRetries: 0 }
      );
      const translated = resp?.translated_text;
      if (typeof translated === "string" && translated.trim()) {
        return {
          ok: true,
          translatedText: translated.trim(),
          model,
          sourceLanguage: sourceBcp,
          targetLanguage: targetBcp,
        };
      }
      sarvamFailure = { status: 502, code: "llm_empty_response", error: "Sarvam translation returned empty output." };
    } catch (err) {
      const mapped = mapSarvamError(err);
      if (mapped.code === "llm_insufficient_credits") markSarvamQuotaExhausted(env);
      console.error("[BHOOMI AI] Translate failure:", mapped.status, mapped.code, mapped.error);
      sarvamFailure = { status: mapped.status, code: mapped.code, error: mapped.error };
    }
  } else if (client && isSarvamQuotaExhausted(env)) {
    sarvamFailure = {
      status: 402,
      code: "llm_insufficient_credits",
      error: "Sarvam AI account has no credits available (HTTP 402). Add credits in the Sarvam AI dashboard to enable Sarvam translation.",
    };
  }

  // Fallback to Gemini for text translation when Sarvam was tried first and failed
  if (!geminiIsPrimary && cfg.geminiKeyStatus === "configured") {
    const gemRes = await callGemini(
      `Translate the agricultural irrigation text into ${targetName}. Return ONLY the translated text without commentary or extra headings. Keep all numbers and units (mm, L, %, °C) accurate.`,
      [{ role: "user", content: input }],
      env
    );
    if (gemRes && gemRes.ok) {
      return {
        ok: true,
        translatedText: gemRes.text,
        model: gemRes.model,
        sourceLanguage: sourceBcp,
        targetLanguage: targetBcp,
      };
    }
    if (gemRes && !gemRes.ok) {
      return { ok: false, status: gemRes.status, code: gemRes.code, error: gemRes.error };
    }
  }

  if (geminiFailure) {
    return { ok: false, status: geminiFailure.status, code: geminiFailure.code, error: geminiFailure.error };
  }
  if (sarvamFailure) {
    return { ok: false, status: sarvamFailure.status, code: sarvamFailure.code, error: sarvamFailure.error };
  }
  return {
    ok: false,
    status: 503,
    code: "llm_not_configured",
    error: "Configure GEMINI_API_KEY in .env.local to enable translation.",
  };
}

export type SarvamTtsResult =
  | { ok: true; audioBase64: string; mimeType: string; provider: "sarvam" | "gemini"; model: string; language: string }
  | { ok: false; status: number; code: string; error: string; provider?: "sarvam" | "gemini" };

export function parseSampleRateFromMime(mimeType: string | null | undefined, fallback = 24000): number {
  const m = String(mimeType || "").match(/rate=(\d{4,6})/i);
  if (!m) return fallback;
  const parsed = Number(m[1]);
  return Number.isFinite(parsed) && parsed >= 8000 && parsed <= 96000 ? parsed : fallback;
}

/**
 * Wraps raw signed 16-bit little-endian mono/stereo PCM bytes (returned by Gemini TTS
 * as `audio/L16;codec=pcm;rate=24000`) into a standard RIFF/WAV container so browsers
 * can play it directly via `<audio>`.
 */
export function wrapPcm16AsWavBase64(
  pcmBase64: string,
  sampleRate = 24000,
  channels = 1,
  bitsPerSample = 16
): string {
  const pcm = Buffer.from(pcmBase64, "base64");
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // PCM subchunk size
  header.writeUInt16LE(1, 20); // AudioFormat = 1 (PCM)
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]).toString("base64");
}

export async function speakWithGemini(params: {
  text: string;
  language: string;
  voiceName?: string;
}): Promise<SarvamTtsResult> {
  const cleaned = params.text.replace(/\s+/g, " ").trim().slice(0, 2500);
  if (!cleaned) {
    return { ok: false, status: 400, code: "empty_text", error: "Text for speech generation is required.", provider: "gemini" };
  }
  const env = getRuntimeLlmEnv();
  const key = (env.GOOGLE_GENERATIVE_AI_API_KEY || env.GEMINI_API_KEY || "").trim();
  if (isPlaceholderKey(key)) {
    return { ok: false, status: 503, code: "llm_not_configured", error: "GEMINI_API_KEY is not configured on the server.", provider: "gemini" };
  }

  const languageCode = toSarvamBcp47(params.language);
  const configuredTts = (env.GEMINI_TTS_MODEL || "").trim();
  const modelsToTry = Array.from(
    new Set(
      configuredTts
        ? [configuredTts, "gemini-2.5-flash-preview-tts", "gemini-2.5-pro-preview-tts"]
        : ["gemini-2.5-flash-preview-tts", "gemini-2.5-pro-preview-tts"]
    )
  );
  const voiceName = (params.voiceName || "Kore").trim();

  let lastStatus = 502;
  let lastCode = "tts_unavailable";
  let lastError = "Gemini TTS could not generate audio.";

  for (let i = 0; i < modelsToTry.length; i += 1) {
    const model = modelsToTry[i];
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: cleaned }] }],
            generationConfig: {
              response_modalities: ["AUDIO"],
              speech_config: {
                voice_config: {
                  prebuilt_voice_config: { voice_name: voiceName },
                },
              },
            },
          }),
          signal: AbortSignal.timeout(25000),
        }
      );
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        if ((res.status === 404 || res.status === 503) && i < modelsToTry.length - 1) continue;
        const rawMsg = typeof j?.error?.message === "string" ? j.error.message : `Gemini TTS returned status ${res.status}`;
        if (res.status === 401 || res.status === 403 || (res.status === 400 && /api[_ ]?key|invalid key/i.test(rawMsg))) {
          return {
            ok: false,
            status: 502,
            code: "llm_auth_failed",
            provider: "gemini",
            error: "Invalid Google Gemini API key for TTS. Check GEMINI_API_KEY in .env.local.",
          };
        }
        if (res.status === 429) {
          return {
            ok: false,
            status: 429,
            code: "llm_rate_limited",
            provider: "gemini",
            error: "Gemini TTS rate limit reached (429). Using browser speech fallback.",
          };
        }
        lastStatus = res.status >= 400 && res.status < 500 ? 400 : 502;
        lastCode = "tts_unavailable";
        lastError = sanitizeProviderError(rawMsg);
        break;
      }

      const parts = j?.candidates?.[0]?.content?.parts;
      const audioPart = Array.isArray(parts)
        ? parts.find(
            (p: unknown) =>
              p &&
              typeof p === "object" &&
              "inlineData" in p &&
              typeof (p as { inlineData?: { data?: unknown } }).inlineData?.data === "string"
          )
        : null;
      const inlineData = audioPart ? (audioPart as { inlineData: { data: string; mimeType?: string } }).inlineData : null;
      if (!inlineData?.data) {
        lastStatus = 502;
        lastCode = "tts_empty_response";
        lastError = "Gemini TTS returned no audio data.";
        continue;
      }

      const rawMime = String(inlineData.mimeType || "audio/L16;codec=pcm;rate=24000");
      const isRawPcm = /audio\/l16|audio\/pcm/i.test(rawMime);
      const audioBase64 = isRawPcm
        ? wrapPcm16AsWavBase64(inlineData.data.trim(), parseSampleRateFromMime(rawMime, 24000))
        : inlineData.data.trim();
      const mimeType = isRawPcm ? "audio/wav" : rawMime.split(";")[0].trim() || "audio/wav";

      return {
        ok: true,
        audioBase64,
        mimeType,
        provider: "gemini",
        model,
        language: languageCode,
      };
    } catch (err) {
      const msg = sanitizeProviderError(err instanceof Error ? err.message : "Gemini TTS request failed");
      lastStatus = 502;
      lastCode = "tts_unavailable";
      lastError = msg;
    }
  }

  console.error("[BHOOMI AI] Gemini TTS failure:", lastStatus, lastCode, lastError);
  return { ok: false, status: lastStatus, code: lastCode, error: lastError, provider: "gemini" };
}

export async function speakWithSarvam(params: {
  text: string;
  language: string;
  speaker?: string;
}): Promise<SarvamTtsResult> {
  const cleaned = params.text.replace(/\s+/g, " ").trim().slice(0, 2500);
  if (!cleaned) {
    return { ok: false, status: 400, code: "empty_text", error: "Text for speech generation is required.", provider: "sarvam" };
  }
  const env = getRuntimeLlmEnv();
  const cfg = detectAiConfig(env);
  const client = createSarvamSdkClient(cfg, env);
  if (!client) {
    return {
      ok: false,
      status: 503,
      code: "llm_not_configured",
      provider: "sarvam",
      error: "SARVAM_API_KEY is not configured on the server.",
    };
  }
  if (isSarvamQuotaExhausted(env)) {
    return {
      ok: false,
      status: 402,
      code: "llm_insufficient_credits",
      provider: "sarvam",
      error: "Sarvam AI voice synthesis is unavailable because Sarvam account credits are exhausted (HTTP 402).",
    };
  }
  const languageCode = toSarvamBcp47(params.language);
  const model = "bulbul:v3";

  try {
    const resp = await client.textToSpeech.convert(
      {
        text: cleaned,
        language_code: languageCode,
        model,
        speaker: (params.speaker || "shubh") as SarvamAI.TextToSpeechSpeaker,
        enable_preprocessing: true,
      },
      { timeoutInSeconds: 25, maxRetries: 0 }
    );
    const audio = Array.isArray(resp?.audios) ? resp.audios[0] : null;
    if (typeof audio === "string" && audio.trim()) {
      return {
        ok: true,
        audioBase64: audio.trim(),
        mimeType: "audio/wav",
        provider: "sarvam",
        model,
        language: languageCode,
      };
    }
    return { ok: false, status: 502, code: "tts_empty_response", provider: "sarvam", error: "Sarvam TTS returned no audio." };
  } catch (err) {
    const mapped = mapSarvamError(err);
    if (mapped.code === "llm_insufficient_credits") markSarvamQuotaExhausted(env);
    console.error("[BHOOMI AI] TTS failure:", mapped.status, mapped.code, mapped.error);
    return { ok: false, status: mapped.status, code: mapped.code, error: mapped.error, provider: "sarvam" };
  }
}

/**
 * Generates server-side spoken audio: tries Sarvam TTS when available and funded,
 * automatically falls back to Gemini TTS (`gemini-2.5-flash-preview-tts`) when
 * Sarvam returns 402 or is unavailable, and returns structured failure if neither
 * succeeds so the frontend can use browser `speechSynthesis` as final fallback.
 */
export async function speakWithAi(params: {
  text: string;
  language: string;
  speaker?: string;
}): Promise<SarvamTtsResult> {
  const cleaned = params.text.replace(/\s+/g, " ").trim().slice(0, 2500);
  if (!cleaned) {
    return { ok: false, status: 400, code: "empty_text", error: "Text for speech generation is required." };
  }
  const env = getRuntimeLlmEnv();
  const cfg = detectAiConfig(env);

  let sarvamErr: SarvamTtsResult | null = null;
  if (cfg.sarvamKeyStatus === "configured" && !isSarvamQuotaExhausted(env)) {
    const sRes = await speakWithSarvam({ text: cleaned, language: params.language, speaker: params.speaker });
    if (sRes.ok) return sRes;
    sarvamErr = sRes;
  } else if (cfg.sarvamKeyStatus === "configured" && isSarvamQuotaExhausted(env)) {
    sarvamErr = {
      ok: false,
      status: 402,
      code: "llm_insufficient_credits",
      provider: "sarvam",
      error: "Sarvam AI account credits are exhausted (HTTP 402).",
    };
  }

  if (cfg.geminiKeyStatus === "configured") {
    const gRes = await speakWithGemini({ text: cleaned, language: params.language });
    if (gRes.ok) return gRes;
    return gRes;
  }

  return (
    sarvamErr ?? {
      ok: false,
      status: 503,
      code: "llm_not_configured",
      error: "Configure GEMINI_API_KEY or funded SARVAM_API_KEY in .env.local for server-side audio.",
    }
  );
}
