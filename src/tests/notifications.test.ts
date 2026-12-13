import { afterEach, describe, expect, it, vi } from "vitest";
import * as webpush from "web-push";
import nodemailer from "nodemailer";
import manifest from "../app/manifest";
import { buildWeeklyWaterSeries } from "../components/WaterUsageRecharts";
import {
  DEFAULT_ALERT_THRESHOLDS,
  evaluateFieldAlertTriggers,
  formatFarmAlertSms,
  getEmailProviderConfig,
  getResendConfig,
  getSmtpConfig,
  getEmailWebhookConfig,
  getSmsProviderName,
  getTextbeltConfig,
  getTwilioConfig,
  getVapidConfig,
  isValidEmail,
  mapTwilioErrorMessage,
  sendResendEmail,
  sendSmtpEmail,
  sendWebhookEmail,
  sendTextbeltSms,
  sendTransactionalEmail,
  sendTwilioSms,
  sendWebPushToSubscriptions,
} from "../lib/notifications";
import { mobileLookupCandidates, normalizeMobileE164 } from "../lib/validation";

describe("PWA Manifest & Weekly Water Chart", () => {
  it("exposes a valid BHOOMI PWA manifest with icons and theme color", () => {
    const m = manifest();
    expect(m.short_name).toBe("BHOOMI");
    expect(m.display).toBe("standalone");
    expect(m.theme_color).toBe("#1b5e20");
    expect(m.icons?.some((i) => i.sizes === "192x192" && i.src === "/icon-192x192.png")).toBe(true);
    expect(m.icons?.some((i) => i.sizes === "512x512" && i.src === "/icon-512x512.png")).toBe(true);
  });

  it("aggregates 7-day completed, scheduled, and missed water litres and ignores rescheduled/cancelled", () => {
    const ref = new Date("2026-12-04T12:00:00");
    const series = buildWeeklyWaterSeries(
      [
        { scheduled_date: "2026-12-04", water_litres: 1200, status: "completed" },
        { scheduled_date: "2026-12-04", water_litres: 800, status: "pending" },
        { scheduled_date: "2026-12-04", water_litres: 500, status: "rescheduled" },
        { scheduled_date: "2026-12-03", water_litres: 500, status: "missed" },
      ],
      ref
    );
    expect(series).toHaveLength(7);
    const today = series.find((d) => d.date === "2026-12-04");
    const yesterday = series.find((d) => d.date === "2026-12-03");
    expect(today?.completed).toBe(1200);
    expect(today?.scheduled).toBe(800);
    expect(yesterday?.missed).toBe(500);
  });
});

