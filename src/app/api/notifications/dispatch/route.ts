export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { execute, query, queryOne } from "@/lib/db";
import { normalizeMobileE164 } from "@/lib/validation";
import {
  type ChannelDispatchOutcome,
  type DeliveryStatus,
  evaluateAndDispatchAlertsForField,
  getTwilioConfig,
  getVapidConfig,
  isValidEmail,
  loadFarmOwnerSmsProfile,
  loadFieldAlertSettings,
  logDelivery,
  maskPhoneNumber,
  refreshTwilioDeliveryStatuses,
  sendTransactionalEmail,
  sendTwilioSms,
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

  // Refresh any queued/sent Twilio SMS delivery statuses from Twilio API
  await refreshTwilioDeliveryStatuses(farmer.farmerId).catch(() => undefined);

  const logs = await query<Record<string, unknown>>(
    hasFarm
      ? `SELECT id, farm_record_id, channel, alert_code, severity, recipient, message, status,
                delivery_status, twilio_sid, http_status, provider_response, created_at::text
           FROM notification_delivery_logs
          WHERE farmer_id = $1 AND farm_record_id = $2
          ORDER BY created_at DESC LIMIT $3`
      : `SELECT id, farm_record_id, channel, alert_code, severity, recipient, message, status,
                delivery_status, twilio_sid, http_status, provider_response, created_at::text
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

  return NextResponse.json({ ok: true, logs, activeAlerts, resolvedAlerts, fieldSnapshot });
}

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const body = (await req.json().catch(() => ({}))) as {
      farmRecordId?: number;
      mode?: "evaluate" | "test" | "test_push" | "test_sms" | "test_email";
      testTarget?: "farmer" | "authorized_test";
      smsPhone?: string | null;
      smsEnabled?: boolean;
      supervisorEmail?: string | null;
      emailEnabled?: boolean;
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

    const owner = await loadFarmOwnerSmsProfile(farmer.farmerId, farmRecordId);
    if (!owner) return NextResponse.json({ ok: false, error: "Farm ownership check failed." }, { status: 403 });

    const rawEnteredSms = typeof body.smsPhone === "string" ? body.smsPhone.trim() : "";
    const isMaskedPhone = /^\+?[\d]{2,3}\*+[\d]{2,4}$/.test(rawEnteredSms);
    const enteredSmsE164 = rawEnteredSms && !isMaskedPhone ? normalizeMobileE164(rawEnteredSms) : null;
    if (rawEnteredSms && !isMaskedPhone && !enteredSmsE164) {
      return NextResponse.json(
        { ok: false, error: "Invalid SMS mobile number. Enter a 10-digit number (e.g. 8921068576) or +countrycode format." },
        { status: 400 }
      );
    }

    const rawEnteredEmail = typeof body.supervisorEmail === "string" ? body.supervisorEmail.trim() : "";
    if (rawEnteredEmail && !isValidEmail(rawEnteredEmail)) {
      return NextResponse.json(
        { ok: false, error: "Invalid supervisor email address." },
        { status: 400 }
      );
    }

    if (body.mode === "test" || body.mode === "test_push" || body.mode === "test_sms" || body.mode === "test_email") {
      const settings = await loadFieldAlertSettings(farmer.farmerId, farmRecordId);
      const twilioCfg = getTwilioConfig();
      const subs = await query<{ endpoint: string; p256dh: string; auth: string }>(
        `SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE farmer_id = $1`,
        [farmer.farmerId]
      ).catch(() => []);

      const farmTitle = rec.farm_name || "Field";
      const cropTitle = rec.crop_name || "crop";
      const nowLabel = new Date().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
      const title = `BHOOMI Test Alert — ${farmTitle}`;
      const smsMsg = [
        "BHOOMI FARM ALERT (TEST)",
        "",
        `Dear ${owner.farmerName},`,
        `Test irrigation alert for your ${cropTitle} field (${farmTitle}).`,
        `Time: ${nowLabel}`,
        "Please check your irrigation schedule in BHOOMI.",
      ].join("\n");

      const outcomes: ChannelDispatchOutcome[] = [];

      const shouldRunPush =
        body.mode === "test_push" ||
        (body.mode === "test" && (settings.push_enabled || subs.length > 0));
      if (shouldRunPush) {
        const pushRes = await sendWebPushToSubscriptions(subs, {
          title,
          body: `Test alert for ${farmTitle} (${cropTitle}) at ${nowLabel}.`,
          url: "/alerts",
          tag: `bhoomi-test-${farmRecordId}`,
          severity: "info",
        });
        for (const ep of pushRes.expiredEndpoints) {
          await execute(`DELETE FROM push_subscriptions WHERE endpoint = $1`, [ep]).catch(() => undefined);
        }
        const vapid = getVapidConfig();
        const pushStatus: DeliveryStatus =
          pushRes.sent > 0
            ? "sent"
            : !vapid.configured
              ? "not_configured"
              : subs.length === 0
                ? "skipped"
                : "failed";

        const pushAlertCode = body.mode === "test_push" ? "test_push" : "test_alert";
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
          smsMsg,
          pushStatus,
          pushRes.httpStatus,
          pushRes.detail
        );
      }

      const shouldRunSms =
        body.mode === "test_sms" ||
        (body.mode === "test" && (body.smsEnabled !== undefined ? Boolean(body.smsEnabled) : settings.sms_enabled));
      if (shouldRunSms) {
        const smsAlertCode = body.mode === "test_sms" ? "test_sms" : "test_alert";
        // Never silently redirect a farmer test to an authorized test number
        const useAuthorizedTest = body.testTarget === "authorized_test";

        let smsRes: ChannelDispatchOutcome;
        if (useAuthorizedTest) {
          if (!twilioCfg.testRecipientConfigured) {
            smsRes = {
              channel: "sms",
              alertCode: smsAlertCode,
              status: "not_configured",
              deliveryStatus: "not_configured",
              twilioSid: null,
              httpStatus: null,
              recipient: null,
              detail: "Not Configured — Test recipient number is not configured on the server.",
            };
          } else {
            smsRes = await sendTwilioSms(twilioCfg.testRecipient, smsMsg);
            smsRes.alertCode = smsAlertCode;
          }
        } else {
          const directTargetPhone = enteredSmsE164 || settings.sms_phone || owner.mobile;
          if (!owner.smsOptIn && !enteredSmsE164) {
            smsRes = {
              channel: "sms",
              alertCode: smsAlertCode,
              status: "skipped",
              deliveryStatus: "skipped",
              twilioSid: null,
              httpStatus: null,
              recipient: maskPhoneNumber(directTargetPhone),
              detail: "Skipped — SMS consent is not enabled for this farmer account.",
            };
          } else {
            smsRes = await sendTwilioSms(directTargetPhone, smsMsg);
            smsRes.alertCode = smsAlertCode;
          }
        }

        const maskedSmsOutcome: ChannelDispatchOutcome = {
          ...smsRes,
          recipient: smsRes.recipient ? maskPhoneNumber(smsRes.recipient) : null,
        };
        outcomes.push(maskedSmsOutcome);
        await logDelivery(
          farmer.farmerId,
          farmRecordId,
          "sms",
          smsRes.alertCode,
          "info",
          maskedSmsOutcome.recipient,
          smsMsg,
          smsRes.status,
          smsRes.httpStatus,
          smsRes.detail,
          { twilioSid: smsRes.twilioSid, deliveryStatus: smsRes.deliveryStatus }
        );
      }

      const shouldRunEmail =
        body.mode === "test_email" ||
        (body.mode === "test" && (body.emailEnabled !== undefined ? Boolean(body.emailEnabled) : settings.email_enabled));
      if (shouldRunEmail) {
        const targetEmail = rawEnteredEmail || settings.supervisor_email;
        const emailAlertCode = body.mode === "test_email" ? "test_email" : "test_alert";
        const emailRes = await sendTransactionalEmail(targetEmail, `[BHOOMI] ${title}`, smsMsg);
        emailRes.alertCode = emailAlertCode;
        outcomes.push(emailRes);
        await logDelivery(
          farmer.farmerId,
          farmRecordId,
          "email",
          emailAlertCode,
          "info",
          emailRes.recipient,
          smsMsg,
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

    // Water availability for the selected farm (litres). Used for the
    // LOW_WATER_AVAILABILITY alert condition.
    const waterAvailability = await queryOne<{ available_water_qty: number | null }>(
      `SELECT ii.available_water_qty
         FROM irrigation_infrastructure ii
         JOIN crop_history ch ON ch.farm_id = ii.farm_id
        WHERE ii.farmer_id = $1 AND ch.id = $2
        ORDER BY ii.updated_at DESC LIMIT 1`,
      [farmer.farmerId, farmRecordId]
    ).catch(() => null);

    if (!latestSensor && !latestPred && !latestForecast && !latestWeather && !waterAvailability) {
      return NextResponse.json({
        ok: true,
        mode: "evaluate",
        noFieldData: true,
        alerts: [],
        suppressedAlerts: [],
        outcomes: [],
        message: "No sensor readings, weather records, or ML predictions found for this selected farm yet.",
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

    if (body.smsEnabled === true || enteredSmsE164 || body.emailEnabled === true || rawEnteredEmail) {
      await execute(
        `INSERT INTO alert_notification_settings (farmer_id, farm_record_id, sms_enabled, sms_phone, email_enabled, supervisor_email, updated_at)
         VALUES ($1, $2, $3, COALESCE($4, (SELECT mobile FROM farms WHERE id = $1 LIMIT 1)), $5, $6, NOW())
         ON CONFLICT (farmer_id, farm_record_id)
         DO UPDATE SET
           sms_enabled = CASE WHEN $7 THEN TRUE ELSE alert_notification_settings.sms_enabled END,
           sms_phone = COALESCE($4, alert_notification_settings.sms_phone),
           email_enabled = CASE WHEN $8 THEN TRUE ELSE alert_notification_settings.email_enabled END,
           supervisor_email = COALESCE($6, alert_notification_settings.supervisor_email),
           updated_at = NOW()`,
        [
          farmer.farmerId,
          farmRecordId,
          Boolean(body.smsEnabled ?? false),
          enteredSmsE164,
          Boolean(body.emailEnabled ?? false),
          rawEnteredEmail || null,
          Boolean(body.smsEnabled),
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
