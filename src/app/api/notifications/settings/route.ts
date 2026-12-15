export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import {
  clearFarmerGmailWebhook,
  getEffectiveEmailEnvForFarmer,
  getEmailProviderConfig,
  getEmailWebhookConfig,
  getOrCreateVapidConfig,
  getRuntimeNotificationEnv,
  isValidEmail,
  loadFieldAlertSettings,
  saveFarmerGmailWebhook,
} from "@/lib/notifications";
import { explainTelegramErrorReason, sanitizeErrorText } from "@/lib/smsUi";
import {
  getTelegramConfig,
  getTelegramDeepLink,
  maskTelegramChatId,
  syncTelegramUpdatesFromPolling,
} from "@/lib/telegram";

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

  const tgCfg = getTelegramConfig();
  let farmerTgRow = await queryOne<{
    telegram_chat_id: string | null;
    telegram_username: string | null;
    telegram_first_name: string | null;
    telegram_connected_at: string | null;
    telegram_notifications_enabled: boolean | null;
  }>(
    `SELECT telegram_chat_id, telegram_username, telegram_first_name,
            telegram_connected_at::text, COALESCE(telegram_notifications_enabled, TRUE) AS telegram_notifications_enabled
       FROM farms WHERE id = $1 LIMIT 1`,
    [farmer.farmerId]
  ).catch(() => null);

  // When running locally without a webhook, pick up pending /start links automatically
  if (tgCfg.configured && !farmerTgRow?.telegram_chat_id) {
    const syncRes = await syncTelegramUpdatesFromPolling().catch(() => ({ synced: 0, linkedAny: false }));
    if (syncRes.linkedAny) {
      farmerTgRow = await queryOne<{
        telegram_chat_id: string | null;
        telegram_username: string | null;
        telegram_first_name: string | null;
        telegram_connected_at: string | null;
        telegram_notifications_enabled: boolean | null;
      }>(
        `SELECT telegram_chat_id, telegram_username, telegram_first_name,
                telegram_connected_at::text, COALESCE(telegram_notifications_enabled, TRUE) AS telegram_notifications_enabled
           FROM farms WHERE id = $1 LIMIT 1`,
        [farmer.farmerId]
      ).catch(() => null);
    }
  }

  const settings = await loadFieldAlertSettings(farmer.farmerId, farmRecordId);
  const env = getRuntimeNotificationEnv();
  const vapid = await getOrCreateVapidConfig(env);
  const { env: effectiveEmailEnv, webhookSource } = await getEffectiveEmailEnvForFarmer(farmer.farmerId, env);
  const emailCfg = getEmailProviderConfig(effectiveEmailEnv);
  const webhookCfg = getEmailWebhookConfig(effectiveEmailEnv);

  const [subCountRow, lastTelegramLog, lastPushLog, lastEmailLog] = await Promise.all([
    queryOne<{ c: string }>(
      `SELECT COUNT(*)::text AS c FROM push_subscriptions WHERE farmer_id = $1`,
      [farmer.farmerId]
    ).catch(() => null),
    queryOne<{ status: string; delivery_status: string | null; http_status: number | null; provider_response: string | null }>(
      `SELECT status, delivery_status, http_status, provider_response
         FROM notification_delivery_logs
        WHERE farmer_id = $1 AND farm_record_id = $2 AND channel = 'telegram'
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
  ]);

  const subscriptionCount = Number(subCountRow?.c ?? 0);
  const pushValid = vapid.configured && vapid.keyPairValid && vapid.subjectValid;
  const pushState: "working" | "not_configured" | "failed" = !pushValid
    ? "not_configured"
    : lastPushLog?.status === "failed"
      ? "failed"
      : "working";

  const telegramLinked = Boolean(farmerTgRow?.telegram_chat_id);
  const telegramNotifEnabled = farmerTgRow?.telegram_notifications_enabled !== false;
  const tgLastFailed = lastTelegramLog?.status === "failed";
  const telegramState: "connected" | "not_linked" | "paused" | "failed" | "not_configured" = !tgCfg.configured
    ? "not_configured"
    : !telegramLinked
      ? "not_linked"
      : !telegramNotifEnabled
        ? "paused"
        : tgLastFailed
          ? "failed"
          : "connected";

  const telegramError = !tgCfg.configured
    ? tgCfg.error
    : tgLastFailed && lastTelegramLog?.provider_response
      ? explainTelegramErrorReason(lastTelegramLog.provider_response) || sanitizeErrorText(lastTelegramLog.provider_response)
      : null;

  const emailLastFailed = lastEmailLog?.status === "failed";
  const lastEmailWasSmtpTimeout = /SMTP.*(timed out|timeout|blocks outbound SMTP)/i.test(
    lastEmailLog?.provider_response || ""
  );
  const emailState: "connected" | "not_configured" | "failed" = !emailCfg.configured
    ? "not_configured"
    : emailCfg.provider === "webhook" && lastEmailWasSmtpTimeout
      ? "connected"
      : emailLastFailed
        ? "failed"
        : "connected";

  return NextResponse.json({
    ok: true,
    farmRecordId,
    settings: {
      ...settings,
      telegram_enabled: Boolean(settings.telegram_enabled),
      telegram_chat_id_masked: maskTelegramChatId(farmerTgRow?.telegram_chat_id || settings.telegram_chat_id),
    },
    pushStatus: {
      configured: pushValid,
      state: pushState,
      subscriptionCount,
      lastHttpStatus: lastPushLog?.http_status ?? null,
      error: vapid.error,
    },
    telegramStatus: {
      configured: tgCfg.configured,
      botUsername: tgCfg.botUsername,
      botDeepLink: getTelegramDeepLink(tgCfg.botUsername),
      linked: telegramLinked,
      chatIdMasked: maskTelegramChatId(farmerTgRow?.telegram_chat_id),
      telegramUsername: farmerTgRow?.telegram_username
        ? `@${farmerTgRow.telegram_username.replace(/^@/, "")}`
        : null,
      telegramFirstName: farmerTgRow?.telegram_first_name ?? null,
      connectedAt: farmerTgRow?.telegram_connected_at ?? null,
      notificationsEnabled: telegramNotifEnabled,
      state: telegramState,
      lastDeliveryStatus: lastTelegramLog?.delivery_status ?? null,
      error: telegramError,
    },
    emailStatus: {
      configured: emailCfg.configured,
      state: emailState,
      provider: emailCfg.provider,
      providerLabel: emailCfg.providerLabel,
      fromEmailMasked: emailCfg.fromEmailMasked,
      webhookConfigured: webhookCfg.configured,
      webhookSource,
      webhookMaskedUrl: webhookCfg.maskedUrl,
      smtpTimedOut: lastEmailWasSmtpTimeout,
      error: emailCfg.error,
    },
    channelsAvailable: {
      push: pushValid,
      telegram: tgCfg.configured,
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

    const farmerRow = await queryOne<{ telegram_chat_id: string | null }>(
      `SELECT telegram_chat_id FROM farms WHERE id = $1 LIMIT 1`,
      [farmer.farmerId]
    );

    const moistureLow = clampNum(body.moisture_low_threshold, 5, 75, 25);
    const moistureHigh = clampNum(body.moisture_high_threshold, moistureLow + 5, 99, 80);
    const heatTemp = clampNum(body.heat_stress_temp_c, 25, 55, 38);
    const rainSkip = clampNum(body.rain_skip_mm, 0.5, 100, 5);
    const mlConfMin = clampNum(body.ml_confidence_min, 0.1, 0.99, 0.6);
    const sensorStaleHours = clampNum(body.sensor_stale_hours, 1, 168, 6);
    const pushEnabled = body.push_enabled !== false;
    const telegramEnabled = Boolean(body.telegram_enabled);
    const emailEnabled = Boolean(body.email_enabled);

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

    if (typeof body.telegram_notifications_enabled === "boolean") {
      await execute(
        `UPDATE farms
            SET telegram_notifications_enabled = $1
          WHERE id = $2`,
        [body.telegram_notifications_enabled, farmer.farmerId]
      );
    }

    if (body.clear_gmail_webhook === true) {
      await clearFarmerGmailWebhook(farmer.farmerId);
    } else if (typeof body.gmail_webhook_url === "string" && body.gmail_webhook_url.trim()) {
      const savedWebhook = await saveFarmerGmailWebhook(
        farmer.farmerId,
        body.gmail_webhook_url.trim(),
        typeof body.gmail_webhook_secret === "string" ? body.gmail_webhook_secret.trim() : null
      );
      if (!savedWebhook.configured) {
        return NextResponse.json(
          { ok: false, error: savedWebhook.error || "Invalid GMAIL_WEBHOOK_URL." },
          { status: 400 }
        );
      }
    }

    await execute(
      `INSERT INTO alert_notification_settings (
         farmer_id, farm_record_id, moisture_low_threshold, moisture_high_threshold,
         heat_stress_temp_c, rain_skip_mm, ml_confidence_min, sensor_stale_hours,
         push_enabled, telegram_enabled, telegram_chat_id, email_enabled, supervisor_email, updated_at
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
         telegram_enabled = EXCLUDED.telegram_enabled,
         telegram_chat_id = COALESCE(EXCLUDED.telegram_chat_id, alert_notification_settings.telegram_chat_id),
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
        telegramEnabled,
        farmerRow?.telegram_chat_id ?? null,
        emailEnabled,
        supervisorEmail,
      ]
    );

    const settings = await loadFieldAlertSettings(farmer.farmerId, farmRecordId);
    return NextResponse.json({
      ok: true,
      farmRecordId,
      settings: {
        ...settings,
        telegram_enabled: Boolean(settings.telegram_enabled),
        telegram_chat_id_masked: maskTelegramChatId(farmerRow?.telegram_chat_id || settings.telegram_chat_id),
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
