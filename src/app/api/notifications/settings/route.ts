export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import {
  getEmailProviderConfig,
  getRuntimeNotificationEnv,
  getSmsProviderName,
  getTextbeltConfig,
  getTextbeltQuota,
  getTwilioConfig,
  getVapidConfig,
  isValidEmail,
  loadFieldAlertSettings,
  maskPhoneNumber,
} from "@/lib/notifications";
import { explainSmsFailureReason } from "@/lib/smsUi";
import { normalizeMobileE164 } from "@/lib/validation";

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export async function GET(req: Request) {
  const farmer = await getSessionFarmer();
  if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

  const url = new URL(req.url);
  const farmRecordId = Number(url.searchParams.get("farmRecordId"));
  if (!Number.isFinite(farmRecordId) || farmRecordId <= 0) {
    return NextResponse.json({ ok: false, error: "farmRecordId is required." }, { status: 400 });
  }

  const owned = await queryOne<{ id: number }>(
    `SELECT id FROM crop_history WHERE id = $1 AND farm_id = $2`,
    [farmRecordId, farmer.farmerId]
  );
  if (!owned) return NextResponse.json({ ok: false, error: "Farm record not found." }, { status: 404 });

  const settings = await loadFieldAlertSettings(farmer.farmerId, farmRecordId);
  const farmerPhoneRow = await queryOne<{
    mobile: string | null;
    mobile_verified: boolean;
    sms_opt_in: boolean;
  }>(
    `SELECT mobile, COALESCE(mobile_verified, FALSE) AS mobile_verified, COALESCE(sms_opt_in, FALSE) AS sms_opt_in
       FROM farms WHERE id = $1 LIMIT 1`,
    [farmer.farmerId]
  ).catch(() => null);

  const env = getRuntimeNotificationEnv();
  const vapid = getVapidConfig(env);
  const smsProvider = getSmsProviderName(env);
  const textbeltCfg = getTextbeltConfig(env);
  const twilioCfg = getTwilioConfig(env);
  const emailCfg = getEmailProviderConfig(env);

  const [subCountRow, lastSmsLog, lastPushLog, lastEmailLog, textbeltQuota] = await Promise.all([
    queryOne<{ c: string }>(
      `SELECT COUNT(*)::text AS c FROM push_subscriptions WHERE farmer_id = $1`,
      [farmer.farmerId]
    ).catch(() => null),
    queryOne<{ status: string; delivery_status: string | null; http_status: number | null; provider_response: string | null }>(
      `SELECT status, delivery_status, http_status, provider_response
         FROM notification_delivery_logs
        WHERE farmer_id = $1 AND farm_record_id = $2 AND channel = 'sms'
        ORDER BY created_at DESC LIMIT 1`,
      [farmer.farmerId, farmRecordId]
    ).catch(() => null),
    queryOne<{ status: string; http_status: number | null; provider_response: string | null }>(
      `SELECT status, http_status, provider_response
         FROM notification_delivery_logs
        WHERE farmer_id = $1 AND farm_record_id = $2 AND channel = 'push'
        ORDER BY created_at DESC LIMIT 1`,
      [farmer.farmerId, farmRecordId]
    ).catch(() => null),
    queryOne<{ status: string; http_status: number | null; provider_response: string | null }>(
      `SELECT status, http_status, provider_response
         FROM notification_delivery_logs
        WHERE farmer_id = $1 AND farm_record_id = $2 AND channel = 'email'
        ORDER BY created_at DESC LIMIT 1`,
      [farmer.farmerId, farmRecordId]
    ).catch(() => null),
    smsProvider === "textbelt"
      ? getTextbeltQuota(env)
      : Promise.resolve({ ok: true, quotaRemaining: null, error: null }),
  ]);

  const subscriptionCount = Number(subCountRow?.c ?? 0);
  const pushValid = vapid.configured && vapid.keyPairValid && vapid.subjectValid;
  const pushState: "working" | "not_configured" | "failed" = !pushValid
    ? "not_configured"
    : lastPushLog?.status === "failed"
      ? "failed"
      : "working";

  const smsErrMatch = lastSmsLog?.provider_response?.match(/\b(572006|572002|21608|20003|21211|21614)\b/);
  const lastSmsErrorCode = smsErrMatch ? Number(smsErrMatch[1]) : null;
  const smsTrialRestricted = lastSmsErrorCode === 572006 || lastSmsErrorCode === 572002 || lastSmsErrorCode === 21608;
  const smsEffStatus = (lastSmsLog?.delivery_status || lastSmsLog?.status || "").toLowerCase();

  // Proactively flag trial restriction when Twilio is configured but no SMS
  // has been successfully delivered. Trial accounts always block custom SMS
  // bodies (572006) and reject unverified recipients (572002/21608).
  const hasSuccessfulSms = lastSmsLog && (smsEffStatus === "delivered" || smsEffStatus === "sent");
  const proactiveTrialRestricted = twilioCfg.configured && !hasSuccessfulSms && !lastSmsLog;

  const twilioState: "connected" | "trial_restricted" | "ready" | "failed" | "not_configured" = !twilioCfg.configured
    ? "not_configured"
    : smsEffStatus === "delivered" || smsEffStatus === "sent"
      ? "connected"
      : smsTrialRestricted || proactiveTrialRestricted
        ? "trial_restricted"
        : lastSmsLog?.status === "failed"
          ? "failed"
          : "ready";

  const emailState: "connected" | "not_configured" | "failed" = !emailCfg.configured
    ? "not_configured"
    : lastEmailLog?.status === "failed"
      ? "failed"
      : "connected";

  const textbeltResp = lastSmsLog?.provider_response || "";
  const textbeltOutOfQuota =
    textbeltQuota.quotaRemaining === 0 || /out of quota/i.test(textbeltResp);
  const textbeltCountryBlocked = /disabled for this country/i.test(textbeltResp);
  const textbeltState:
    | "delivered"
    | "accepted"
    | "out_of_quota"
    | "country_restricted"
    | "failed"
    | "ready" = textbeltOutOfQuota
    ? "out_of_quota"
    : textbeltCountryBlocked
      ? "country_restricted"
      : smsEffStatus === "delivered"
        ? "delivered"
        : smsEffStatus === "accepted" || smsEffStatus === "sent"
          ? "accepted"
          : lastSmsLog?.status === "failed"
            ? "failed"
            : "ready";

  const textbeltError = textbeltOutOfQuota
    ? "Textbelt account has no remaining credits."
    : textbeltCountryBlocked
      ? "Free Textbelt SMS is not available for this destination."
      : textbeltQuota.error
        ? explainSmsFailureReason(textbeltQuota.error, "textbelt")
        : lastSmsLog?.status === "failed" && /textbelt/i.test(textbeltResp)
          ? explainSmsFailureReason(textbeltResp, "textbelt")
          : null;

  const customOverride =
    settings.sms_phone && farmerPhoneRow?.mobile && settings.sms_phone !== farmerPhoneRow.mobile
      ? maskPhoneNumber(settings.sms_phone)
      : null;

  return NextResponse.json({
    ok: true,
    farmRecordId,
    smsProvider,
    settings: {
      ...settings,
      sms_phone: customOverride ?? "",
      sms_phone_masked: maskPhoneNumber(settings.sms_phone),
    },
    farmerPhone: {
      mobileMasked: maskPhoneNumber(farmerPhoneRow?.mobile),
      mobile_verified: Boolean(farmerPhoneRow?.mobile_verified),
      sms_opt_in: Boolean(farmerPhoneRow?.sms_opt_in),
    },
    pushStatus: {
      configured: pushValid,
      state: pushState,
      subscriptionCount,
      lastHttpStatus: lastPushLog?.http_status ?? null,
      error: vapid.error,
    },
    textbeltStatus: {
      configured: textbeltCfg.configured,
      providerLabel: "Textbelt",
      endpoint: textbeltCfg.endpoint,
      usingFreeTestKey: textbeltCfg.usingFreeTestKey,
      quotaRemaining: textbeltQuota.quotaRemaining,
      state: textbeltState,
      testRecipientConfigured: textbeltCfg.testRecipientConfigured,
      testRecipientMasked: textbeltCfg.testRecipientMasked,
      lastDeliveryStatus: lastSmsLog?.delivery_status ?? null,
      error: textbeltError,
    },
    twilioStatus: {
      configured: twilioCfg.configured,
      state: twilioState,
      senderMasked: twilioCfg.senderMasked,
      testRecipientConfigured: twilioCfg.testRecipientConfigured,
      testRecipientMasked: twilioCfg.testRecipientMasked,
      lastErrorCode: lastSmsErrorCode ?? (proactiveTrialRestricted ? 572006 : null),
      trialRestricted: smsTrialRestricted || proactiveTrialRestricted,
      upgradeRequired: (lastSmsErrorCode === 572006 || lastSmsErrorCode === 572002 || lastSmsErrorCode === 21608) || proactiveTrialRestricted,
      verificationRequired: (lastSmsErrorCode === 572002 || lastSmsErrorCode === 21608) || proactiveTrialRestricted,
      error: twilioCfg.error,
    },
    emailStatus: {
      configured: emailCfg.configured,
      state: emailState,
      providerLabel: emailCfg.providerLabel,
      fromEmailMasked: emailCfg.fromEmailMasked,
      error: emailCfg.error,
    },
    channelsAvailable: {
      push: pushValid,
      sms: smsProvider === "textbelt" ? textbeltCfg.configured : twilioCfg.configured,
      email: emailCfg.configured,
    },
  });
}

