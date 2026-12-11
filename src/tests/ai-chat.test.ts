import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildBhoomiSystemPrompt,
  callConfiguredLlm,
  detectAiConfig,
  isPlaceholderKey,
  parseSampleRateFromMime,
  resetSarvamCooldownForTests,
  sanitizeProviderError,
  wrapPcm16AsWavBase64,
} from "../lib/aiChat";

const mockGetSessionFarmer = vi.fn();
const mockLoadFarmerAiContext = vi.fn();

vi.mock("@/lib/auth", () => ({
  getSessionFarmer: () => mockGetSessionFarmer(),
}));

vi.mock("@/lib/aiContextDb", () => ({
  loadFarmerAiContext: (farmerId: number, ctx: Record<string, unknown>) =>
    mockLoadFarmerAiContext(farmerId, ctx),
}));

describe("BHOOMI AI Chatbot helpers", () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
    resetSarvamCooldownForTests();
    vi.restoreAllMocks();
  });

  it("detects placeholder vs valid API keys without exposing them", () => {
    expect(isPlaceholderKey("")).toBe(true);
    expect(isPlaceholderKey("your_sarvam_api_key_here")).toBe(true);
    expect(isPlaceholderKey("placeholder-123")).toBe(true);
    expect(isPlaceholderKey("sk_live_real_secret_token_987654321")).toBe(false);

    const cfgPlaceholder = detectAiConfig({
      NODE_ENV: "test",
      LLM_PROVIDER: "sarvam",
      SARVAM_API_KEY: "your_sarvam_api_key_here",
      SARVAM_MODEL: "sarvam-105b",
    });
    expect(cfgPlaceholder.sarvamKeyStatus).toBe("placeholder");
    expect(cfgPlaceholder.configuredProviders).toEqual([]);
    expect(cfgPlaceholder.primaryProvider).toBeNull();

    const cfgValid = detectAiConfig({
      NODE_ENV: "test",
      LLM_PROVIDER: "sarvam",
      SARVAM_API_KEY: "sk_live_sarvam_test_1234567890",
      SARVAM_MODEL: "sarvam-105b",
    });
    expect(cfgValid.sarvamKeyStatus).toBe("configured");
    expect(cfgValid.configuredProviders).toEqual(["sarvam"]);
    expect(cfgValid.primaryProvider).toBe("sarvam");
  });

  it("sanitizes Bearer tokens and query keys from provider error messages", () => {
    const cleaned = sanitizeProviderError("Auth failed with Bearer secret123 and ?key=AIzaFakeSecret");
    expect(cleaned).not.toContain("secret123");
    expect(cleaned).not.toContain("AIzaFakeSecret");
    expect(cleaned).toContain("Bearer [REDACTED]");
    expect(cleaned).toContain("?key=[REDACTED]");
  });

  it("builds comprehensive BHOOMI system prompt in English, Hindi, and Kannada", () => {
    const sampleContext = {
      farmName: "Green Valley Banana Plot",
      cropType: "Banana",
      farmRecordId: 12,
      soilMoisture: 15.0,
      farm: {
        id: 12,
        farm_name: "Green Valley Banana Plot",
        crop_name: "Banana",
        growth_stage: "Flowering",
        soil_type: "clay",
        farm_area: 1.5,
        area_unit: "acres",
        location: "Thrissur, Kerala",
      },
      weatherData: {
        air_temperature: 31.5,
        air_humidity: 68,
        rainfall_today: 0.0,
        forecast_rainfall_24h: 0.1,
        et0_mm: 3.9,
      },
      result: {
        decision: "IRRIGATE_NOW",
        priority: "high",
        headline: "Irrigation required based on soil and crop stress",
        summary: "Soil moisture at 15.0% is below target threshold.",
        ml: {
          irrigation_required: true,
          irrigation_probability: 0.9799,
          confidence: 0.9799,
          threshold: 30,
        },
        water: {
          recommended_mm: 18.5,
          recommended_litres: 112308,
          actual_available_water_litres: 2000,
          scheduled_litres: 2000,
          water_deficit_litres: 110308,
        },
      },
      scheduleResult: {
        optimize_date: "2026-12-03",
        summary: "Morning & Evening split using 2,000 L available water",
        total_water_litres: 2000,
        rain_adjustment: {
          action: "maintain",
          forecastRainMm: 0.1,
          explanation: "Expected rainfall (0.1 mm) is insufficient.",
        },
        slots: [
          {
            scheduled_date: "2026-12-03",
            scheduled_time: "06:00",
            end_time: "08:00",
            duration_minutes: 120,
            water_quantity_litres: 1000,
            irrigation_method: "drip",
            status: "completed",
          },
          {
            scheduled_date: "2026-12-03",
            scheduled_time: "16:00",
            end_time: "18:00",
            duration_minutes: 120,
            water_quantity_litres: 1000,
            irrigation_method: "drip",
            status: "pending",
          },
        ],
      },
      overdueSchedules: [
        {
          id: 99,
          scheduled_date: "2026-12-02",
          scheduled_time: "16:00",
          water_litres: 1000,
          status: "overdue",
        },
      ],
      scheduleStats: {
        total_sessions: 3,
        completed: 1,
        missed_or_overdue: 1,
        pending: 1,
      },
      farmerName: "Gireesh",
      totalFarmsCount: 5,
      allFarms: [
        { id: 2, farm_name: "green hub", crop_name: "Banana" },
        { id: 4, farm_name: "leximie estate", crop_name: "rubber" },
        { id: 5, farm_name: "vayal", crop_name: "rice" },
        { id: 6, farm_name: "kbc", crop_name: "coconut" },
        { id: 14, farm_name: "rainbow", crop_name: "coconut" },
      ],
    };

    const enPrompt = buildBhoomiSystemPrompt("en", sampleContext);
    expect(enPrompt).toContain("English");
    expect(enPrompt).toContain("Green Valley Banana Plot");
    expect(enPrompt).toContain("Banana");
    expect(enPrompt).toContain("15");
    expect(enPrompt).toContain("112308");
    expect(enPrompt).toContain("2000");
    expect(enPrompt).toContain("completed");
    expect(enPrompt).toContain("overdue");
    expect(enPrompt).toContain('"total_registered_farms": 5');
    expect(enPrompt).toContain("leximie estate");
    expect(enPrompt).toContain("vayal");

    const knPrompt = buildBhoomiSystemPrompt("kn", sampleContext);
    expect(knPrompt).toContain("Kannada (ಕನ್ನಡ)");

    const hiPrompt = buildBhoomiSystemPrompt("hi", sampleContext);
    expect(hiPrompt).toContain("Hindi (हिन्दी)");

    // Unsupported language codes fall back to English
    const fallbackPrompt = buildBhoomiSystemPrompt("ml", sampleContext);
    expect(fallbackPrompt).toContain("English");
  });

  it("returns 503 llm_not_configured instead of fake responses when key is placeholder", async () => {
    process.env.LLM_PROVIDER = "sarvam";
    process.env.SARVAM_API_KEY = "your_sarvam_api_key_here";
    delete process.env.OPENAI_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.OLLAMA_BASE_URL;

    const res = await callConfiguredLlm({
      system: "Respond in English.",
      messages: [{ role: "user", content: "Why is irrigation needed?" }],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(503);
      expect(res.code).toBe("llm_not_configured");
    }
  });

  it("surfaces 403 upstream authentication errors honestly and succeeds on valid AI reply", async () => {
    process.env.LLM_PROVIDER = "sarvam";
    process.env.SARVAM_API_KEY = "sk_live_test_sarvam_99999999";
    process.env.SARVAM_MODEL = "sarvam-105b";
    delete process.env.OPENAI_API_KEY;

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: "Invalid or missing authentication credentials" } }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      })
    );

    const errRes = await callConfiguredLlm({
      system: "Respond in Kannada.",
      messages: [{ role: "user", content: "ಈಗ ನೀರಾವರಿ ಅಗತ್ಯವಿದೆಯೇ?" }],
    });
    expect(errRes.ok).toBe(false);
    if (!errRes.ok) {
      expect(errRes.status).toBe(502);
      expect(errRes.code).toBe("llm_auth_failed");
      expect(errRes.error).not.toContain("sk_live_test_sarvam");
    }

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: "No credits available.", code: "insufficient_quota_error" } }), {
        status: 402,
        headers: { "Content-Type": "application/json" },
      })
    );

    const quotaRes = await callConfiguredLlm({
      system: "Respond in English.",
      messages: [{ role: "user", content: "Why is irrigation needed?" }],
    });
    expect(quotaRes.ok).toBe(false);
    if (!quotaRes.ok) {
      expect(quotaRes.status).toBe(402);
      expect(quotaRes.code).toBe("llm_insufficient_credits");
    }

    resetSarvamCooldownForTests();

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "ಮಣ್ಣಿನ ತೇವಾಂಶ 15% ಇರುವುದರಿಂದ ಈಗ ನೀರಾವರಿ ಅಗತ್ಯವಿದೆ." } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const okRes = await callConfiguredLlm({
      system: "Respond in Kannada.",
      messages: [{ role: "user", content: "ಈಗ ನೀರಾವರಿ ಅಗತ್ಯವಿದೆಯೇ?" }],
    });
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.provider).toBe("sarvam");
      expect(okRes.model).toBe("sarvam-105b");
      expect(okRes.text).toContain("ನೀರಾವರಿ");
    }
  });
});

