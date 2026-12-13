export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { execute, query, queryOne } from "@/lib/db";
import { sanitizeErrorText } from "@/lib/smsUi";
import { escapeTelegramHtml, maskTelegramChatId } from "@/lib/telegram";
import {
  type ChannelDispatchOutcome,
  type DeliveryStatus,
  evaluateAndDispatchAlertsForField,
  formatTestTelegramNotification,
  getEffectiveEmailEnvForFarmer,
  getEmailWebhookConfig,
  getOrCreateVapidConfig,
  isValidEmail,
  loadFarmOwnerTelegramProfile,
  loadFieldAlertSettings,
  logDelivery,
  sendAlertTelegram,
  sendTransactionalEmail,
  sendWebPushToSubscriptions,
} from "@/lib/notifications";

export async function GET(req: Request) {
  const farmer = await getSessionFarmer();
  if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

  const url = new URL(req.url);
  const farmRecordId = Number(url.searchParams.get("farmRecordId"));
  const hasFarm = Number.isFinite(farmRecordId) && farmRecordId > 0;
  const rawLimit = Number(url.searchParams.get("limit"));
  const logLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(100, Math.round(rawLimit)) : 50;

  if (hasFarm) {
    const owned = await queryOne<{ id: number }>(
      `SELECT id FROM crop_history WHERE id = $1 AND farm_id = $2`,
      [farmRecordId, farmer.farmerId]
    );
    if (!owned) return NextResponse.json({ ok: false, error: "Farm record not found." }, { status: 404 });
  }

  const logs = await query<Record<string, unknown>>(
    hasFarm
      ? `SELECT id, farm_record_id, channel, alert_code, severity, recipient, message, status,
                delivery_status, telegram_message_id, http_status, provider_response, created_at::text
           FROM notification_delivery_logs
          WHERE farmer_id = $1 AND farm_record_id = $2
          ORDER BY created_at DESC LIMIT $3`
      : `SELECT id, farm_record_id, channel, alert_code, severity, recipient, message, status,
                delivery_status, telegram_message_id, http_status, provider_response, created_at::text
           FROM notification_delivery_logs
          WHERE farmer_id = $1
          ORDER BY created_at DESC LIMIT $2`,
    hasFarm ? [farmer.farmerId, farmRecordId, logLimit] : [farmer.farmerId, logLimit]
  ).catch(() => []);

  const [activeAlerts, resolvedAlerts, latestSensor, latestPred, latestForecast, latestWeather] = hasFarm
    ? await Promise.all([
        query<Record<string, unknown>>(
          `SELECT alert_code, severity, first_triggered_at::text, last_sent_at::text, last_message
             FROM active_field_alerts
            WHERE farmer_id = $1 AND farm_record_id = $2 AND resolved_at IS NULL
            ORDER BY last_sent_at DESC NULLS LAST`,
          [farmer.farmerId, farmRecordId]
        ).catch(() => []),
        query<Record<string, unknown>>(
          `SELECT alert_code, severity, first_triggered_at::text, last_sent_at::text, resolved_at::text, last_message
             FROM active_field_alerts
            WHERE farmer_id = $1 AND farm_record_id = $2 AND resolved_at IS NOT NULL
            ORDER BY resolved_at DESC LIMIT 15`,
          [farmer.farmerId, farmRecordId]
        ).catch(() => []),
        queryOne<{ moisture: number | null; air_temperature: number | null; temperature: number | null; recorded_at: string | null }>(
          `SELECT moisture, air_temperature, temperature, recorded_at::text
             FROM sensor_readings
            WHERE farm_id = $1 AND farm_record_id = $2 AND status = 'valid'
            ORDER BY recorded_at DESC LIMIT 1`,
          [farmer.farmerId, farmRecordId]
        ).catch(() => null),
        queryOne<{ irrigation_needed: boolean | null; irrigation_probability: number | null; irrigation_amount_mm: number | null; water_litres: number | null; created_at: string | null }>(
          `SELECT irrigation_needed, irrigation_probability, irrigation_amount_mm, water_litres, created_at::text
             FROM ml_prediction_history
            WHERE farm_id = $1 AND farm_record_id = $2
            ORDER BY created_at DESC LIMIT 1`,
          [farmer.farmerId, farmRecordId]
        ).catch(() => null),
        queryOne<{ payload: Record<string, unknown> }>(
          `SELECT payload
             FROM weather_forecast_cache
            WHERE farm_id = $1 AND farm_record_id = $2
            ORDER BY fetched_at DESC LIMIT 1`,
          [farmer.farmerId, farmRecordId]
        ).catch(() => null),
        queryOne<{ temperature: number | null; rainfall_mm: number | null }>(
          `SELECT temperature, rainfall_mm
             FROM weather_records
            WHERE farm_id = $1 AND farm_record_id = $2
            ORDER BY recorded_at DESC LIMIT 1`,
          [farmer.farmerId, farmRecordId]
        ).catch(() => null),
      ])
    : [[], [], null, null, null, null];

  const fcPayload = latestForecast?.payload ?? {};
  const fieldSnapshot = hasFarm
    ? {
        soilMoisture: latestSensor?.moisture ?? null,
        airTemperature:
          latestSensor?.air_temperature ??
          latestSensor?.temperature ??
          (typeof fcPayload.air_temperature === "number" ? fcPayload.air_temperature : null) ??
          latestWeather?.temperature ??
          null,
        forecastRainMm:
          typeof fcPayload.forecast_rainfall_24h === "number"
            ? fcPayload.forecast_rainfall_24h
            : latestWeather?.rainfall_mm ?? null,
        sensorRecordedAt: latestSensor?.recorded_at ?? null,
        mlIrrigationRequired: latestPred?.irrigation_needed ?? null,
        mlConfidence: latestPred?.irrigation_probability ?? null,
        recommendedLitres:
          latestPred?.water_litres != null && Number.isFinite(latestPred.water_litres) && latestPred.water_litres > 0
            ? latestPred.water_litres
            : null,
        recommendedMm:
          latestPred?.irrigation_amount_mm != null && Number.isFinite(latestPred.irrigation_amount_mm) && latestPred.irrigation_amount_mm > 0
            ? latestPred.irrigation_amount_mm
            : null,
        mlPredictedAt: latestPred?.created_at ?? null,
      }
    : null;

  const safeLogs = logs.map((row) => ({
    ...row,
    provider_response:
      typeof row.provider_response === "string"
        ? sanitizeErrorText(row.provider_response)
        : row.provider_response,
  }));

  return NextResponse.json({
    ok: true,
    logs: safeLogs,
    activeAlerts,
    resolvedAlerts,
    fieldSnapshot,
  });
}

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const body = (await req.json().catch(() => ({}))) as {
      farmRecordId?: number;
      mode?: "evaluate" | "test" | "test_push" | "test_telegram" | "test_email";
      telegramEnabled?: boolean;
      supervisorEmail?: string | null;
      emailEnabled?: boolean;
      gmailWebhookUrl?: string | null;
      gmailWebhookSecret?: string | null;
      clientPushError?: string | null;
      inAppFallback?: boolean;
    };
    const farmRecordId = Number(body.farmRecordId);
    if (!Number.isFinite(farmRecordId) || farmRecordId <= 0) {
      return NextResponse.json({ ok: false, error: "farmRecordId is required." }, { status: 400 });
    }

    const rec = await queryOne<{ id: number; farm_name: string | null; crop_name: string | null }>(
      `SELECT id, farm_name, crop_name FROM crop_history WHERE id = $1 AND farm_id = $2`,
      [farmRecordId, farmer.farmerId]
    );
    if (!rec) return NextResponse.json({ ok: false, error: "Farm record not found." }, { status: 404 });

    const owner = await loadFarmOwnerTelegramProfile(farmer.farmerId, farmRecordId);
    if (!owner) return NextResponse.json({ ok: false, error: "Farm ownership check failed." }, { status: 403 });

    const rawEnteredEmail = typeof body.supervisorEmail === "string" ? body.supervisorEmail.trim() : "";
    if (rawEnteredEmail && !isValidEmail(rawEnteredEmail)) {
      return NextResponse.json(
        { ok: false, error: "Invalid supervisor email address." },
        { status: 400 }
      );
    }

    if (
      body.mode === "test" ||
      body.mode === "test_push" ||
      body.mode === "test_telegram" ||
      body.mode === "test_email"
    ) {
      const settings = await loadFieldAlertSettings(farmer.farmerId, farmRecordId);
      const subs = await query<{ endpoint: string; p256dh: string; auth: string }>(
        `SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE farmer_id = $1`,
        [farmer.farmerId]
      ).catch(() => []);

      const farmTitle = rec.farm_name || "Field";
      const cropTitle = rec.crop_name || "crop";
      const nowLabel = new Date().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
      const title = `BHOOMI Test Alert — ${farmTitle}`;
      const plainMsg = [
        "BHOOMI FARM ALERT (TEST)",
        "",
        `Hello ${owner.farmerName},`,
        `Test irrigation alert for your ${cropTitle} field (${farmTitle}).`,
        `Time: ${nowLabel}`,
        "Please check your irrigation schedule in BHOOMI.",
      ].join("\n");

      const telegramHtmlMsg = formatTestTelegramNotification({
        farmerName: owner.farmerName,
        farmName: rec.farm_name,
        cropName: rec.crop_name,
      });

      const outcomes: ChannelDispatchOutcome[] = [];

      const shouldRunPush =
        body.mode === "test_push" ||
        (body.mode === "test" && (settings.push_enabled || subs.length > 0));
      if (shouldRunPush) {
        const pushAlertCode = body.mode === "test_push" ? "test_push" : "test_alert";
        const rawClientPushErr =
          body.mode === "test_push" && typeof body.clientPushError === "string"
            ? sanitizeErrorText(body.clientPushError.trim()).slice(0, 300)
            : "";

        if (rawClientPushErr) {
          const pushOutcome: ChannelDispatchOutcome = {
            channel: "push",
            alertCode: pushAlertCode,
            status: "failed",
            deliveryStatus: "failed",
            httpStatus: null,
            recipient: "This browser (not subscribed)",
            detail: rawClientPushErr,
            requiresResubscribe: true,
          };
          outcomes.push(pushOutcome);
          await logDelivery(
            farmer.farmerId,
            farmRecordId,
            "push",
            pushAlertCode,
            "info",
            pushOutcome.recipient,
            plainMsg,
            "failed",
            null,
            rawClientPushErr
          );
        } else if (body.mode === "test_push" && body.inAppFallback && subs.length === 0) {
          const inAppDetail =
            "Delivered as In-App Web Alert (browser tab lacks PushManager — on iOS, use Safari Share → Add to Home Screen for lock-screen Web Push).";
          const inAppOutcome: ChannelDispatchOutcome = {
            channel: "in_app",
            alertCode: pushAlertCode,
            status: "sent",
            deliveryStatus: "delivered",
            httpStatus: 200,
            recipient: "This browser tab (In-App)",
            detail: inAppDetail,
          };
          outcomes.push(inAppOutcome);
          await logDelivery(
            farmer.farmerId,
            farmRecordId,
            "in_app",
            pushAlertCode,
            "info",
            inAppOutcome.recipient,
            plainMsg,
            "sent",
            200,
            inAppDetail,
            { deliveryStatus: "delivered" }
          );
        } else {
          const vapid = await getOrCreateVapidConfig();
          const pushRes = await sendWebPushToSubscriptions(
            subs,
            {
              title,
              body: `Test alert for ${farmTitle} (${cropTitle}) at ${nowLabel}.`,
              url: "/alerts",
              tag: `bhoomi-test-${farmRecordId}`,
              severity: "info",
            },
            vapid
          );
          for (const ep of pushRes.expiredEndpoints) {
            await execute(`DELETE FROM push_subscriptions WHERE endpoint = $1`, [ep]).catch(() => undefined);
          }
          const pushStatus: DeliveryStatus =
            pushRes.sent > 0
              ? "sent"
              : !vapid.configured
                ? "not_configured"
                : subs.length === 0
                  ? "skipped"
                  : "failed";

          const pushOutcome: ChannelDispatchOutcome = {
            channel: "push",
            alertCode: pushAlertCode,
            status: pushStatus,
            deliveryStatus: pushStatus,
            httpStatus: pushRes.httpStatus,
            recipient: pushRes.recipientSummary,
            detail: pushRes.detail,
            requiresResubscribe: pushRes.requiresResubscribe,
          };
          outcomes.push(pushOutcome);
          await logDelivery(
            farmer.farmerId,
            farmRecordId,
            "push",
            pushAlertCode,
            "info",
            pushOutcome.recipient,
            plainMsg,
            pushStatus,
            pushRes.httpStatus,
            pushRes.detail
          );
        }
      }

      const shouldRunTelegram =
        body.mode === "test_telegram" ||
        (body.mode === "test" && (body.telegramEnabled !== undefined ? Boolean(body.telegramEnabled) : Boolean(settings.telegram_enabled)));
      if (shouldRunTelegram) {
        const tgAlertCode = body.mode === "test_telegram" ? "test_telegram" : "test_alert";
        const targetChatId = owner.telegramChatId || settings.telegram_chat_id;

        let tgRes: ChannelDispatchOutcome;
        if (!targetChatId) {
          tgRes = {
            channel: "telegram",
            alertCode: tgAlertCode,
            status: "skipped",
            deliveryStatus: "skipped",
            telegramMessageId: null,
            httpStatus: null,
            recipient: null,
            detail: "Telegram account is not connected yet. Click Connect Telegram to link your chat.",
            provider: "telegram",
          };
        } else if (!owner.telegramNotificationsEnabled) {
          tgRes = {
            channel: "telegram",
            alertCode: tgAlertCode,
            status: "skipped",
            deliveryStatus: "skipped",
            telegramMessageId: null,
            httpStatus: null,
            recipient: maskTelegramChatId(targetChatId),
            detail: "Telegram notifications are paused for this farmer account. Enable them first.",
            provider: "telegram",
          };
        } else {
          tgRes = await sendAlertTelegram(targetChatId, telegramHtmlMsg, tgAlertCode);
        }

        outcomes.push(tgRes);
        await logDelivery(
          farmer.farmerId,
          farmRecordId,
          "telegram",
          tgAlertCode,
          "info",
          tgRes.recipient,
          plainMsg,
          tgRes.status,
          tgRes.httpStatus,
          tgRes.detail,
          { telegramMessageId: tgRes.telegramMessageId, deliveryStatus: tgRes.deliveryStatus }
        );
      }

      const shouldRunEmail =
        body.mode === "test_email" ||
        (body.mode === "test" && (body.emailEnabled !== undefined ? Boolean(body.emailEnabled) : settings.email_enabled));
      if (shouldRunEmail) {
        const targetEmail = rawEnteredEmail || settings.supervisor_email;
        const emailAlertCode = body.mode === "test_email" ? "test_email" : "test_alert";
        const testEmailHtml = `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:20px;background:#f7faf7;border:1px solid #d1fae5;border-radius:10px">
          <h2 style="margin:0 0 10px;color:#166534">BHOOMI Farm Alert (TEST)</h2>
          <p style="margin:0 0 8px">Hello <strong>${escapeTelegramHtml(owner.farmerName)}</strong>,</p>
          <p style="margin:0 0 8px">Test irrigation alert for your <strong>${escapeTelegramHtml(cropTitle)}</strong> field (<strong>${escapeTelegramHtml(farmTitle)}</strong>).</p>
          <p style="margin:0 0 12px;color:#475569;font-size:13px">Time: ${escapeTelegramHtml(nowLabel)}</p>
          <p style="margin:0;font-size:13px;color:#166534">Please check your irrigation schedule in BHOOMI.</p>
        </div>`;
        const rawInlineWebhook = typeof body.gmailWebhookUrl === "string" ? body.gmailWebhookUrl.trim() : "";
        let { env: effectiveEmailEnv } = await getEffectiveEmailEnvForFarmer(farmer.farmerId);
        if (rawInlineWebhook) {
          const inlineCandidate: NodeJS.ProcessEnv = {
            ...effectiveEmailEnv,
            GMAIL_WEBHOOK_URL: rawInlineWebhook,
            ...(typeof body.gmailWebhookSecret === "string" && body.gmailWebhookSecret.trim()
              ? { GMAIL_WEBHOOK_SECRET: body.gmailWebhookSecret.trim() }
              : {}),
          };
          const check = getEmailWebhookConfig(inlineCandidate);
          if (!check.configured) {
            return NextResponse.json(
              { ok: false, error: check.error || "Invalid GMAIL_WEBHOOK_URL." },
              { status: 400 }
            );
          }
          effectiveEmailEnv = inlineCandidate;
        }
        const emailRes = await sendTransactionalEmail(
          targetEmail,
          `[BHOOMI] ${title}`,
          plainMsg,
          testEmailHtml,
          effectiveEmailEnv
        );
        emailRes.alertCode = emailAlertCode;
        outcomes.push(emailRes);
        if (rawEnteredEmail) {
          await execute(
            `INSERT INTO alert_notification_settings (farmer_id, farm_record_id, supervisor_email, updated_at)
             VALUES ($1, $2, $3, NOW())
             ON CONFLICT (farmer_id, farm_record_id)
             DO UPDATE SET supervisor_email = EXCLUDED.supervisor_email, updated_at = NOW()`,
            [farmer.farmerId, farmRecordId, rawEnteredEmail]
          ).catch(() => undefined);
        }
        await logDelivery(
          farmer.farmerId,
          farmRecordId,
          "email",
          emailAlertCode,
          "info",
          emailRes.recipient,
          plainMsg,
          emailRes.status,
          emailRes.httpStatus,
          emailRes.detail,
          { deliveryStatus: emailRes.deliveryStatus }
        );
      }

      return NextResponse.json({ ok: true, mode: body.mode, outcomes });
    }

    // Strictly evaluate latest data belonging ONLY to this selected farm_record_id
    const latestSensor = await queryOne<{
      moisture: number | null;
      air_temperature: number | null;
      temperature: number | null;
      recorded_at: string | null;
    }>(
      `SELECT moisture, air_temperature, temperature, recorded_at::text
         FROM sensor_readings
        WHERE farm_id = $1 AND farm_record_id = $2 AND status = 'valid'
        ORDER BY recorded_at DESC LIMIT 1`,
      [farmer.farmerId, farmRecordId]
    ).catch(() => null);

    const latestPred = await queryOne<{
      irrigation_needed: boolean | null;
      irrigation_probability: number | null;
      irrigation_amount_mm: number | null;
      water_litres: number | null;
      created_at: string | null;
    }>(
      `SELECT irrigation_needed, irrigation_probability, irrigation_amount_mm, water_litres, created_at::text
         FROM ml_prediction_history
        WHERE farm_id = $1 AND farm_record_id = $2
        ORDER BY created_at DESC LIMIT 1`,
      [farmer.farmerId, farmRecordId]
    ).catch(() => null);

    const latestForecast = await queryOne<{ payload: Record<string, unknown>; fetched_at: string | null }>(
      `SELECT payload, fetched_at::text
         FROM weather_forecast_cache
        WHERE farm_id = $1 AND farm_record_id = $2
        ORDER BY fetched_at DESC LIMIT 1`,
      [farmer.farmerId, farmRecordId]
    ).catch(() => null);

    const latestWeather = await queryOne<{
      temperature: number | null;
      rainfall_mm: number | null;
      recorded_at: string | null;
    }>(
      `SELECT temperature, rainfall_mm, recorded_at::text
         FROM weather_records
        WHERE farm_id = $1 AND farm_record_id = $2
        ORDER BY recorded_at DESC LIMIT 1`,
      [farmer.farmerId, farmRecordId]
    ).catch(() => null);

    const waterAvailability = await queryOne<{ available_water_qty: number | null }>(
      `SELECT ii.available_water_qty
         FROM irrigation_infrastructure ii
         JOIN crop_history ch ON ch.farm_id = ii.farm_id
        WHERE ii.farmer_id = $1 AND ch.id = $2
        ORDER BY ii.updated_at DESC LIMIT 1`,
      [farmer.farmerId, farmRecordId]
    ).catch(() => null);

    const [registeredSensors, readingHealthStats] = await Promise.all([
      query<{ sensor_id: string; sensor_name: string | null; status: string | null }>(
        `SELECT sensor_id, sensor_name, status
           FROM sensors
          WHERE farm_id = $1 AND farm_record_id = $2`,
        [farmer.farmerId, farmRecordId]
      ).catch(() => []),
      queryOne<{
        last_valid_at: string | null;
        total_24h: string;
        invalid_24h: string;
      }>(
        `SELECT
            MAX(recorded_at) FILTER (WHERE status = 'valid' AND COALESCE(quality_flag, 'valid') <> 'invalid')::text AS last_valid_at,
            COUNT(*) FILTER (WHERE recorded_at >= NOW() - INTERVAL '24 hours')::text AS total_24h,
            COUNT(*) FILTER (
              WHERE recorded_at >= NOW() - INTERVAL '24 hours'
                AND (status <> 'valid' OR quality_flag = 'invalid')
            )::text AS invalid_24h
           FROM sensor_readings
          WHERE farm_id = $1 AND farm_record_id = $2`,
        [farmer.farmerId, farmRecordId]
      ).catch(() => null),
    ]);

    const registeredSensorCount = registeredSensors.length;
    const offlineSensors = registeredSensors
      .filter((s) => ["offline", "faulty", "inactive", "error"].includes((s.status || "").trim().toLowerCase()))
      .map((s) => (s.sensor_name ? `${s.sensor_name} (${s.sensor_id})` : s.sensor_id));
    const recentReadingsTotal24h = Number(readingHealthStats?.total_24h ?? 0);
    const recentInvalidReadings24h = Number(readingHealthStats?.invalid_24h ?? 0);
    const lastValidReadingAt = readingHealthStats?.last_valid_at ?? latestSensor?.recorded_at ?? null;

    if (
      !latestSensor &&
      !latestPred &&
      !latestForecast &&
      !latestWeather &&
      !waterAvailability &&
      registeredSensorCount === 0 &&
      recentReadingsTotal24h === 0
    ) {
      return NextResponse.json({
        ok: true,
        mode: "evaluate",
        noFieldData: true,
        alerts: [],
        suppressedAlerts: [],
        outcomes: [],
        message: "No sensors, sensor readings, weather records, or ML predictions found for this selected farm yet.",
      });
    }

    const fc = latestForecast?.payload ?? {};
    const airTemp =
      latestSensor?.air_temperature ??
      latestSensor?.temperature ??
      (typeof fc.air_temperature === "number" ? fc.air_temperature : null) ??
      latestWeather?.temperature ??
      null;
    const fcRain =
      typeof fc.forecast_rainfall_24h === "number"
        ? fc.forecast_rainfall_24h
        : latestWeather?.rainfall_mm ?? null;

    if (body.telegramEnabled === true || body.emailEnabled === true || rawEnteredEmail) {
      await execute(
        `INSERT INTO alert_notification_settings (farmer_id, farm_record_id, telegram_enabled, telegram_chat_id, email_enabled, supervisor_email, updated_at)
         VALUES ($1, $2, $3, (SELECT telegram_chat_id FROM farms WHERE id = $1 LIMIT 1), $4, $5, NOW())
         ON CONFLICT (farmer_id, farm_record_id)
         DO UPDATE SET
           telegram_enabled = CASE WHEN $6 THEN TRUE ELSE alert_notification_settings.telegram_enabled END,
           telegram_chat_id = COALESCE(alert_notification_settings.telegram_chat_id, (SELECT telegram_chat_id FROM farms WHERE id = $1 LIMIT 1)),
           email_enabled = CASE WHEN $7 THEN TRUE ELSE alert_notification_settings.email_enabled END,
           supervisor_email = COALESCE($5, alert_notification_settings.supervisor_email),
           updated_at = NOW()`,
        [
          farmer.farmerId,
          farmRecordId,
          Boolean(body.telegramEnabled ?? false),
          Boolean(body.emailEnabled ?? false),
          rawEnteredEmail || null,
          Boolean(body.telegramEnabled),
          Boolean(body.emailEnabled),
        ]
      ).catch(() => undefined);
    }

    const result = await evaluateAndDispatchAlertsForField(farmer.farmerId, {
      farmRecordId,
      farmName: rec.farm_name || `Farm #${farmRecordId}`,
      cropName: rec.crop_name,
      soilMoisture: latestSensor?.moisture ?? null,
      airTemperature: airTemp,
      forecastRainMm: fcRain,
      mlIrrigationRequired: latestPred?.irrigation_needed ?? null,
      mlConfidence: latestPred?.irrigation_probability ?? null,
      recommendedLitres: latestPred?.water_litres ?? null,
      recommendedMm: latestPred?.irrigation_amount_mm ?? null,
      waterAvailabilityL: waterAvailability?.available_water_qty ?? null,
      registeredSensorCount,
      offlineSensors,
      lastValidReadingAt,
      recentReadingsTotal24h,
      recentInvalidReadings24h,
    });

    return NextResponse.json({
      ok: true,
      mode: "evaluate",
      noFieldData: false,
      evaluatedInputs: {
        soilMoisture: latestSensor?.moisture ?? null,
        airTemperature: airTemp,
        forecastRainMm: fcRain,
        mlIrrigationRequired: latestPred?.irrigation_needed ?? null,
        mlConfidence: latestPred?.irrigation_probability ?? null,
        registeredSensorCount,
        offlineSensorsCount: offlineSensors.length,
        lastValidReadingAt,
        recentReadingsTotal24h,
        recentInvalidReadings24h,
      },
      ...result,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Alert dispatch failed." },
      { status: 500 }
    );
  }
}