export async function PUT(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const farmRecordId = Number(body.farmRecordId);
    if (!Number.isFinite(farmRecordId) || farmRecordId <= 0) {
      return NextResponse.json({ ok: false, error: "farmRecordId is required." }, { status: 400 });
    }

    const owned = await queryOne<{ id: number }>(
      `SELECT id FROM crop_history WHERE id = $1 AND farm_id = $2`,
      [farmRecordId, farmer.farmerId]
    );
    if (!owned) return NextResponse.json({ ok: false, error: "Farm record not found." }, { status: 404 });

    const farmerRow = await queryOne<{ mobile: string | null }>(
      `SELECT mobile FROM farms WHERE id = $1 LIMIT 1`,
      [farmer.farmerId]
    );

    const moistureLow = clampNum(body.moisture_low_threshold, 5, 75, 25);
    const moistureHigh = clampNum(body.moisture_high_threshold, moistureLow + 5, 99, 80);
    const heatTemp = clampNum(body.heat_stress_temp_c, 25, 55, 38);
    const rainSkip = clampNum(body.rain_skip_mm, 0.5, 100, 5);
    const mlConfMin = clampNum(body.ml_confidence_min, 0.1, 0.99, 0.6);
    const sensorStaleHours = clampNum(body.sensor_stale_hours, 1, 168, 6);
    const pushEnabled = body.push_enabled !== false;
    const smsEnabled = Boolean(body.sms_enabled);
    const emailEnabled = Boolean(body.email_enabled);
    const rawSmsPhone = typeof body.sms_phone === "string" ? body.sms_phone.trim() : "";
    let resolvedSmsPhone: string | null = null;
    if (rawSmsPhone) {
      // If UI sends back the already-masked display string ("+91******2650"), preserve existing owner mobile / saved number
      if (/^\+?[\d]{2,3}\*+[\d]{2,4}$/.test(rawSmsPhone)) {
        const existingSetting = await queryOne<{ sms_phone: string | null }>(
          `SELECT sms_phone FROM alert_notification_settings WHERE farmer_id = $1 AND farm_record_id = $2`,
          [farmer.farmerId, farmRecordId]
        ).catch(() => null);
        resolvedSmsPhone = existingSetting?.sms_phone ?? normalizeMobileE164(farmerRow?.mobile) ?? farmerRow?.mobile ?? null;
      } else {
        const normalizedSms = normalizeMobileE164(rawSmsPhone);
        if (!normalizedSms) {
          return NextResponse.json(
            {
              ok: false,
              error: "Invalid SMS mobile number. Enter a 10-digit number (e.g. 8921068576) or E.164 format (+91XXXXXXXXXX).",
            },
            { status: 400 }
          );
        }
        resolvedSmsPhone = normalizedSms;
      }
    } else {
      resolvedSmsPhone = normalizeMobileE164(farmerRow?.mobile) ?? farmerRow?.mobile ?? null;
    }
    const supervisorEmail =
      typeof body.supervisor_email === "string" && body.supervisor_email.trim()
        ? body.supervisor_email.trim().slice(0, 160)
        : null;
    if (supervisorEmail && !isValidEmail(supervisorEmail)) {
      return NextResponse.json(
        { ok: false, error: "Invalid supervisor email address." },
        { status: 400 }
      );
    }

    // Sync SMS consent when toggled explicitly or when farmer enables SMS alerts
    const effectiveOptIn = typeof body.sms_opt_in === "boolean" ? body.sms_opt_in : (smsEnabled ? true : undefined);
    if (typeof effectiveOptIn === "boolean") {
      await execute(
        `UPDATE farms
            SET sms_opt_in = $1,
                sms_opt_in_at = CASE WHEN $1 AND NOT COALESCE(sms_opt_in, FALSE) THEN NOW() ELSE sms_opt_in_at END
          WHERE id = $2`,
        [effectiveOptIn, farmer.farmerId]
      );
    }

    await execute(
      `INSERT INTO alert_notification_settings (
         farmer_id, farm_record_id, moisture_low_threshold, moisture_high_threshold,
         heat_stress_temp_c, rain_skip_mm, ml_confidence_min, sensor_stale_hours,
         push_enabled, sms_enabled, sms_phone, email_enabled, supervisor_email, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NOW())
       ON CONFLICT (farmer_id, farm_record_id)
       DO UPDATE SET
         moisture_low_threshold = EXCLUDED.moisture_low_threshold,
         moisture_high_threshold = EXCLUDED.moisture_high_threshold,
         heat_stress_temp_c = EXCLUDED.heat_stress_temp_c,
         rain_skip_mm = EXCLUDED.rain_skip_mm,
         ml_confidence_min = EXCLUDED.ml_confidence_min,
         sensor_stale_hours = EXCLUDED.sensor_stale_hours,
         push_enabled = EXCLUDED.push_enabled,
         sms_enabled = EXCLUDED.sms_enabled,
         sms_phone = EXCLUDED.sms_phone,
         email_enabled = EXCLUDED.email_enabled,
         supervisor_email = EXCLUDED.supervisor_email,
         updated_at = NOW()`,
      [
        farmer.farmerId,
        farmRecordId,
        moistureLow,
        moistureHigh,
        heatTemp,
        rainSkip,
        mlConfMin,
        sensorStaleHours,
        pushEnabled,
        smsEnabled,
        resolvedSmsPhone,
        emailEnabled,
        supervisorEmail,
      ]
    );

    const settings = await loadFieldAlertSettings(farmer.farmerId, farmRecordId);
    const customOverride =
      settings.sms_phone && farmerRow?.mobile && settings.sms_phone !== farmerRow.mobile
        ? maskPhoneNumber(settings.sms_phone)
        : null;
    return NextResponse.json({
      ok: true,
      farmRecordId,
      smsProvider: getSmsProviderName(),
      settings: {
        ...settings,
        sms_phone: customOverride ?? "",
        sms_phone_masked: maskPhoneNumber(settings.sms_phone),
      },
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01") {
      return NextResponse.json({ ok: false, error: "Run: npm run migrate" }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "Failed to save alert settings." }, { status: 500 });
  }
}