describe("POST /api/ai/chat route", () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
    resetSarvamCooldownForTests();
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it("handles auth, context enrichment, and multilingual AI responses (en, hi, kn)", async () => {
    const { POST } = await import("../app/api/ai/chat/route");

    mockGetSessionFarmer.mockResolvedValueOnce(null);
    const unauth = await POST(
      new Request("http://localhost:3000/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: "Why irrigate?", language: "en" }),
      })
    );
    expect(unauth.status).toBe(401);

    mockGetSessionFarmer.mockResolvedValue({ farmerId: 15, name: "Gireesh", mobile: "6678992650" });
    mockLoadFarmerAiContext.mockImplementation(async (_farmerId, ctx) => ({
      ...ctx,
      farmName: "Rubber Estate",
      cropType: "Banana",
      soilMoisture: 15,
      scheduleStats: { total_sessions: 2, completed: 1, missed_or_overdue: 1, pending: 0 },
    }));

    process.env.LLM_PROVIDER = "sarvam";
    process.env.SARVAM_API_KEY = "sk_live_test_sarvam_99999999";
    process.env.SARVAM_MODEL = "sarvam-105b";

    for (const [lang, expectedReply] of [
      ["en", "Irrigation is needed because soil moisture is 15%."],
      ["hi", "मिट्टी की नमी 15% होने के कारण सिंचाई आवश्यक है।"],
      ["kn", "ಮಣ್ಣಿನ ತೇವಾಂಶ 15% ಇರುವುದರಿಂದ ನೀರಾವರಿ ಅಗತ್ಯವಿದೆ."],
    ] as const) {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(
          JSON.stringify({ choices: [{ message: { content: expectedReply } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

      const res = await POST(
        new Request("http://localhost:3000/api/ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question: "Explain irrigation status", language: lang, context: { farmRecordId: 7 } }),
        })
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.language).toBe(lang);
      expect(body.answer).toBe(expectedReply);
      expect(body.context_summary).toEqual({
        farm_name: "Rubber Estate",
        crop_type: "Banana",
        soil_moisture: 15,
      });

      const [, init] = fetchSpy.mock.calls[0];
      const sentPayload = JSON.parse(String(init?.body || "{}"));
      expect(sentPayload.messages[0].role).toBe("system");
      expect(sentPayload.messages[0].content).toContain("Rubber Estate");
      expect(sentPayload.messages[0].content).toContain("missed_or_overdue");
    }
  });

  it("handles /api/ai/translate and /api/ai/tts across hi, kn and maps 402 credits errors", async () => {
    const { POST: translatePost } = await import("../app/api/ai/translate/route");
    const { POST: ttsPost } = await import("../app/api/ai/tts/route");

    mockGetSessionFarmer.mockResolvedValue({ farmerId: 15, name: "Gireesh", mobile: "6678992650" });
    process.env.LLM_PROVIDER = "sarvam";
    process.env.SARVAM_API_KEY = "sk_live_test_sarvam_99999999";
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;

    for (const [targetLanguage, bcp47, translatedText] of [
      ["hi", "hi-IN", "सुबह 1000 लीटर सिंचाई करें।"],
      ["kn", "kn-IN", "ಬೆಳಿಗ್ಗೆ 1000 ಲೀಟರ್ ನೀರಾವರಿ ನೀಡಿ."],
    ] as const) {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(JSON.stringify({ translated_text: translatedText }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );
      const tRes = await translatePost(
        new Request("http://localhost:3000/api/ai/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: "Irrigate 1000 litres in the morning.", targetLanguage }),
        })
      );
      expect(tRes.status).toBe(200);
      const tBody = await tRes.json();
      expect(tBody.ok).toBe(true);
      expect(tBody.targetLanguage).toBe(bcp47);
      expect(tBody.translatedText).toBe(translatedText);
    }

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ audios: ["UklGRgAAAABXQVZF"] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    const ttsOk = await ttsPost(
      new Request("http://localhost:3000/api/ai/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Irrigate 1000 litres.", language: "kn" }),
      })
    );
    expect(ttsOk.status).toBe(200);
    const ttsBody = await ttsOk.json();
    expect(ttsBody.ok).toBe(true);
    expect(ttsBody.audioBase64).toBe("UklGRgAAAABXQVZF");
    expect(ttsBody.language).toBe("kn-IN");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: "No credits available.", code: "insufficient_quota_error" } }), {
        status: 402,
        headers: { "Content-Type": "application/json" },
      })
    );
    const tts402 = await ttsPost(
      new Request("http://localhost:3000/api/ai/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Irrigate 1000 litres.", language: "hi" }),
      })
    );
    expect(tts402.status).toBe(402);
    const ttsErr = await tts402.json();
    expect(ttsErr.ok).toBe(false);
    expect(ttsErr.code).toBe("llm_insufficient_credits");
  });

  it("uses Gemini free-tier models (en, hi, kn) and avoids repeating Sarvam calls after 402", async () => {
    const { POST } = await import("../app/api/ai/chat/route");
    mockGetSessionFarmer.mockResolvedValue({ farmerId: 15, name: "Gireesh", mobile: "6678992650" });
    mockLoadFarmerAiContext.mockResolvedValue({
      farmName: "Coconut Grove",
      cropType: "Coconut",
      soilMoisture: 22,
    });

    process.env.LLM_PROVIDER = "sarvam";
    process.env.SARVAM_API_KEY = "sk_live_test_sarvam_exhausted";
    process.env.GEMINI_API_KEY = "AIzaSyTestFreeTierGeminiKey123456";
    delete process.env.GEMINI_MODEL;

    // Request 1: Sarvam returns 402 -> immediately falls back to Gemini in same call
    const spy1 = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: "No credits available.", code: "insufficient_quota_error" } }), {
          status: 402,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "मिट्टी की नमी 22% होने के कारण सिंचाई पर ध्यान दें।" }] } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    const res1 = await POST(
      new Request("http://localhost:3000/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: "Why irrigate?", language: "hi" }),
      })
    );
    expect(res1.status).toBe(200);
    const body1 = await res1.json();
    expect(body1.ok).toBe(true);
    expect(body1.provider).toBe("gemini");
    expect(body1.model).toBe("gemini-3.5-flash-lite");
    expect(spy1).toHaveBeenCalledTimes(2);
    spy1.mockRestore();

    // Request 2..4: Sarvam is skipped completely due to cooldown; only Gemini is called
    for (const [lang, expectedText] of [
      ["en", "Soil moisture is 22% for Coconut Grove."],
      ["hi", "कोकोनट ग्रोव में मिट्टी की नमी 22% है।"],
      ["kn", "ತೆಂಗಿನ ತೋಟದಲ್ಲಿ ಮಣ್ಣಿನ ತೇವಾಂಶ 22% ಇದೆ."],
    ] as const) {
      const spyNext = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: expectedText }] } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
      const resNext = await POST(
        new Request("http://localhost:3000/api/ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question: "Explain farm status", language: lang }),
        })
      );
      expect(resNext.status).toBe(200);
      const bodyNext = await resNext.json();
      expect(bodyNext.ok).toBe(true);
      expect(bodyNext.provider).toBe("gemini");
      expect(bodyNext.answer).toBe(expectedText);
      expect(spyNext).toHaveBeenCalledTimes(1);
      expect(String(spyNext.mock.calls[0][0])).toContain("generativelanguage.googleapis.com");
      spyNext.mockRestore();
    }
  });

  it("keeps Gemini primary over Sarvam, preserves real Gemini errors, and uses Gemini for /api/ai/translate and /api/llm/health", async () => {
    const { POST: chatPost } = await import("../app/api/ai/chat/route");
    const { POST: translatePost } = await import("../app/api/ai/translate/route");
    const { GET: healthGet } = await import("../app/api/llm/health/route");

    mockGetSessionFarmer.mockResolvedValue({ farmerId: 15, name: "Gireesh", mobile: "6678992650" });
    mockLoadFarmerAiContext.mockResolvedValue({
      farmName: "Banana Field",
      cropType: "Banana",
      soilMoisture: 18,
    });

    delete process.env.LLM_PROVIDER;
    delete process.env.BHOOMI_LLM_PROVIDER;
    process.env.GEMINI_API_KEY = "AQ.Ab8TestGeminiKey1234567890";
    process.env.SARVAM_API_KEY = "sk_live_test_sarvam_402";
    process.env.GEMINI_MODEL = "gemini-3.5-flash-lite";

    // 1. Default provider must be Gemini (not Sarvam)
    const cfg = detectAiConfig(process.env);
    expect(cfg.primaryProvider).toBe("gemini");

    // 2. When Gemini fails with 403, surface the real Gemini error — NEVER Sarvam 402
    const errSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 403, message: "API key not valid" } }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      })
    );
    const failRes = await chatPost(
      new Request("http://localhost:3000/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: "Why irrigate?", language: "en" }),
      })
    );
    expect(failRes.status).toBe(502);
    const failBody = await failRes.json();
    expect(failBody.ok).toBe(false);
    expect(failBody.provider).toBe("gemini");
    expect(failBody.code).toBe("llm_auth_failed");
    expect(failBody.error).toContain("Gemini");
    expect(failBody.error).not.toContain("Sarvam");
    expect(failBody.error).not.toContain("402");
    expect(errSpy).toHaveBeenCalledTimes(1);
    errSpy.mockRestore();

    // 3. /api/ai/translate uses Gemini directly when Gemini is primary (no Sarvam call)
    const trSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: "केले के खेत की सिंचाई करें।" }] } }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    const trRes = await translatePost(
      new Request("http://localhost:3000/api/ai/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Irrigate the banana field.", targetLanguage: "hi" }),
      })
    );
    expect(trRes.status).toBe(200);
    const trBody = await trRes.json();
    expect(trBody.ok).toBe(true);
    expect(trBody.translatedText).toContain("सिंचाई");
    expect(String(trSpy.mock.calls[0][0])).toContain("generativelanguage.googleapis.com");
    trSpy.mockRestore();

    // 4. /api/llm/health uses Gemini SDK and reports Connected when Gemini succeeds
    const healthSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "OK" }] } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    const hRes = await healthGet();
    expect(hRes.status).toBe(200);
    const hBody = await hRes.json();
    expect(hBody.ok).toBe(true);
    expect(hBody.provider).toBe("gemini");
    expect(hBody.api_connectivity).toBe("Connected");
    expect(hBody.error).toBeNull();
    healthSpy.mockRestore();
  });

  it("wraps PCM16 audio into playable WAV and falls back to Gemini TTS on Sarvam 402", async () => {
    const pcmRaw = Buffer.from([1, 0, 2, 0, 3, 0, 4, 0]).toString("base64");
    const wavB64 = wrapPcm16AsWavBase64(pcmRaw, 24000);
    const wavBuf = Buffer.from(wavB64, "base64");
    expect(wavBuf.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(wavBuf.subarray(8, 12).toString("ascii")).toBe("WAVE");
    expect(wavBuf.readUInt32LE(24)).toBe(24000);
    expect(wavBuf.length).toBe(44 + 8);
    expect(parseSampleRateFromMime("audio/L16;codec=pcm;rate=24000")).toBe(24000);

    const { POST: ttsPost } = await import("../app/api/ai/tts/route");
    mockGetSessionFarmer.mockResolvedValue({ farmerId: 15, name: "Gireesh", mobile: "6678992650" });
    process.env.SARVAM_API_KEY = "sk_live_test_sarvam_tts_exhausted";
    process.env.GEMINI_API_KEY = "AIzaSyTestGeminiTtsKey123456";

    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: "No credits available.", code: "insufficient_quota_error" } }), {
          status: 402,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ inlineData: { mimeType: "audio/L16;codec=pcm;rate=24000", data: pcmRaw } }],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    const res = await ttsPost(
      new Request("http://localhost:3000/api/ai/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Irrigate 1000 litres in Hindi.", language: "hi" }),
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.provider).toBe("gemini");
    expect(body.model).toBe("gemini-2.5-flash-preview-tts");
    expect(body.mimeType).toBe("audio/wav");
    expect(body.language).toBe("hi-IN");
    expect(Buffer.from(body.audioBase64, "base64").subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });
});
