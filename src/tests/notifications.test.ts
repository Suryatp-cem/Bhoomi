import { afterEach, describe, expect, it, vi } from "vitest";
import * as webpush from "web-push";
import manifest from "../app/manifest";
import { buildWeeklyWaterSeries } from "../components/WaterUsageRecharts";
import {
  DEFAULT_ALERT_THRESHOLDS,
  evaluateFieldAlertTriggers,
  formatFarmAlertSms,
  getEmailProviderConfig,
  getSendGridConfig,
  getTwilioConfig,
  getVapidConfig,
  isValidEmail,
  mapTwilioErrorMessage,
  sendSendGridEmail,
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

  it("returns not_configured for missing Twilio/SendGrid credentials and validates VAPID keypair/subject", async () => {
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.TWILIO_AUTH_TOKEN;
    delete process.env.TWILIO_FROM_NUMBER;
    delete process.env.SENDGRID_API_KEY;
    delete process.env.SENDGRID_FROM_EMAIL;
    delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;

    const sms = await sendTwilioSms("9876543210", "Test SMS");
    expect(sms.status).toBe("not_configured");
    expect(sms.detail).toContain("Not Configured");

    const email = await sendSendGridEmail("sup@example.com", "Test", "Body");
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
    delete process.env.SENDGRID_API_KEY;
    delete process.env.SENDGRID_FROM_EMAIL;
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

  it("validates SendGrid config, masks sender email, and skips invalid supervisor emails", async () => {
    const missingSg = getSendGridConfig({ NODE_ENV: "test" });
    expect(missingSg.configured).toBe(false);
    expect(missingSg.error).toContain("SENDGRID_API_KEY");

    const validSg = getSendGridConfig({
      NODE_ENV: "test",
      SENDGRID_API_KEY: "SG.test_key_123",
      SENDGRID_FROM_EMAIL: "alerts@bhoomi.example.com",
    });
    expect(validSg.configured).toBe(true);
    expect(validSg.fromEmailMasked).toBe("al***@bhoomi.example.com");
    expect(isValidEmail("supervisor@bhoomi.org")).toBe(true);
    expect(isValidEmail("not-an-email")).toBe(false);

    process.env.SENDGRID_API_KEY = "SG.test_key_123";
    process.env.SENDGRID_FROM_EMAIL = "alerts@bhoomi.example.com";
    const skippedEmail = await sendSendGridEmail("invalid-email", "Subject", "Body");
    expect(skippedEmail.status).toBe("skipped");
    expect(skippedEmail.detail).toContain("supervisor email");
  });
});