describe("Multi-channel Alert Thresholds & Delivery", () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
    vi.restoreAllMocks();
  });

  it("evaluates per-field thresholds and ML trigger rules accurately", () => {
    const alerts = evaluateFieldAlertTriggers(
      {
        farmRecordId: 2,
        farmName: "green hub",
        cropName: "Banana",
        soilMoisture: 18,
        airTemperature: 39.5,
        forecastRainMm: 7.2,
        mlIrrigationRequired: true,
        mlConfidence: 0.92,
        recommendedLitres: 4500,
      },
      {
        ...DEFAULT_ALERT_THRESHOLDS,
        moisture_low_threshold: 25,
        heat_stress_temp_c: 38,
        rain_skip_mm: 5,
        ml_confidence_min: 0.7,
      }
    );

    const codes = alerts.map((a) => a.code);
    expect(codes).toContain("low_moisture");
    expect(codes).toContain("heat_stress");
    expect(codes).toContain("rain_skip");
    expect(codes).toContain("ml_irrigation_needed");
    expect(alerts.find((a) => a.code === "ml_irrigation_needed")?.message).toContain("92% confidence");
  });

  it("returns not_configured for missing Twilio/Resend credentials and validates VAPID keypair/subject", async () => {
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.TWILIO_AUTH_TOKEN;
    delete process.env.TWILIO_FROM_NUMBER;
    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_FROM_EMAIL;
    delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;

    const sms = await sendTwilioSms("9876543210", "Test SMS");
    expect(sms.status).toBe("not_configured");
    expect(sms.detail).toContain("Not Configured");

    const email = await sendResendEmail("sup@example.com", "Test", "Body");
    expect(email.status).toBe("not_configured");
    expect(email.detail).toContain("Not Configured");

    const pushMissing = await sendWebPushToSubscriptions(
      [{ endpoint: "https://example.com/push", p256dh: "k", auth: "a" }],
      { title: "Alert", body: "Test" }
    );
    expect(pushMissing.sent).toBe(0);
    expect(pushMissing.detail).toContain("VAPID");

    const keys = webpush.generateVAPIDKeys();
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = keys.publicKey;
    process.env.VAPID_PRIVATE_KEY = keys.privateKey;
    process.env.VAPID_SUBJECT = "mailto:alerts@bhoomi.local";
    const badSubj = getVapidConfig();
    expect(badSubj.keyPairValid).toBe(true);
    expect(badSubj.subjectValid).toBe(false);
    expect(badSubj.error).toContain(".local");

    process.env.VAPID_SUBJECT = "mailto:alerts@bhoomi.app";
    const goodCfg = getVapidConfig();
    expect(goodCfg.keyPairValid).toBe(true);
    expect(goodCfg.subjectValid).toBe(true);
    expect(goodCfg.error).toBeNull();
  });

  it("normalizes E.164 phone numbers, reads TWILIO_PHONE_NUMBER, and formats farmer SMS alerts", () => {
    expect(normalizeMobileE164("+918921068576")).toBe("+918921068576");
    expect(normalizeMobileE164("8921068576")).toBe("+918921068576");
    expect(normalizeMobileE164("+14155552671")).toBe("+14155552671");
    expect(normalizeMobileE164("12345")).toBeNull();
    expect(mobileLookupCandidates("+918921068576")).toEqual(["+918921068576", "8921068576"]);

    process.env.TWILIO_ACCOUNT_SID = "ACtest123";
    process.env.TWILIO_AUTH_TOKEN = "tokentest123";
    process.env.TWILIO_PHONE_NUMBER = "+17372212163";
    process.env.TWILIO_TO_PHONE_NUMBER = "+918921068576";
    const tCfg = getTwilioConfig(process.env);
    expect(tCfg.configured).toBe(true);
    expect(tCfg.fromNumber).toBe("+17372212163");
    expect(tCfg.testRecipientConfigured).toBe(true);
    expect(tCfg.senderMasked).not.toContain("2212");

    const sms = formatFarmAlertSms(
      {
        farmRecordId: 2,
        farmName: "Green Hub",
        cropName: "Banana",
        soilMoisture: 22,
        recommendedLitres: 5000,
        recommendedMm: 12.5,
      },
      {
        code: "low_moisture",
        severity: "critical",
        title: "Low Soil Moisture — Green Hub",
        reason: "Soil moisture (22.0%) is at or below the 25% threshold.",
        message: "Green Hub (Banana): low moisture",
      },
      "Ramesh"
    );
    expect(sms).toContain("BHOOMI FARM ALERT");
    expect(sms).toContain("Dear Ramesh,");
    expect(sms).toContain("Banana field (Green Hub)");
    expect(sms).toContain("Current soil moisture: 22.0%.");
    expect(sms).toContain("5,000 L / 12.5 mm");
  });

  it("maps Twilio Trial errors 572006, 572002, and 21608 separately with accurate remediation flags", () => {
    const trialTemplateErr = mapTwilioErrorMessage({
      status: 400,
      code: 572006,
      message: "Invalid template name. Trial accounts can only use predefined SMS templates.",
    });
    expect(trialTemplateErr.httpStatus).toBe(400);
    expect(trialTemplateErr.errorCode).toBe(572006);
    expect(trialTemplateErr.upgradeRequired).toBe(true);
    expect(trialTemplateErr.verificationRequired).toBe(false);
    expect(trialTemplateErr.detail).toContain("572006");
    expect(trialTemplateErr.detail).toContain("Verifying a recipient phone number alone does not resolve this");

    const unverifiedTrialDestErr = mapTwilioErrorMessage({
      status: 422,
      code: 572002,
      message: "No Twilio trial phone number is assigned for messaging to this destination number.",
    });
    expect(unverifiedTrialDestErr.httpStatus).toBe(422);
    expect(unverifiedTrialDestErr.errorCode).toBe(572002);
    expect(unverifiedTrialDestErr.upgradeRequired).toBe(true);
    expect(unverifiedTrialDestErr.verificationRequired).toBe(true);
    expect(unverifiedTrialDestErr.detail).toContain("572002");
    expect(unverifiedTrialDestErr.detail).toContain("Verified Caller ID");

    const unverifiedErr = mapTwilioErrorMessage({
      status: 400,
      code: 21608,
      message: "The number is unverified",
    });
    expect(unverifiedErr.httpStatus).toBe(400);
    expect(unverifiedErr.errorCode).toBe(21608);
    expect(unverifiedErr.verificationRequired).toBe(true);
    expect(unverifiedErr.detail).toContain("21608");
  });

  it("keeps modular email provider Not Configured until a supported provider is connected", async () => {
    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_FROM_EMAIL;
    delete process.env.EMAIL_PROVIDER;

    const modDefault = getEmailProviderConfig({ NODE_ENV: "test" });
    expect(modDefault.configured).toBe(false);
    expect(modDefault.providerLabel).toBe("Not Configured");

    const altPending = getEmailProviderConfig({ NODE_ENV: "test", EMAIL_PROVIDER: "resend" });
    expect(altPending.configured).toBe(false);
    expect(altPending.error).toContain("resend");

    const emailOutcome = await sendTransactionalEmail("supervisor@bhoomi.org", "Alert", "Body");
    expect(emailOutcome.status).toBe("not_configured");
    expect(emailOutcome.detail).toContain("Not Configured");
  });

  it("validates Resend config, masks sender email, and skips invalid supervisor emails", async () => {
    const missingResend = getResendConfig({ NODE_ENV: "test" });
    expect(missingResend.configured).toBe(false);
    expect(missingResend.error).toContain("RESEND_API_KEY");

    const validResend = getResendConfig({
      NODE_ENV: "test",
      RESEND_API_KEY: "re_test_key_123",
      RESEND_FROM_EMAIL: "alerts@bhoomi.example.com",
    });
    expect(validResend.configured).toBe(true);
    expect(validResend.fromEmailMasked).toBe("al***@bhoomi.example.com");
    expect(isValidEmail("supervisor@bhoomi.org")).toBe(true);
    expect(isValidEmail("not-an-email")).toBe(false);

    process.env.RESEND_API_KEY = "re_test_key_123";
    process.env.RESEND_FROM_EMAIL = "alerts@bhoomi.example.com";
    const skippedEmail = await sendResendEmail("invalid-email", "Subject", "Body");
    expect(skippedEmail.status).toBe("skipped");
    expect(skippedEmail.detail).toContain("supervisor email");
  });

  it("triggers sensor_failure for offline/faulty, never-reported, stale, and high-invalid sensors, and stays clear when healthy", () => {
    const nowMs = Date.parse("2026-12-09T12:00:00.000Z");

    const neverReported = evaluateFieldAlertTriggers(
      {
        farmRecordId: 7,
        farmName: "South Block",
        cropName: "Rice",
        registeredSensorCount: 2,
        offlineSensors: [],
        lastValidReadingAt: null,
        recentReadingsTotal24h: 0,
        recentInvalidReadings24h: 0,
        nowMs,
      },
      DEFAULT_ALERT_THRESHOLDS
    );
    const nrAlert = neverReported.find((a) => a.code === "sensor_failure");
    expect(nrAlert).toBeDefined();
    expect(nrAlert?.severity).toBe("critical");
    expect(nrAlert?.reason).toContain("never reported");
    expect(nrAlert?.reason).toContain("Suggested action:");

    const staleAndOffline = evaluateFieldAlertTriggers(
      {
        farmRecordId: 7,
        farmName: "South Block",
        cropName: "Rice",
        registeredSensorCount: 2,
        offlineSensors: ["Probe-1 (S-01)"],
        lastValidReadingAt: "2026-12-09T02:00:00.000Z", // 10h old
        recentReadingsTotal24h: 5,
        recentInvalidReadings24h: 4, // 80% invalid
        nowMs,
      },
      { ...DEFAULT_ALERT_THRESHOLDS, sensor_stale_hours: 4 }
    );
    const sfAlert = staleAndOffline.find((a) => a.code === "sensor_failure");
    expect(sfAlert).toBeDefined();
    expect(sfAlert?.severity).toBe("critical");
    expect(sfAlert?.reason).toContain("Offline/faulty sensor(s): Probe-1 (S-01)");
    expect(sfAlert?.reason).toContain("10.0h (limit 4h)");
    expect(sfAlert?.reason).toContain("80% invalid readings (4/5)");

    const mildlyStale = evaluateFieldAlertTriggers(
      {
        farmRecordId: 7,
        farmName: "South Block",
        registeredSensorCount: 1,
        offlineSensors: [],
        lastValidReadingAt: "2026-12-09T04:00:00.000Z", // 8h old vs 6h threshold (< 2x)
        recentReadingsTotal24h: 2,
        recentInvalidReadings24h: 0,
        nowMs,
      },
      { ...DEFAULT_ALERT_THRESHOLDS, sensor_stale_hours: 6 }
    );
    expect(mildlyStale.find((a) => a.code === "sensor_failure")?.severity).toBe("warning");

    const healthy = evaluateFieldAlertTriggers(
      {
        farmRecordId: 7,
        farmName: "South Block",
        soilMoisture: 45,
        registeredSensorCount: 1,
        offlineSensors: [],
        lastValidReadingAt: "2026-12-09T11:30:00.000Z", // 0.5h old
        recentReadingsTotal24h: 10,
        recentInvalidReadings24h: 1, // 10% invalid
        nowMs,
      },
      { ...DEFAULT_ALERT_THRESHOLDS, sensor_stale_hours: 6 }
    );
    expect(healthy.find((a) => a.code === "sensor_failure")).toBeUndefined();
  });

  it("supports Textbelt SMS config fallback, accepted (unconfirmed) status, and key redaction on quota/country errors", async () => {
    delete process.env.TEXTBELT_API_KEY;
    delete process.env.SMS_PROVIDER;

    expect(getSmsProviderName(process.env)).toBe("textbelt");
    const defaultCfg = getTextbeltConfig(process.env);
    expect(defaultCfg.apiKey).toBe("textbelt");
    expect(defaultCfg.usingFreeTestKey).toBe(true);
    expect(defaultCfg.endpoint).toBe("https://textbelt.com/text");

    process.env.TEXTBELT_API_KEY = "tb_custom_secret_key";
    const customCfg = getTextbeltConfig(process.env);
    expect(customCfg.apiKey).toBe("tb_custom_secret_key");
    expect(customCfg.usingFreeTestKey).toBe(false);

    const badNum = await sendTextbeltSms("123", "Hello", process.env);
    expect(badNum.status).toBe("failed");
    expect(badNum.httpStatus).toBe(400);

    // Accepted by gateway -> deliveryStatus MUST be 'accepted', never 'delivered'
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: true, textId: "776655", quotaRemaining: 4 }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    const accepted = await sendTextbeltSms("9876543210", "BHOOMI alert", process.env);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://textbelt.com/text",
      expect.objectContaining({ method: "POST" })
    );
    expect(accepted.status).toBe("sent");
    expect(accepted.deliveryStatus).toBe("accepted");
    expect(accepted.deliveryStatus).not.toBe("delivered");
    expect(accepted.twilioSid).toBe("textbelt:776655");
    expect(accepted.detail).toContain("carrier delivery unconfirmed");

    // Out of quota with key inside URL -> failed + redacted key
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: "Out of quota. Refill at https://textbelt.com/purchase?key=tb_custom_secret_key",
          quotaRemaining: 0,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    const noQuota = await sendTextbeltSms("+919876543210", "BHOOMI alert", process.env);
    expect(noQuota.status).toBe("failed");
    expect(noQuota.deliveryStatus).toBe("failed");
    expect(noQuota.httpStatus).toBe(402);
    expect(noQuota.detail).not.toContain("tb_custom_secret_key");
    expect(noQuota.detail).toContain("[REDACTED]");

    // Country blocked with free test key
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: "Sorry, free SMS are disabled for this country due to abuse.",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    const countryBlocked = await sendTextbeltSms("+919876543210", "BHOOMI alert", process.env);
    expect(countryBlocked.status).toBe("failed");
    expect(countryBlocked.detail).toContain("disabled for this country");
  });

  it("supports Gmail/SMTP App Password email config and sends to any recipient email entered in UI", async () => {
    const missing = getSmtpConfig({ NODE_ENV: "test", EMAIL_PROVIDER: "gmail" });
    expect(missing.configured).toBe(false);
    expect(missing.error).toContain("SMTP_USER");

    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "test",
      EMAIL_PROVIDER: "gmail",
      SMTP_USER: "bhoomi.alerts@gmail.com",
      SMTP_PASS: "abcd efgh ijkl mnop",
    };
    const cfg = getSmtpConfig(env);
    expect(cfg.configured).toBe(true);
    expect(cfg.host).toBe("smtp.gmail.com");
    expect(cfg.port).toBe(465);
    expect(cfg.secure).toBe(true);
    expect(cfg.pass).toBe("abcdefghijklmnop");

    const providerCfg = getEmailProviderConfig(env);
    expect(providerCfg.configured).toBe(true);
    expect(providerCfg.provider).toBe("smtp");
    expect(providerCfg.providerLabel).toBe("Gmail SMTP");

    const sendMailMock = vi.fn().mockResolvedValueOnce({ messageId: "<msg-1@gmail.com>" });
    const createTransportSpy = vi.spyOn(nodemailer, "createTransport").mockReturnValueOnce({
      sendMail: sendMailMock,
    } as unknown as ReturnType<typeof nodemailer.createTransport>);

    const res = await sendTransactionalEmail(
      "another.farmer@yahoo.com",
      "[BHOOMI] Test Alert",
      "Irrigation needed",
      "<p>Irrigation needed</p>",
      env
    );
    expect(createTransportSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "smtp.gmail.com",
        port: 465,
        secure: true,
      })
    );
    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "another.farmer@yahoo.com",
        subject: "[BHOOMI] Test Alert",
      })
    );
    expect(res.status).toBe("sent");
    expect(res.deliveryStatus).toBe("accepted");
    expect(res.recipient).toBe("another.farmer@yahoo.com");
    expect(res.detail).toContain("Gmail SMTP");

    const skipped = await sendSmtpEmail("", "Subj", "Body", undefined, env);
    expect(skipped.status).toBe("skipped");

    // When EMAIL_PROVIDER=resend uses sandbox onboarding@resend.dev, configured Gmail SMTP takes precedence
    const mixedEnv: NodeJS.ProcessEnv = {
      NODE_ENV: "test",
      EMAIL_PROVIDER: "resend",
      RESEND_API_KEY: "re_test_123",
      RESEND_FROM_EMAIL: "onboarding@resend.dev",
      SMTP_USER: '"bhoomi.alerts@gmail.com"',
      SMTP_PASS: '"abcd efgh ijkl mnop"',
    };
    const mixedProvider = getEmailProviderConfig(mixedEnv);
    expect(mixedProvider.configured).toBe(true);
    expect(mixedProvider.provider).toBe("smtp");
    expect(mixedProvider.providerLabel).toBe("Gmail SMTP");

    // HTTPS Google Apps Script relay takes priority on Render Free tier and works over port 443
    const webhookEnv: NodeJS.ProcessEnv = {
      ...mixedEnv,
      GMAIL_WEBHOOK_URL: "https://script.google.com/macros/s/AKfycbTestRelay/exec",
      GMAIL_WEBHOOK_SECRET: "sec_123",
    };
    const webhookCfg = getEmailWebhookConfig(webhookEnv);
    expect(webhookCfg.configured).toBe(true);
    const webhookProvider = getEmailProviderConfig(webhookEnv);
    expect(webhookProvider.configured).toBe(true);
    expect(webhookProvider.provider).toBe("webhook");
    expect(webhookProvider.providerLabel).toBe("Gmail HTTPS Relay");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    const webhookRes = await sendWebhookEmail(
      "farmer2@example.com",
      "[BHOOMI] Alert",
      "Water needed",
      "<p>Water needed</p>",
      webhookEnv
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://script.google.com/macros/s/AKfycbTestRelay/exec",
      expect.objectContaining({ method: "POST" })
    );
    expect(webhookRes.status).toBe("sent");
    expect(webhookRes.recipient).toBe("farmer2@example.com");
    expect(webhookRes.provider).toBe("webhook");
  });
});
