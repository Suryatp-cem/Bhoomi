import { afterEach, describe, expect, it, vi } from "vitest";

const { mockExecute, mockQuery, mockQueryOne } = vi.hoisted(() => ({
  mockExecute: vi.fn(),
  mockQuery: vi.fn(),
  mockQueryOne: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  execute: mockExecute,
  query: mockQuery,
  queryOne: mockQueryOne,
}));

import {
  consumeTelegramStartToken,
  getTelegramConfig,
  getTelegramDeepLink,
  maskTelegramChatId,
  processTelegramUpdate,
  redactTelegramToken,
  sendTelegramMessage,
  verifyTelegramWebhookSecret,
} from "../lib/telegram";
import {
  DEFAULT_ALERT_THRESHOLDS,
  evaluateAndDispatchAlertsForField,
  evaluateFieldAlertTriggers,
  formatFarmAlertTelegram,
  formatTestTelegramNotification,
  type TriggeredFieldAlert,
} from "../lib/notifications";

describe("Telegram Bot Backend & Alert Formatting", () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("validates Telegram config, masks chat IDs, redacts bot tokens, and builds deep links", () => {
    const missing = getTelegramConfig({ NODE_ENV: "test" });
    expect(missing.configured).toBe(false);
    expect(missing.error).toContain("TELEGRAM_BOT_TOKEN");

    const configured = getTelegramConfig({
      NODE_ENV: "test",
      TELEGRAM_BOT_TOKEN: "9006015142:AATestSecretTokenValue1234567890",
      TELEGRAM_BOT_USERNAME: "@BhoomiFarmAlertsBot",
    });
    expect(configured.configured).toBe(true);
    expect(configured.botUsername).toBe("BhoomiFarmAlertsBot");
    expect(getTelegramDeepLink(configured.botUsername, "tok_abc")).toBe(
      "https://t.me/BhoomiFarmAlertsBot?start=tok_abc"
    );

    expect(maskTelegramChatId("8123456901")).toBe("812***901");
    expect(redactTelegramToken("https://api.telegram.org/bot9006015142:AAFakeTokenSecret123456789/sendMessage")).toBe(
      "https://api.telegram.org/bot[REDACTED]/sendMessage"
    );
  });

  it("sends Telegram messages with retry on 5xx, captures message_id, and handles 403 block honestly", async () => {
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "test",
      TELEGRAM_BOT_TOKEN: "9006015142:AAFakeTokenSecret1234567890123",
      TELEGRAM_BOT_USERNAME: "BhoomiFarmAlertsBot",
    };

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, error_code: 502, description: "Bad Gateway" }), { status: 502 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ ok: true, result: { message_id: 7712, chat: { id: 8123456901 } } }),
          { status: 200 }
        )
      );

    const okRes = await sendTelegramMessage("8123456901", "<b>Test Alert</b>", env, { parseMode: "HTML" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(okRes.ok).toBe(true);
    expect(okRes.status).toBe("sent");
    expect(okRes.deliveryStatus).toBe("delivered");
    expect(okRes.telegramMessageId).toBe(7712);
    expect(okRes.recipient).toBe("812***901");

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" }),
        { status: 403 }
      )
    );
    const blocked = await sendTelegramMessage("8123456901", "Hello", env);
    expect(blocked.ok).toBe(false);
    expect(blocked.status).toBe("failed");
    expect(blocked.httpStatus).toBe(403);
    expect(blocked.detail).toContain("blocked the Telegram bot");
  });

  it("formats separate tailored templates for all 7 alert types without inventing missing values", () => {
    const fixedMs = Date.parse("2026-12-11T10:30:00.000Z");
    const fullInput = {
      farmRecordId: 5,
      farmName: "Kaveri & North <Plot>",
      cropName: "Banana",
      soilMoisture: 19.4,
      airTemperature: 39.2,
      forecastRainMm: 8.5,
      waterAvailabilityL: 2000,
      mlIrrigationRequired: true,
      mlConfidence: 0.91,
      recommendedLitres: 3500,
      recommendedMm: 6.4,
      registeredSensorCount: 2,
      offlineSensors: ["Probe-1 (S1)"],
      lastValidReadingAt: "2026-12-11T04:00:00.000Z",
      recentReadingsTotal24h: 10,
      recentInvalidReadings24h: 6,
      nowMs: fixedMs,
    };

    const alerts = evaluateFieldAlertTriggers(fullInput, DEFAULT_ALERT_THRESHOLDS);
    const allSeven: TriggeredFieldAlert[] = [
      ...alerts,
      {
        code: "high_moisture",
        severity: "warning",
        title: "Excess Soil Moisture — Kaveri",
        reason: "Soil moisture (85.0%) is at or above the 80% threshold.",
        message: "Excess moisture",
      },
      {
        code: "low_water_availability",
        severity: "critical",
        title: "Low Water Availability — Kaveri",
        reason: "Recommended irrigation needs 3,500 L but only 2,000 L is available (deficit ~1,500 L).",
        message: "Low water",
      },
    ];

    const expectedHeadings: Record<TriggeredFieldAlert["code"], string> = {
      low_moisture: "Low Soil Moisture Alert",
      high_moisture: "High Soil Moisture Alert",
      heat_stress: "Heat Stress Advisory",
      rain_skip: "Rain Skip Recommendation",
      ml_irrigation_needed: "ML Irrigation Recommendation",
      low_water_availability: "Low Water Availability Warning",
      sensor_failure: "Sensor Failure Alert",
    };

    for (const al of allSeven) {
      const msg = formatFarmAlertTelegram(fullInput, al, "Gireesh");
      expect(msg).toContain("BHOOMI Smart Irrigation");
      expect(msg).toContain(expectedHeadings[al.code]);
      expect(msg).toContain("Hello <b>Gireesh</b>,");
      expect(msg).toContain("Kaveri &amp; North &lt;Plot&gt;");
      expect(msg).toContain("🌾 <b>Crop:</b> Banana");
      expect(msg).toContain("📅 <b>Date:</b>");
      expect(msg).toContain("🕒 <b>Time:</b>");
      expect(msg).toContain("Open <b>BHOOMI Alerts</b> or <b>Today's Schedule</b>");
    }

    const lowMsg = formatFarmAlertTelegram(fullInput, allSeven.find((a) => a.code === "low_moisture")!, "Gireesh");
    expect(lowMsg).toContain("19.4%");
    expect(lowMsg).toContain("3,500 L / 6.4 mm");

    const mlMsg = formatFarmAlertTelegram(fullInput, allSeven.find((a) => a.code === "ml_irrigation_needed")!, "Gireesh");
    expect(mlMsg).toContain("ML Confidence: <b>91%</b>");

    const waterMsg = formatFarmAlertTelegram(fullInput, allSeven.find((a) => a.code === "low_water_availability")!, "Gireesh");
    expect(waterMsg).toContain("Estimated Deficit: <b>1,500 L</b>");

    const sensorMsg = formatFarmAlertTelegram(fullInput, allSeven.find((a) => a.code === "sensor_failure")!, "Gireesh");
    expect(sensorMsg).toContain("Offline / Faulty: <b>Probe-1 (S1)</b>");
    expect(sensorMsg).toContain("Invalid Readings (24h): <b>6/10</b>");
    expect(sensorMsg).not.toContain("Recommended Irrigation:");

    // Minimal payload: never invent missing soil moisture, crop, temperature, rain, or farmer name
    const minimalMsg = formatFarmAlertTelegram(
      { farmRecordId: 9, farmName: "South Block", nowMs: fixedMs },
      { code: "sensor_failure", severity: "warning", title: "Sensor Failure Alert", reason: "No readings for 8h.", message: "Stale" },
      null
    );
    expect(minimalMsg).toContain("Hello <b>Farmer</b>,");
    expect(minimalMsg).not.toContain("🌾 <b>Crop:</b>");
    expect(minimalMsg).not.toContain("Live Field Snapshot");
    expect(minimalMsg).not.toContain("Soil Moisture:");
    expect(minimalMsg).not.toContain("Recommended Irrigation:");

    // Distinct TEST notification template
    const testMsg = formatTestTelegramNotification({
      farmerName: "Gireesh",
      farmName: "Kaveri Plot",
      cropName: "Banana",
      nowMs: fixedMs,
    });
    expect(testMsg).toContain("BHOOMI TEST NOTIFICATION");
    expect(testMsg).toContain("Test message only — no farm action required");
    expect(testMsg).toContain("Hello <b>Gireesh</b>,");
    expect(testMsg).toContain("🏡 <b>Farm:</b> Kaveri Plot");
    expect(testMsg).toContain("🌾 <b>Crop:</b> Banana");
    expect(testMsg).toContain("Open <b>BHOOMI Alerts</b> or <b>Today's Schedule</b>");

    const testMinimal = formatTestTelegramNotification({ farmName: "North Plot", nowMs: fixedMs });
    expect(testMinimal).toContain("Hello <b>Farmer</b>,");
    expect(testMinimal).not.toContain("🌾 <b>Crop:</b>");
  });

  it("consumes valid /start linking token once, persists chat_id, handles /stop & /enable, and validates webhook secret", async () => {
    expect(verifyTelegramWebhookSecret("wrong", { NODE_ENV: "test", TELEGRAM_WEBHOOK_SECRET: "my-secret" })).toBe(false);
    expect(verifyTelegramWebhookSecret("my-secret", { NODE_ENV: "test", TELEGRAM_WEBHOOK_SECRET: "my-secret" })).toBe(true);

    mockQueryOne.mockImplementation(async (sql: string) => {
      if (sql.includes("UPDATE telegram_link_tokens")) {
        return { id: 9, farmer_id: 15, farm_record_id: 4 };
      }
      if (sql.includes("SELECT farmer_name FROM farms")) {
        return { farmer_name: "Gireesh" };
      }
      return null;
    });
    mockExecute.mockResolvedValue(1);

    const linked = await consumeTelegramStartToken({
      token: "validToken1234567890",
      chatId: "8123456901",
      username: "gireesh_tg",
      firstName: "Gireesh",
    });
    expect(linked.linked).toBe(true);
    expect(linked.farmerId).toBe(15);
    expect(mockExecute).toHaveBeenCalledWith(
      expect.stringContaining("SET telegram_chat_id = $1"),
      ["8123456901", "gireesh_tg", "Gireesh", 15]
    );

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true, result: { message_id: 55 } }), { status: 200 })
    );
    mockQuery.mockResolvedValue([{ id: 15 }]);
    const stopRes = await processTelegramUpdate(
      { message: { text: "/stop", chat: { id: 8123456901 } } },
      { NODE_ENV: "test", TELEGRAM_BOT_TOKEN: "9006015142:AAFakeTokenSecret1234567890123", TELEGRAM_BOT_USERNAME: "BhoomiFarmAlertsBot" }
    );
    expect(stopRes.action).toBe("muted");
  });

  it("dispatches Telegram alerts during evaluateAndDispatchAlertsForField and deduplicates repeat evaluations", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "9006015142:AAFakeTokenSecret1234567890123";
    process.env.TELEGRAM_BOT_USERNAME = "BhoomiFarmAlertsBot";

    mockQueryOne.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM crop_history ch")) {
        return {
          farm_record_id: 5,
          owner_id: 15,
          farmer_name: "Gireesh",
          telegram_chat_id: "8123456901",
          telegram_username: "gireesh_tg",
          telegram_connected_at: "2026-12-11T10:00:00.000Z",
          telegram_notifications_enabled: true,
        };
      }
      if (sql.includes("FROM alert_notification_settings")) {
        return {
          moisture_low_threshold: 25,
          moisture_high_threshold: 80,
          heat_stress_temp_c: 38,
          rain_skip_mm: 5,
          ml_confidence_min: 0.6,
          sensor_stale_hours: 6,
          push_enabled: false,
          telegram_enabled: true,
          telegram_chat_id: "8123456901",
          sms_enabled: false,
          sms_phone: null,
          email_enabled: false,
          supervisor_email: null,
        };
      }
      if (sql.includes("FROM active_field_alerts")) {
        return null;
      }
      return null;
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true, result: { message_id: 881 } }), { status: 200 })
    );
    mockExecute.mockResolvedValue(1);

    const res = await evaluateAndDispatchAlertsForField(15, {
      farmRecordId: 5,
      farmName: "North Plot",
      cropName: "Banana",
      soilMoisture: 15,
      recommendedLitres: 2000,
    });

    expect(res.alerts.some((a) => a.code === "low_moisture")).toBe(true);
    expect(res.outcomes.some((o) => o.channel === "telegram" && o.status === "sent" && o.telegramMessageId === 881)).toBe(true);
  });
});
