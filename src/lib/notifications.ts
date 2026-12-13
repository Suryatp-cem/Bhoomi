import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import * as webpush from "web-push";
import twilio from "twilio";
import { Resend } from "resend";
import nodemailer from "nodemailer";
import { execute, query, queryOne } from "@/lib/db";
import { normalizeMobileE164 } from "@/lib/validation";
import {
  escapeTelegramHtml,
  maskTelegramChatId,
  sendTelegramMessage,
} from "@/lib/telegram";

const RUNTIME_NOTIF_KEYS = new Set([
  "NEXT_PUBLIC_VAPID_PUBLIC_KEY",
  "VAPID_PRIVATE_KEY",
  "VAPID_SUBJECT",
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_BOT_USERNAME",
  "TELEGRAM_WEBHOOK_SECRET",
  "SMS_PROVIDER",
  "TEXTBELT_API_KEY",
  "SMS_TEST_PHONE_NUMBER",
  "TWILIO_ACCOUNT_SID",
  "TWILIO_AUTH_TOKEN",
  "TWILIO_PHONE_NUMBER",
  "TWILIO_FROM_NUMBER",
  "TWILIO_TO_PHONE_NUMBER",
  "EMAIL_PROVIDER",
  "RESEND_API_KEY",
  "RESEND_FROM_EMAIL",
  "VERIFIED_FROM_EMAIL",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_SECURE",
  "SMTP_USER",
  "SMTP_PASS",
  "SMTP_FROM_EMAIL",
  "GMAIL_USER",
  "GMAIL_APP_PASSWORD",
  "GMAIL_WEBHOOK_URL",
  "GMAIL_WEBHOOK_SECRET",
  "EMAIL_WEBHOOK_URL",
  "EMAIL_WEBHOOK_SECRET",
  "BREVO_API_KEY",
  "BREVO_FROM_EMAIL",
]);

export function getRuntimeNotificationEnv(baseEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  if (baseEnv.NODE_ENV === "test") return baseEnv;
  const merged: NodeJS.ProcessEnv = { ...baseEnv };
  try {
    const envPath = path.join(/* turbopackIgnore: true */ process.cwd(), ".env.local");
    if (!fs.existsSync(envPath)) return merged;
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      if (!RUNTIME_NOTIF_KEYS.has(key)) continue;
      merged[key] = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
    }
  } catch {
    // Non-fatal
  }
  return merged;
}

export interface AlertThresholds {
  moisture_low_threshold: number;
  moisture_high_threshold: number;
  heat_stress_temp_c: number;
  rain_skip_mm: number;
  ml_confidence_min: number;
  sensor_stale_hours: number;
  push_enabled: boolean;
  telegram_enabled?: boolean;
  telegram_chat_id?: string | null;
  sms_enabled: boolean;
  sms_phone: string | null;
  email_enabled: boolean;
  supervisor_email: string | null;
}

export const DEFAULT_ALERT_THRESHOLDS: AlertThresholds = {
  moisture_low_threshold: 25,
  moisture_high_threshold: 80,
  heat_stress_temp_c: 38,
  rain_skip_mm: 5,
  ml_confidence_min: 0.6,
  sensor_stale_hours: 6,
  push_enabled: true,
  telegram_enabled: false,
  telegram_chat_id: null,
  sms_enabled: false,
  sms_phone: null,
  email_enabled: false,
  supervisor_email: null,
};

export interface AlertEvaluationInput {
  farmRecordId: number;
  farmName: string;
  cropName?: string | null;
  soilMoisture?: number | null;
  airTemperature?: number | null;
  forecastRainMm?: number | null;
  mlIrrigationRequired?: boolean | null;
  mlConfidence?: number | null;
  recommendedLitres?: number | null;
  recommendedMm?: number | null;
  waterAvailabilityL?: number | null;
  registeredSensorCount?: number;
  offlineSensors?: string[];
  lastValidReadingAt?: string | null;
  recentReadingsTotal24h?: number;
  recentInvalidReadings24h?: number;
  nowMs?: number;
}

export interface TriggeredFieldAlert {
  code: "low_moisture" | "high_moisture" | "heat_stress" | "rain_skip" | "ml_irrigation_needed" | "low_water_availability" | "sensor_failure";
  severity: "info" | "warning" | "critical";
  title: string;
  reason: string;
  message: string;
}

export type DeliveryStatus = "sent" | "failed" | "skipped" | "not_configured";

export interface ChannelDispatchOutcome {
  channel: "push" | "in_app" | "telegram" | "sms" | "email";
  alertCode: string;
  status: DeliveryStatus;
  deliveryStatus?: string | null;
  twilioSid?: string | null;
  telegramMessageId?: number | null;
  httpStatus: number | null;
  recipient: string | null;
  detail: string;
  requiresResubscribe?: boolean;
  errorCode?: number | null;
  upgradeRequired?: boolean;
  verificationRequired?: boolean;
  provider?: "telegram" | "textbelt" | "twilio" | string;
  textId?: string | null;
  quotaRemaining?: number | null;
}

export interface FarmOwnerTelegramProfile {
  farmRecordId: number;
  ownerId: number;
  farmerName: string;
  telegramChatId: string | null;
  telegramUsername: string | null;
  telegramConnectedAt: string | null;
  telegramNotificationsEnabled: boolean;
}

export interface FarmOwnerSmsProfile {
  farmRecordId: number;
  ownerId: number;
  farmerName: string;
  mobile: string | null;
  mobileVerified: boolean;
  smsOptIn: boolean;
}

export function maskPhoneNumber(phone: string | null | undefined): string | null {
  const raw = (phone || "").trim();
  if (!raw) return null;
  if (raw.length <= 6) return "***";
  return `${raw.slice(0, 3)}******${raw.slice(-4)}`;
}

export function evaluateFieldAlertTriggers(
  input: AlertEvaluationInput,
  settings: AlertThresholds
): TriggeredFieldAlert[] {
  const alerts: TriggeredFieldAlert[] = [];
  const label = input.cropName ? `${input.farmName} (${input.cropName})` : input.farmName;

  if (input.soilMoisture != null && Number.isFinite(input.soilMoisture)) {
    if (input.soilMoisture <= settings.moisture_low_threshold) {
      const reason = `Soil moisture (${input.soilMoisture.toFixed(1)}%) is at or below the ${settings.moisture_low_threshold}% threshold.`;
      alerts.push({
        code: "low_moisture",
        severity: "critical",
        title: `Low Soil Moisture — ${input.farmName}`,
        reason,
        message: `${label}: ${reason} Irrigation needed.`,
      });
    } else if (input.soilMoisture >= settings.moisture_high_threshold) {
      const reason = `Soil moisture (${input.soilMoisture.toFixed(1)}%) is at or above the ${settings.moisture_high_threshold}% threshold.`;
      alerts.push({
        code: "high_moisture",
        severity: "warning",
        title: `Excess Soil Moisture — ${input.farmName}`,
        reason,
        message: `${label}: ${reason} Hold irrigation and check drainage.`,
      });
    }
  }

  if (input.airTemperature != null && Number.isFinite(input.airTemperature) && input.airTemperature >= settings.heat_stress_temp_c) {
    const reason = `Air temperature (${input.airTemperature.toFixed(1)}°C) reached the ${settings.heat_stress_temp_c}°C heat-stress threshold.`;
    alerts.push({
      code: "heat_stress",
      severity: "warning",
      title: `Heat Stress Alert — ${input.farmName}`,
      reason,
      message: `${label}: ${reason}`,
    });
  }

  if (input.forecastRainMm != null && Number.isFinite(input.forecastRainMm) && input.forecastRainMm >= settings.rain_skip_mm) {
    const reason = `${input.forecastRainMm.toFixed(1)} mm rainfall forecast (threshold ${settings.rain_skip_mm} mm).`;
    alerts.push({
      code: "rain_skip",
      severity: "info",
      title: `Rain Forecast Alert — ${input.farmName}`,
      reason,
      message: `${label}: ${reason} Consider delaying irrigation.`,
    });
  }

  if (input.mlIrrigationRequired === true) {
    const conf = input.mlConfidence != null && Number.isFinite(input.mlConfidence) ? input.mlConfidence : 1;
    if (conf >= settings.ml_confidence_min) {
      const vol = input.recommendedLitres ? ` Estimated water: ${Math.round(input.recommendedLitres).toLocaleString("en-IN")} L.` : "";
      const reason = `ML model predicts irrigation is required (${Math.round(conf * 100)}% confidence).`;
      alerts.push({
        code: "ml_irrigation_needed",
        severity: "critical",
        title: `ML Irrigation Alert — ${input.farmName}`,
        reason,
        message: `${label}: ${reason}${vol}`,
      });
    }
  }

  // Low water availability: ML recommends irrigation but available water is insufficient.
  if (
    input.mlIrrigationRequired === true &&
    input.recommendedLitres != null &&
    Number.isFinite(input.recommendedLitres) &&
    input.recommendedLitres > 0 &&
    input.waterAvailabilityL != null &&
    Number.isFinite(input.waterAvailabilityL) &&
    input.waterAvailabilityL < input.recommendedLitres
  ) {
    const deficit = Math.round(input.recommendedLitres - input.waterAvailabilityL);
    const reason = `Recommended irrigation needs ${Math.round(input.recommendedLitres).toLocaleString("en-IN")} L but only ${Math.round(input.waterAvailabilityL).toLocaleString("en-IN")} L is available (deficit ~${deficit.toLocaleString("en-IN")} L).`;
    alerts.push({
      code: "low_water_availability",
      severity: "critical",
      title: `Low Water Availability — ${input.farmName}`,
      reason,
      message: `${label}: ${reason}`,
    });
  }

  // Sensor Failure / Health checks
  const sensorIssues: string[] = [];
  let sensorCritical = false;
  const staleLimitHours =
    Number.isFinite(settings.sensor_stale_hours) && settings.sensor_stale_hours > 0
      ? settings.sensor_stale_hours
      : DEFAULT_ALERT_THRESHOLDS.sensor_stale_hours;
  const regCount = input.registeredSensorCount ?? 0;
  const offlineList = (input.offlineSensors ?? []).filter(Boolean);
  const total24h = input.recentReadingsTotal24h ?? 0;
  const invalid24h = input.recentInvalidReadings24h ?? 0;
  const nowMs = input.nowMs ?? Date.now();

  if (offlineList.length > 0) {
    sensorIssues.push(`Offline/faulty sensor(s): ${offlineList.slice(0, 3).join(", ")}${offlineList.length > 3 ? ` (+${offlineList.length - 3} more)` : ""}`);
    sensorCritical = true;
  }

  if (regCount > 0 && !input.lastValidReadingAt && total24h === 0) {
    sensorIssues.push(`${regCount} registered sensor(s) have never reported any readings`);
    sensorCritical = true;
  } else if (input.lastValidReadingAt) {
    const parsedMs = Date.parse(input.lastValidReadingAt);
    if (Number.isFinite(parsedMs)) {
      const hoursAgo = (nowMs - parsedMs) / 3_600_000;
      if (hoursAgo > staleLimitHours) {
        sensorIssues.push(`No valid sensor reading received for ${hoursAgo.toFixed(1)}h (limit ${staleLimitHours}h)`);
        if (hoursAgo >= staleLimitHours * 2) {
          sensorCritical = true;
        }
      }
    }
  } else if (regCount > 0 && !input.lastValidReadingAt && invalid24h > 0 && total24h < 3) {
    sensorIssues.push(`No valid sensor readings received yet (${invalid24h} invalid reading(s) in the last 24h)`);
  }

  if (total24h >= 3) {
    const invalidRatio = invalid24h / total24h;
    if (invalidRatio >= 0.5) {
      const pct = Math.round(invalidRatio * 100);
      sensorIssues.push(`${pct}% invalid readings (${invalid24h}/${total24h}) in the last 24h`);
      if (invalidRatio >= 0.75) {
        sensorCritical = true;
      }
    }
  }

  if (sensorIssues.length > 0) {
    const action = "Suggested action: Check sensor power/battery, wiring or Wi-Fi connectivity, and probe placement in Field Monitoring.";
    const reason = `${sensorIssues.join("; ")}. ${action}`;
    alerts.push({
      code: "sensor_failure",
      severity: sensorCritical ? "critical" : "warning",
      title: `Sensor Failure Alert — ${input.farmName}`,
      reason,
      message: `${label}: ${reason}`,
    });
  }

  return alerts;
}

export function formatFarmAlertSms(
  input: AlertEvaluationInput,
  alert: TriggeredFieldAlert,
  farmerName?: string | null
): string {
  const cropPart = input.cropName ? `${input.cropName} field (${input.farmName})` : input.farmName;
  const moistureLine =
    input.soilMoisture != null && Number.isFinite(input.soilMoisture)
      ? `Current soil moisture: ${input.soilMoisture.toFixed(1)}%.`
      : "Current soil moisture: Not available.";
  const recParts: string[] = [];
  if (input.recommendedLitres != null && Number.isFinite(input.recommendedLitres) && input.recommendedLitres > 0) {
    recParts.push(`${Math.round(input.recommendedLitres).toLocaleString("en-IN")} L`);
  }
  if (input.recommendedMm != null && Number.isFinite(input.recommendedMm) && input.recommendedMm > 0) {
    recParts.push(`${input.recommendedMm.toFixed(1)} mm`);
  }
  const recLine = recParts.length > 0 ? `Recommended irrigation: ${recParts.join(" / ")}.` : null;
  const greeting = farmerName ? `Dear ${farmerName},` : "Dear Farmer,";
  const timestamp = new Date().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

  return [
    "BHOOMI FARM ALERT",
    "",
    greeting,
    `Alert (${alert.code}) for your ${cropPart}.`,
    moistureLine,
    `Reason: ${alert.reason}`,
    ...(recLine ? [recLine] : []),
    `Time: ${timestamp}`,
    "Please check your irrigation schedule in BHOOMI.",
  ].join("\n");
}

interface TelegramAlertTemplateMeta {
  emoji: string;
  heading: string;
  summary: string;
  action: string;
}

const TELEGRAM_ALERT_TEMPLATES: Record<TriggeredFieldAlert["code"], TelegramAlertTemplateMeta> = {
  low_moisture: {
    emoji: "🏜️",
    heading: "Low Soil Moisture Alert",
    summary: "Soil moisture has dropped below your safe crop threshold.",
    action: "Start irrigation promptly to protect crop roots from moisture stress.",
  },
  high_moisture: {
    emoji: "🌊",
    heading: "High Soil Moisture Alert",
    summary: "Soil moisture is above the upper threshold — risk of over-watering.",
    action: "Pause upcoming irrigation and check field drainage to prevent waterlogging.",
  },
  heat_stress: {
    emoji: "🌡️",
    heading: "Heat Stress Advisory",
    summary: "High air temperature can increase crop water loss (evapotranspiration).",
    action: "Schedule watering during cooler morning or evening hours and monitor soil moisture.",
  },
  rain_skip: {
    emoji: "🌧️",
    heading: "Rain Skip Recommendation",
    summary: "Significant rainfall is expected in the forecast (not yet confirmed on-ground).",
    action: "Hold irrigation temporarily, verify actual rainfall on your farm, and then decide.",
  },
  ml_irrigation_needed: {
    emoji: "🤖",
    heading: "ML Irrigation Recommendation",
    summary: "BHOOMI ML models predict your crop needs irrigation now.",
    action: "Review the recommended water volume and schedule your watering sessions.",
  },
  low_water_availability: {
    emoji: "⚠️",
    heading: "Low Water Availability Warning",
    summary: "Available farm water is lower than the recommended irrigation requirement.",
    action: "Prioritize critical crop plots and check tank/borewell supply.",
  },
  sensor_failure: {
    emoji: "📡",
    heading: "Sensor Failure Alert",
    summary: "Field sensor telemetry is offline, stale, or reporting invalid readings.",
    action: "Inspect sensor battery/power, probe placement, wiring, or Wi-Fi in Field Monitoring.",
  },
};

function formatTelegramDateTime(ms?: number): { dateLabel: string; timeLabel: string } {
  const d = typeof ms === "number" && Number.isFinite(ms) ? new Date(ms) : new Date();
  return {
    dateLabel: d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }),
    timeLabel: d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }),
  };
}

function formatSeverityBadge(severity: TriggeredFieldAlert["severity"]): string {
  if (severity === "critical") return "🔴 CRITICAL";
  if (severity === "warning") return "🟡 WARNING";
  return "ℹ️ ADVISORY";
}

function buildRecommendedWaterString(input: AlertEvaluationInput): string | null {
  const parts: string[] = [];
  if (input.recommendedLitres != null && Number.isFinite(input.recommendedLitres) && input.recommendedLitres > 0) {
    parts.push(`${Math.round(input.recommendedLitres).toLocaleString("en-IN")} L`);
  }
  if (input.recommendedMm != null && Number.isFinite(input.recommendedMm) && input.recommendedMm > 0) {
    parts.push(`${input.recommendedMm.toFixed(1)} mm`);
  }
  return parts.length > 0 ? parts.join(" / ") : null;
}

export function formatFarmAlertTelegram(
  input: AlertEvaluationInput,
  alert: TriggeredFieldAlert,
  farmerName?: string | null
): string {
  const tpl = TELEGRAM_ALERT_TEMPLATES[alert.code] ?? {
    emoji: "🌱",
    heading: alert.title,
    summary: alert.reason,
    action: "Open BHOOMI Alerts to inspect your field.",
  };

  const { dateLabel, timeLabel } = formatTelegramDateTime(input.nowMs);
  const greeting = farmerName && farmerName.trim()
    ? `Hello <b>${escapeTelegramHtml(farmerName.trim())}</b>,`
    : "Hello <b>Farmer</b>,";
  const farmLabel = input.farmName && input.farmName.trim() ? input.farmName.trim() : `Farm #${input.farmRecordId}`;
  const recWater = buildRecommendedWaterString(input);

  const measurementLines: string[] = [];
  const pushMoisture = () => {
    if (input.soilMoisture != null && Number.isFinite(input.soilMoisture)) {
      measurementLines.push(`• Soil Moisture: <b>${input.soilMoisture.toFixed(1)}%</b>`);
    }
  };
  const pushTemp = () => {
    if (input.airTemperature != null && Number.isFinite(input.airTemperature)) {
      measurementLines.push(`• Air Temperature: <b>${input.airTemperature.toFixed(1)}°C</b>`);
    }
  };
  const pushRain = () => {
    if (input.forecastRainMm != null && Number.isFinite(input.forecastRainMm)) {
      measurementLines.push(`• Expected Rain (24h): <b>${input.forecastRainMm.toFixed(1)} mm</b>`);
    }
  };
  const pushWaterAvail = () => {
    if (input.waterAvailabilityL != null && Number.isFinite(input.waterAvailabilityL)) {
      measurementLines.push(`• Available Water: <b>${Math.round(input.waterAvailabilityL).toLocaleString("en-IN")} L</b>`);
    }
  };

  switch (alert.code) {
    case "low_moisture":
      pushMoisture();
      pushTemp();
      pushRain();
      pushWaterAvail();
      break;
    case "high_moisture":
      pushMoisture();
      pushRain();
      pushTemp();
      break;
    case "heat_stress":
      pushTemp();
      pushMoisture();
      pushRain();
      break;
    case "rain_skip":
      pushRain();
      pushMoisture();
      pushTemp();
      break;
    case "ml_irrigation_needed":
      if (input.mlConfidence != null && Number.isFinite(input.mlConfidence)) {
        measurementLines.push(`• ML Confidence: <b>${Math.round(input.mlConfidence * 100)}%</b>`);
      }
      pushMoisture();
      pushTemp();
      pushRain();
      pushWaterAvail();
      break;
    case "low_water_availability":
      pushWaterAvail();
      if (
        input.recommendedLitres != null &&
        Number.isFinite(input.recommendedLitres) &&
        input.recommendedLitres > 0 &&
        input.waterAvailabilityL != null &&
        Number.isFinite(input.waterAvailabilityL) &&
        input.recommendedLitres > input.waterAvailabilityL
      ) {
        const deficit = Math.round(input.recommendedLitres - input.waterAvailabilityL);
        measurementLines.push(`• Estimated Deficit: <b>${deficit.toLocaleString("en-IN")} L</b>`);
      }
      pushMoisture();
      break;
    case "sensor_failure":
      if (input.registeredSensorCount != null && Number.isFinite(input.registeredSensorCount)) {
        measurementLines.push(`• Registered Sensors: <b>${input.registeredSensorCount}</b>`);
      }
      if (input.offlineSensors && input.offlineSensors.length > 0) {
        measurementLines.push(`• Offline / Faulty: <b>${escapeTelegramHtml(input.offlineSensors.slice(0, 3).join(", "))}</b>`);
      }
      if (input.lastValidReadingAt) {
        const ts = Date.parse(input.lastValidReadingAt);
        const lastLabel = Number.isFinite(ts)
          ? new Date(ts).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true })
          : input.lastValidReadingAt;
        measurementLines.push(`• Last Valid Reading: <b>${escapeTelegramHtml(lastLabel)}</b>`);
      }
      if (input.recentReadingsTotal24h != null && input.recentReadingsTotal24h > 0 && input.recentInvalidReadings24h != null) {
        measurementLines.push(`• Invalid Readings (24h): <b>${input.recentInvalidReadings24h}/${input.recentReadingsTotal24h}</b>`);
      }
      break;
  }

  const lines: string[] = [
    `🌱 <b>BHOOMI Smart Irrigation</b> · ${formatSeverityBadge(alert.severity)}`,
    `${tpl.emoji} <b>${escapeTelegramHtml(tpl.heading)}</b>`,
    "",
    greeting,
    escapeTelegramHtml(tpl.summary),
    "",
    `🏡 <b>Farm:</b> ${escapeTelegramHtml(farmLabel)}`,
    ...(input.cropName && input.cropName.trim() ? [`🌾 <b>Crop:</b> ${escapeTelegramHtml(input.cropName.trim())}`] : []),
    `📅 <b>Date:</b> ${escapeTelegramHtml(dateLabel)} · 🕒 <b>Time:</b> ${escapeTelegramHtml(timeLabel)}`,
  ];

  if (measurementLines.length > 0) {
    lines.push("", "📊 <b>Live Field Snapshot</b>", ...measurementLines);
  }

  if (recWater && alert.code !== "high_moisture" && alert.code !== "sensor_failure") {
    lines.push("", `💧 <b>Recommended Irrigation:</b> ${escapeTelegramHtml(recWater)}`);
  }

  lines.push(
    "",
    `📝 <b>Why This Triggered:</b> ${escapeTelegramHtml(alert.reason)}`,
    `✅ <b>Suggested Action:</b> ${escapeTelegramHtml(tpl.action)}`,
    "",
    "📲 <i>Open <b>BHOOMI Alerts</b> or <b>Today's Schedule</b> for full details.</i>"
  );

  return lines.join("\n");
}

export function formatTestTelegramNotification(params: {
  farmerName?: string | null;
  farmName?: string | null;
  cropName?: string | null;
  nowMs?: number;
}): string {
  const { dateLabel, timeLabel } = formatTelegramDateTime(params.nowMs);
  const greeting = params.farmerName && params.farmerName.trim()
    ? `Hello <b>${escapeTelegramHtml(params.farmerName.trim())}</b>,`
    : "Hello <b>Farmer</b>,";
  const farmLabel = params.farmName && params.farmName.trim() ? params.farmName.trim() : "Your Farm";

  return [
    "🧪 <b>BHOOMI TEST NOTIFICATION</b>",
    "<i>(Test message only — no farm action required)</i>",
    "",
    greeting,
    "Your Telegram connection with <b>BHOOMI Smart Irrigation</b> is working properly.",
    "",
    `🏡 <b>Farm:</b> ${escapeTelegramHtml(farmLabel)}`,
    ...(params.cropName && params.cropName.trim() ? [`🌾 <b>Crop:</b> ${escapeTelegramHtml(params.cropName.trim())}`] : []),
    `📅 <b>Date:</b> ${escapeTelegramHtml(dateLabel)} · 🕒 <b>Time:</b> ${escapeTelegramHtml(timeLabel)}`,
    "",
    "✅ Real irrigation, soil moisture, rain, heat stress, and sensor alerts will arrive here automatically when triggered.",
    "📲 <i>Open <b>BHOOMI Alerts</b> or <b>Today's Schedule</b> anytime for full details.</i>",
  ].join("\n");
}

export async function sendAlertTelegram(
  chatId: string | null | undefined,
  message: string,
  alertCode = "telegram",
  env?: NodeJS.ProcessEnv
): Promise<ChannelDispatchOutcome> {
  const res = await sendTelegramMessage(chatId, message, env, { parseMode: "HTML" });
  return {
    channel: "telegram",
    alertCode,
    status: res.status,
    deliveryStatus: res.deliveryStatus,
    twilioSid: null,
    telegramMessageId: res.telegramMessageId,
    httpStatus: res.httpStatus,
    recipient: res.recipient,
    detail: res.detail,
    errorCode: res.errorCode,
    provider: "telegram",
  };
}

export interface VapidValidationResult {
  configured: boolean;
  keyPairValid: boolean;
  subjectValid: boolean;
  publicKey: string;
  privateKey: string;
  subject: string;
  error: string | null;
}

function cleanEnvVal(raw: string | undefined): string {
  return (raw || "").trim().replace(/^['"]|['"]$/g, "").trim();
}

export function getVapidConfig(env: NodeJS.ProcessEnv = getRuntimeNotificationEnv()): VapidValidationResult {
  const publicKey = cleanEnvVal(env.NEXT_PUBLIC_VAPID_PUBLIC_KEY);
  const privateKey = cleanEnvVal(env.VAPID_PRIVATE_KEY);
  const subject = cleanEnvVal(env.VAPID_SUBJECT) || "mailto:alerts@bhoomi.app";

  if (!publicKey || !privateKey) {
    return {
      configured: false,
      keyPairValid: false,
      subjectValid: false,
      publicKey,
      privateKey,
      subject,
      error: "VAPID public/private keys are not configured.",
    };
  }

  let keyPairValid = false;
  try {
    const pubBuf = Buffer.from(publicKey, "base64url");
    const privBuf = Buffer.from(privateKey, "base64url");
    if (pubBuf.length === 65 && privBuf.length === 32) {
      const ecdh = crypto.createECDH("prime256v1");
      ecdh.setPrivateKey(privBuf);
      keyPairValid = Buffer.compare(pubBuf, ecdh.getPublicKey()) === 0;
    }
  } catch {
    keyPairValid = false;
  }

  if (!keyPairValid) {
    return {
      configured: true,
      keyPairValid: false,
      subjectValid: false,
      publicKey,
      privateKey,
      subject,
      error: "VAPID public/private keypair mismatch or invalid P-256 encoding.",
    };
  }

  const isMailto = subject.startsWith("mailto:") && subject.includes("@") && !subject.endsWith(".local");
  const isHttps = subject.startsWith("https://") && !subject.includes(".local");
  const subjectValid = isMailto || isHttps;

  return {
    configured: true,
    keyPairValid: true,
    subjectValid,
    publicKey,
    privateKey,
    subject,
    error: subjectValid
      ? null
      : `VAPID_SUBJECT (${subject}) uses an invalid or .local domain rejected by push services (e.g. Apple APNs). Use mailto:alerts@bhoomi.app or an https:// origin.`,
  };
}

let cachedDbVapid: VapidValidationResult | null = null;

export async function getOrCreateVapidConfig(
  env: NodeJS.ProcessEnv = getRuntimeNotificationEnv()
): Promise<VapidValidationResult> {
  const envCfg = getVapidConfig(env);
  if (envCfg.configured && envCfg.keyPairValid && envCfg.subjectValid) {
    return envCfg;
  }
  if (env.NODE_ENV === "test" || !cleanEnvVal(env.DATABASE_URL)) {
    return envCfg;
  }
  if (cachedDbVapid && cachedDbVapid.configured && cachedDbVapid.keyPairValid && cachedDbVapid.subjectValid) {
    return cachedDbVapid;
  }

  const effectiveSubject = envCfg.subjectValid ? envCfg.subject : "mailto:alerts@bhoomi.app";
  try {
    await execute(
      `CREATE TABLE IF NOT EXISTS system_runtime_config (
         config_key TEXT PRIMARY KEY,
         config_value JSONB NOT NULL,
         updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
       )`
    );

    const readStored = async (): Promise<VapidValidationResult | null> => {
      const row = await queryOne<{ config_value: { publicKey?: string; privateKey?: string } | null }>(
        `SELECT config_value FROM system_runtime_config WHERE config_key = 'vapid_keys' LIMIT 1`
      ).catch(() => null);
      const pub = cleanEnvVal(row?.config_value?.publicKey);
      const priv = cleanEnvVal(row?.config_value?.privateKey);
      if (!pub || !priv) return null;
      const check = getVapidConfig({
        ...env,
        NEXT_PUBLIC_VAPID_PUBLIC_KEY: pub,
        VAPID_PRIVATE_KEY: priv,
        VAPID_SUBJECT: effectiveSubject,
      });
      return check.configured && check.keyPairValid && check.subjectValid ? check : null;
    };

    const existing = await readStored();
    if (existing) {
      cachedDbVapid = existing;
      return existing;
    }

    const generated = webpush.generateVAPIDKeys();
    await execute(
      `INSERT INTO system_runtime_config (config_key, config_value, updated_at)
       VALUES ('vapid_keys', $1::jsonb, NOW())
       ON CONFLICT (config_key) DO NOTHING`,
      [JSON.stringify({ publicKey: generated.publicKey, privateKey: generated.privateKey })]
    );

    const persisted = await readStored();
    if (persisted) {
      cachedDbVapid = persisted;
      return persisted;
    }

    const fallback = getVapidConfig({
      ...env,
      NEXT_PUBLIC_VAPID_PUBLIC_KEY: generated.publicKey,
      VAPID_PRIVATE_KEY: generated.privateKey,
      VAPID_SUBJECT: effectiveSubject,
    });
    cachedDbVapid = fallback;
    return fallback;
  } catch {
    return envCfg;
  }
}

export interface TextbeltConfigStatus {
  configured: boolean;
  apiKey: string;
  usingFreeTestKey: boolean;
  endpoint: string;
  testRecipient: string;
  testRecipientConfigured: boolean;
  testRecipientMasked: string | null;
  error: string | null;
}

export function redactTextbeltKey(text: string): string {
  return text.replace(/([?&]key=)[^&\s"']+/gi, "$1[REDACTED]");
}

export function getSmsProviderName(env: NodeJS.ProcessEnv = getRuntimeNotificationEnv()): "textbelt" | "twilio" {
  const raw = (env.SMS_PROVIDER || "").trim().toLowerCase();
  if (raw === "twilio") return "twilio";
  return "textbelt";
}

export function getTextbeltConfig(env: NodeJS.ProcessEnv = getRuntimeNotificationEnv()): TextbeltConfigStatus {
  const configuredKey = (env.TEXTBELT_API_KEY || "").trim();
  const apiKey = configuredKey || "textbelt";
  const usingFreeTestKey = apiKey === "textbelt";
  const testRecipient = (env.SMS_TEST_PHONE_NUMBER || env.TWILIO_TO_PHONE_NUMBER || "").trim();

  return {
    configured: true,
    apiKey,
    usingFreeTestKey,
    endpoint: "https://textbelt.com/text",
    testRecipient,
    testRecipientConfigured: Boolean(normalizeMobileE164(testRecipient)),
    testRecipientMasked: maskPhoneNumber(testRecipient),
    error: null,
  };
}

export async function getTextbeltQuota(
  env: NodeJS.ProcessEnv = getRuntimeNotificationEnv()
): Promise<{ ok: boolean; quotaRemaining: number | null; error: string | null }> {
  const cfg = getTextbeltConfig(env);
  try {
    const res = await fetch(`https://textbelt.com/quota/${encodeURIComponent(cfg.apiKey)}`, {
      method: "GET",
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    });
    const data = (await res.json().catch(() => null)) as {
      success?: boolean;
      quotaRemaining?: number;
      error?: string;
    } | null;
    if (!res.ok || !data || data.success === false) {
      return {
        ok: false,
        quotaRemaining: typeof data?.quotaRemaining === "number" ? data.quotaRemaining : null,
        error: redactTextbeltKey(data?.error || `HTTP ${res.status} checking Textbelt quota.`),
      };
    }
    return {
      ok: true,
      quotaRemaining: typeof data.quotaRemaining === "number" ? data.quotaRemaining : null,
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      quotaRemaining: null,
      error: err instanceof Error ? err.message : "Failed to reach Textbelt quota endpoint.",
    };
  }
}

export async function sendTextbeltSms(
  toPhone: string | null | undefined,
  body: string,
  env: NodeJS.ProcessEnv = getRuntimeNotificationEnv()
): Promise<ChannelDispatchOutcome> {
  const cfg = getTextbeltConfig(env);
  const rawPhone = (toPhone || "").trim();
  const normalized = normalizeMobileE164(rawPhone);

  if (!normalized) {
    return {
      channel: "sms",
      alertCode: "sms",
      provider: "textbelt",
      status: "failed",
      deliveryStatus: "failed",
      twilioSid: null,
      textId: null,
      httpStatus: 400,
      recipient: rawPhone || null,
      detail: rawPhone
        ? `Invalid mobile number "${rawPhone}". Use E.164 format with country code (e.g. +91XXXXXXXXXX).`
        : "No mobile number registered for this farmer.",
    };
  }

  try {
    const params = new URLSearchParams({
      phone: normalized,
      message: body.slice(0, 1500),
      key: cfg.apiKey,
    });

    const resp = await fetch(cfg.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
      signal: AbortSignal.timeout(12000),
      cache: "no-store",
    });

    const rawText = await resp.text();
    const safeRawText = redactTextbeltKey(rawText);
    let parsed: {
      success?: boolean;
      textId?: string | number;
      quotaRemaining?: number;
      error?: string;
    } | null = null;
    try {
      parsed = JSON.parse(rawText) as {
        success?: boolean;
        textId?: string | number;
        quotaRemaining?: number;
        error?: string;
      };
    } catch {
      parsed = null;
    }

    const quotaRemaining = typeof parsed?.quotaRemaining === "number" ? parsed.quotaRemaining : null;
    const textId = parsed?.textId != null ? String(parsed.textId) : null;

    if (!resp.ok || !parsed || parsed.success !== true) {
      const upstreamErr = parsed?.error ? redactTextbeltKey(String(parsed.error)) : safeRawText || `Textbelt HTTP ${resp.status}`;
      const isIndiaDisabled = /disabled for this country/i.test(upstreamErr);
      const isOutOfQuota = /out of quota/i.test(upstreamErr);
      const friendlyHint = isIndiaDisabled
        ? "Free Textbelt SMS is not available for this destination."
        : isOutOfQuota
          ? "Textbelt account has no remaining credits."
          : upstreamErr;
      return {
        channel: "sms",
        alertCode: "sms",
        provider: "textbelt",
        status: "failed",
        deliveryStatus: "failed",
        twilioSid: null,
        textId,
        quotaRemaining,
        httpStatus: isOutOfQuota ? 402 : resp.status,
        recipient: normalized,
        detail: `${friendlyHint} [Response: ${safeRawText}]`.slice(0, 480),
      };
    }

    // Never mark a message as "delivered" just because Textbelt accepted the request;
    // record deliveryStatus="accepted" until /status/:textId reports DELIVERED.
    return {
      channel: "sms",
      alertCode: "sms",
      provider: "textbelt",
      status: "sent",
      deliveryStatus: "accepted",
      twilioSid: textId ? `textbelt:${textId}` : null,
      textId,
      quotaRemaining,
      httpStatus: resp.status,
      recipient: normalized,
      detail: `Accepted by Textbelt gateway (textId: ${textId ?? "n/a"}; carrier delivery unconfirmed${quotaRemaining != null ? `; quotaRemaining: ${quotaRemaining}` : ""}). Raw: ${safeRawText}`.slice(0, 480),
    };
  } catch (err) {
    return {
      channel: "sms",
      alertCode: "sms",
      provider: "textbelt",
      status: "failed",
      deliveryStatus: "failed",
      twilioSid: null,
      textId: null,
      httpStatus: 502,
      recipient: normalized,
      detail: `Textbelt network/request error: ${err instanceof Error ? err.message : "Request failed"}`.slice(0, 300),
    };
  }
}

export async function refreshTextbeltDeliveryStatuses(farmerId: number): Promise<void> {
  const pendingLogs = await query<{ id: number; twilio_sid: string; delivery_status: string | null }>(
    `SELECT id, twilio_sid, delivery_status
       FROM notification_delivery_logs
      WHERE farmer_id = $1
        AND channel = 'sms'
        AND twilio_sid LIKE 'textbelt:%'
        AND COALESCE(delivery_status, 'accepted') IN ('accepted', 'queued', 'sending', 'sent')
      ORDER BY created_at DESC
      LIMIT 10`,
    [farmerId]
  ).catch(() => []);

  for (const row of pendingLogs) {
    const textId = row.twilio_sid.replace(/^textbelt:/, "").trim();
    if (!textId) continue;
    try {
      const res = await fetch(`https://textbelt.com/status/${encodeURIComponent(textId)}`, {
        method: "GET",
        signal: AbortSignal.timeout(4000),
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as { status?: string; error?: string } | null;
      const tbStatusRaw = typeof json?.status === "string" ? json.status.trim().toLowerCase() : "";
      if (!tbStatusRaw || tbStatusRaw === row.delivery_status) continue;
      // Only "delivered" from Textbelt /status marks delivered
      const nextStatus: DeliveryStatus = tbStatusRaw === "failed" ? "failed" : "sent";
      await execute(
        `UPDATE notification_delivery_logs
            SET delivery_status = $1,
                status = $2,
                provider_response = $3
          WHERE id = $4`,
        [
          tbStatusRaw,
          nextStatus,
          `Textbelt status ${tbStatusRaw.toUpperCase()} (textId: ${textId}): ${JSON.stringify(json)}`.slice(0, 500),
          row.id,
        ]
      ).catch(() => undefined);
    } catch {
      // Non-fatal: keep existing delivery_status
    }
  }
}

export async function sendAlertSms(
  toPhone: string | null | undefined,
  body: string,
  env: NodeJS.ProcessEnv = getRuntimeNotificationEnv()
): Promise<ChannelDispatchOutcome> {
  if (getSmsProviderName(env) === "twilio") {
    return sendTwilioSms(toPhone, body);
  }
  return sendTextbeltSms(toPhone, body, env);
}

export interface TwilioConfigStatus {
  configured: boolean;
  accountSid: string;
  authToken: string;
  fromNumber: string;
  testRecipient: string;
  senderMasked: string | null;
  testRecipientConfigured: boolean;
  testRecipientMasked: string | null;
  error: string | null;
}

export function getTwilioConfig(env: NodeJS.ProcessEnv = getRuntimeNotificationEnv()): TwilioConfigStatus {
  const accountSid = (env.TWILIO_ACCOUNT_SID || "").trim();
  const authToken = (env.TWILIO_AUTH_TOKEN || "").trim();
  const fromNumber = (env.TWILIO_PHONE_NUMBER || env.TWILIO_FROM_NUMBER || "").trim();
  const testRecipient = (env.TWILIO_TO_PHONE_NUMBER || "").trim();

  const missing: string[] = [];
  if (!accountSid) missing.push("TWILIO_ACCOUNT_SID");
  if (!authToken) missing.push("TWILIO_AUTH_TOKEN");
  if (!fromNumber) missing.push("TWILIO_PHONE_NUMBER");

  const configured = missing.length === 0;
  return {
    configured,
    accountSid,
    authToken,
    fromNumber,
    testRecipient,
    senderMasked: maskPhoneNumber(fromNumber),
    testRecipientConfigured: Boolean(normalizeMobileE164(testRecipient)),
    testRecipientMasked: maskPhoneNumber(testRecipient),
    error: configured ? null : `Missing ${missing.join(", ")} in .env.local.`,
  };
}

function formatEndpointLabel(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return "push-endpoint";
  }
}

export async function sendWebPushToSubscriptions(
  subscriptions: Array<{ endpoint: string; p256dh: string; auth: string }>,
  payload: { title: string; body: string; url?: string; tag?: string; severity?: string },
  vapidOverride?: VapidValidationResult
): Promise<{
  sent: number;
  failed: number;
  httpStatus: number | null;
  expiredEndpoints: string[];
  requiresResubscribe: boolean;
  recipientSummary: string;
  detail: string;
}> {
  const vapid = vapidOverride ?? (await getOrCreateVapidConfig());
  if (!vapid.configured) {
    return {
      sent: 0,
      failed: 0,
      httpStatus: null,
      expiredEndpoints: [],
      requiresResubscribe: false,
      recipientSummary: "0 device(s)",
      detail: vapid.error || "VAPID keys are not configured.",
    };
  }
  if (!vapid.keyPairValid || !vapid.subjectValid) {
    return {
      sent: 0,
      failed: subscriptions.length,
      httpStatus: null,
      expiredEndpoints: [],
      requiresResubscribe: !vapid.keyPairValid,
      recipientSummary: `${subscriptions.length} browser(s)`,
      detail: vapid.error || "Invalid VAPID configuration.",
    };
  }
  if (subscriptions.length === 0) {
    return {
      sent: 0,
      failed: 0,
      httpStatus: null,
      expiredEndpoints: [],
      requiresResubscribe: true,
      recipientSummary: "0 browser(s)",
      detail: "No browser push subscription registered. Click Enable Push Notifications.",
    };
  }

  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  let sent = 0;
  let failed = 0;
  let lastHttpStatus: number | null = null;
  let requiresResubscribe = false;
  const expiredEndpoints: string[] = [];
  const errors: string[] = [];
  const hosts = Array.from(new Set(subscriptions.map((s) => formatEndpointLabel(s.endpoint))));

  for (const sub of subscriptions) {
    const host = formatEndpointLabel(sub.endpoint);
    try {
      const resp = await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(payload)
      );
      sent += 1;
      lastHttpStatus = resp?.statusCode ?? 201;
    } catch (err) {
      failed += 1;
      const e = err as { statusCode?: number; body?: string; message?: string };
      const status = typeof e?.statusCode === "number" ? e.statusCode : null;
      lastHttpStatus = status;
      const bodyStr = typeof e?.body === "string" && e.body.trim() ? e.body.trim() : e?.message || "Push send failed";
      if (status === 404 || status === 410 || (status === 403 && /VapidPkHashMismatch/i.test(bodyStr))) {
        expiredEndpoints.push(sub.endpoint);
        requiresResubscribe = true;
      }
      errors.push(`${host} HTTP ${status ?? "ERR"}: ${bodyStr}`);
    }
  }

  return {
    sent,
    failed,
    httpStatus: lastHttpStatus,
    expiredEndpoints,
    requiresResubscribe,
    recipientSummary: `${subscriptions.length} browser(s) (${hosts.join(", ")})`,
    detail:
      sent > 0
        ? `HTTP ${lastHttpStatus ?? 201} — Delivered to ${sent}/${subscriptions.length} browser(s)`
        : errors.join("; ") || "Push delivery failed",
  };
}

export interface TwilioMappedError {
  httpStatus: number;
  errorCode: number | null;
  detail: string;
  upgradeRequired: boolean;
  verificationRequired: boolean;
}

export function mapTwilioErrorMessage(err: unknown): TwilioMappedError {
  const e = err as { status?: number; code?: number; message?: string };
  const httpStatus = typeof e?.status === "number" ? e.status : 502;
  const code = typeof e?.code === "number" ? e.code : null;
  const msg = typeof e?.message === "string" ? e.message : "Twilio SMS request failed";

  if (code === 572006) {
    return {
      httpStatus,
      errorCode: 572006,
      upgradeRequired: true,
      verificationRequired: false,
      detail:
        "Twilio Trial restriction (572006): Trial accounts block custom SMS bodies. Verifying a recipient phone number alone does not resolve this — upgrading the Twilio account is required to send custom farm alerts.",
    };
  }
  if (code === 572002) {
    return {
      httpStatus,
      errorCode: 572002,
      upgradeRequired: true,
      verificationRequired: true,
      detail:
        "Twilio Trial restriction (572002): Destination number is not verified or has no trial sender assigned. Add the recipient as a Verified Caller ID in Twilio Console or upgrade your Twilio account.",
    };
  }
  if (code === 21608) {
    return {
      httpStatus,
      errorCode: 21608,
      upgradeRequired: true,
      verificationRequired: true,
      detail:
        "Twilio Trial restriction (21608): Destination number is unverified. Verify this number in Twilio Console or upgrade your Twilio account.",
    };
  }
  if (code === 21211 || code === 21614) {
    return {
      httpStatus,
      errorCode: code,
      upgradeRequired: false,
      verificationRequired: false,
      detail: `Invalid recipient mobile number (${code}). Include country code (e.g. +91XXXXXXXXXX).`,
    };
  }
  if (code === 21606 || code === 21659) {
    return {
      httpStatus,
      errorCode: code,
      upgradeRequired: false,
      verificationRequired: false,
      detail: `Invalid Twilio sender number (${code}). Verify TWILIO_PHONE_NUMBER in .env.local.`,
    };
  }
  if (code === 20003 || httpStatus === 401) {
    return {
      httpStatus: 401,
      errorCode: 20003,
      upgradeRequired: false,
      verificationRequired: false,
      detail: "Twilio authentication failed (20003). Check TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN in .env.local.",
    };
  }
  return {
    httpStatus,
    errorCode: code,
    upgradeRequired: false,
    verificationRequired: false,
    detail: `Twilio error${code ? ` (${code})` : ""}: ${msg.slice(0, 260)}`,
  };
}

export async function sendTwilioSms(toPhone: string | null | undefined, body: string): Promise<ChannelDispatchOutcome> {
  const cfg = getTwilioConfig();
  const rawPhone = (toPhone || "").trim();

  if (!cfg.configured) {
    return {
      channel: "sms",
      alertCode: "sms",
      status: "not_configured",
      deliveryStatus: "not_configured",
      twilioSid: null,
      httpStatus: null,
      recipient: rawPhone ? maskPhoneNumber(rawPhone) : null,
      detail: `Not Configured — ${cfg.error}`,
    };
  }

  const normalized = normalizeMobileE164(rawPhone);
  if (!normalized) {
    return {
      channel: "sms",
      alertCode: "sms",
      status: "failed",
      deliveryStatus: "failed",
      twilioSid: null,
      httpStatus: 400,
      recipient: rawPhone || null,
      detail: rawPhone
        ? `Invalid mobile number "${rawPhone}". Use E.164 format with country code (e.g. +91XXXXXXXXXX).`
        : "No mobile number registered for this farmer.",
    };
  }

  try {
    const client = twilio(cfg.accountSid, cfg.authToken);
    const msg = await client.messages.create({
      from: cfg.fromNumber,
      to: normalized,
      body: body.slice(0, 1500),
    });

    const twilioStatus = String(msg.status || "queued").toLowerCase();
    const isFailed = twilioStatus === "failed" || twilioStatus === "undelivered";
    return {
      channel: "sms",
      alertCode: "sms",
      status: isFailed ? "failed" : "sent",
      deliveryStatus: twilioStatus,
      twilioSid: msg.sid,
      httpStatus: 201,
      recipient: normalized,
      detail: `Twilio ${twilioStatus} (SID: ${msg.sid})`,
    };
  } catch (err) {
    const mapped = mapTwilioErrorMessage(err);
    return {
      channel: "sms",
      alertCode: "sms",
      status: "failed",
      deliveryStatus: "failed",
      twilioSid: null,
      httpStatus: mapped.httpStatus,
      recipient: normalized,
      detail: mapped.detail,
      errorCode: mapped.errorCode,
      upgradeRequired: mapped.upgradeRequired,
      verificationRequired: mapped.verificationRequired,
    };
  }
}

export async function refreshTwilioDeliveryStatuses(farmerId: number): Promise<void> {
  const cfg = getTwilioConfig();
  if (!cfg.configured) return;

  const pendingLogs = await query<{ id: number; twilio_sid: string; delivery_status: string | null }>(
    `SELECT id, twilio_sid, delivery_status
       FROM notification_delivery_logs
      WHERE farmer_id = $1
        AND channel = 'sms'
        AND twilio_sid IS NOT NULL
        AND COALESCE(delivery_status, 'queued') IN ('queued', 'accepted', 'sending', 'sent')
      ORDER BY created_at DESC
      LIMIT 10`,
    [farmerId]
  ).catch(() => []);

  if (pendingLogs.length === 0) return;

  const client = twilio(cfg.accountSid, cfg.authToken);
  for (const row of pendingLogs) {
    try {
      const msg = await client.messages(row.twilio_sid).fetch();
      const nextStatus = String(msg.status || "").toLowerCase();
      if (!nextStatus || nextStatus === row.delivery_status) continue;
      const isFailed = nextStatus === "failed" || nextStatus === "undelivered";
      const errInfo = msg.errorCode ? ` — Error ${msg.errorCode}: ${msg.errorMessage || ""}` : "";
      await execute(
        `UPDATE notification_delivery_logs
            SET delivery_status = $1,
                status = $2,
                provider_response = $3
          WHERE id = $4`,
        [
          nextStatus,
          isFailed ? "failed" : "sent",
          `Twilio ${nextStatus} (SID: ${row.twilio_sid})${errInfo}`.slice(0, 500),
          row.id,
        ]
      ).catch(() => undefined);
    } catch {
      // Non-fatal: keep existing status if Twilio status fetch fails
    }
  }
}

export interface ResendConfigStatus {
  configured: boolean;
  apiKey: string;
  fromEmail: string;
  fromEmailMasked: string | null;
  error: string | null;
}

export function isValidEmail(email: string | null | undefined): boolean {
  const s = (email || "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

function maskEmail(email: string | null | undefined): string | null {
  const s = (email || "").trim();
  if (!s || !s.includes("@")) return null;
  const [local, domain] = s.split("@");
  if (!local || !domain) return "***";
  const prefix = local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

export function getResendConfig(env: NodeJS.ProcessEnv = getRuntimeNotificationEnv()): ResendConfigStatus {
  const apiKey = cleanEnvVal(env.RESEND_API_KEY);
  const fromEmail = cleanEnvVal(env.RESEND_FROM_EMAIL || env.VERIFIED_FROM_EMAIL);

  const missing: string[] = [];
  if (!apiKey) missing.push("RESEND_API_KEY");
  if (!fromEmail) missing.push("RESEND_FROM_EMAIL (or VERIFIED_FROM_EMAIL)");

  const validFrom = !fromEmail || isValidEmail(fromEmail);
  const configured = missing.length === 0 && validFrom;
  const error =
    missing.length > 0
      ? `Missing ${missing.join(", ")} in .env.local.`
      : !validFrom
        ? "RESEND_FROM_EMAIL / VERIFIED_FROM_EMAIL is not a valid email address."
        : null;

  return {
    configured,
    apiKey,
    fromEmail,
    fromEmailMasked: maskEmail(fromEmail),
    error,
  };
}

export interface EmailProviderConfig {
  configured: boolean;
  provider: string;
  providerLabel: string;
  fromEmailMasked: string | null;
  error: string | null;
}

export interface SmtpConfigStatus {
  configured: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromEmail: string;
  fromEmailMasked: string | null;
  providerLabel: string;
  error: string | null;
}

export function getSmtpConfig(env: NodeJS.ProcessEnv = getRuntimeNotificationEnv()): SmtpConfigStatus {
  const providerRaw = cleanEnvVal(env.EMAIL_PROVIDER).toLowerCase();
  const user = cleanEnvVal(env.SMTP_USER || env.GMAIL_USER);
  const rawPass = cleanEnvVal(env.SMTP_PASS || env.GMAIL_APP_PASSWORD);
  const defaultGmailHost =
    providerRaw === "gmail" || Boolean(env.GMAIL_USER) || user.toLowerCase().endsWith("@gmail.com")
      ? "smtp.gmail.com"
      : "";
  const host = (env.SMTP_HOST || defaultGmailHost).trim();
  const isGmail = host.toLowerCase().includes("gmail.com") || providerRaw === "gmail";
  const pass = isGmail && /^[a-z]{4}(\s+[a-z]{4}){3}$/i.test(rawPass) ? rawPass.replace(/\s+/g, "") : rawPass;

  const parsedPort = Number((env.SMTP_PORT || "").trim());
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : isGmail ? 465 : 587;
  const secureRaw = (env.SMTP_SECURE || "").trim().toLowerCase();
  const secure = secureRaw === "true" ? true : secureRaw === "false" ? false : port === 465;

  const fromEmail = (env.SMTP_FROM_EMAIL || user).trim();
  const missing: string[] = [];
  if (!host) missing.push("SMTP_HOST");
  if (!user) missing.push("SMTP_USER (or GMAIL_USER)");
  if (!pass) missing.push("SMTP_PASS (or GMAIL_APP_PASSWORD)");

  const validFrom = !fromEmail || isValidEmail(fromEmail);
  const configured = missing.length === 0 && Boolean(fromEmail) && validFrom;
  const providerLabel = isGmail ? "Gmail SMTP" : "SMTP";
  const error =
    missing.length > 0
      ? `Missing ${missing.join(", ")} in environment variables.`
      : !validFrom
        ? "SMTP_FROM_EMAIL / SMTP_USER is not a valid email address."
        : null;

  return {
    configured,
    host,
    port,
    secure,
    user,
    pass,
    fromEmail,
    fromEmailMasked: maskEmail(fromEmail),
    providerLabel,
    error,
  };
}

export interface EmailWebhookConfigStatus {
  configured: boolean;
  webhookUrl: string;
  maskedUrl: string | null;
  secret: string;
  fromEmailMasked: string | null;
  error: string | null;
}

export function maskWebhookUrl(url: string | null | undefined): string | null {
  const s = (url || "").trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts.length >= 3) {
      const last = parts[parts.length - 1];
      const prefix = parts[0];
      return `${u.origin}/${prefix}/.../${last}`;
    }
    return `${u.origin}/...`;
  } catch {
    return "***";
  }
}

export function getEmailWebhookConfig(env: NodeJS.ProcessEnv = getRuntimeNotificationEnv()): EmailWebhookConfigStatus {
  const webhookUrl = cleanEnvVal(env.GMAIL_WEBHOOK_URL || env.EMAIL_WEBHOOK_URL);
  const secret = cleanEnvVal(env.GMAIL_WEBHOOK_SECRET || env.EMAIL_WEBHOOK_SECRET);
  const senderHint = cleanEnvVal(env.SMTP_USER || env.GMAIL_USER);
  let validUrl = false;
  let isDevUrl = false;
  if (webhookUrl) {
    try {
      const parsed = new URL(webhookUrl);
      validUrl = parsed.protocol === "https:" || parsed.protocol === "http:";
      isDevUrl = /script\.google\.com$/i.test(parsed.hostname) && /\/dev$/i.test(parsed.pathname);
    } catch {
      validUrl = false;
    }
  }
  const configured = Boolean(webhookUrl && validUrl && !isDevUrl);
  return {
    configured,
    webhookUrl,
    maskedUrl: configured ? maskWebhookUrl(webhookUrl) : null,
    secret,
    fromEmailMasked: maskEmail(senderHint) || (configured ? "Apps Script HTTPS" : null),
    error: !webhookUrl
      ? "Missing GMAIL_WEBHOOK_URL (Google Apps Script Web App URL)."
      : !validUrl
        ? "GMAIL_WEBHOOK_URL must be a valid https:// URL."
        : isDevUrl
          ? "GMAIL_WEBHOOK_URL ends with /dev (test URL). Deploy as Web App and use the /exec URL."
          : null,
  };
}

function farmerWebhookConfigKey(farmerId: number): string {
  return `gmail_webhook_farmer_${farmerId}`;
}

export async function getFarmerGmailWebhook(farmerId: number): Promise<{
  webhookUrl: string;
  secret: string;
} | null> {
  if (!Number.isFinite(farmerId) || farmerId <= 0) return null;
  const row = await queryOne<{ config_value: { webhookUrl?: string; secret?: string } | null }>(
    `SELECT config_value FROM system_runtime_config WHERE config_key = $1 LIMIT 1`,
    [farmerWebhookConfigKey(farmerId)]
  ).catch(() => null);
  const webhookUrl = cleanEnvVal(row?.config_value?.webhookUrl);
  if (!webhookUrl) return null;
  return {
    webhookUrl,
    secret: cleanEnvVal(row?.config_value?.secret),
  };
}

export async function saveFarmerGmailWebhook(
  farmerId: number,
  webhookUrl: string,
  secret?: string | null
): Promise<EmailWebhookConfigStatus> {
  const check = getEmailWebhookConfig({
    ...process.env,
    GMAIL_WEBHOOK_URL: webhookUrl,
    GMAIL_WEBHOOK_SECRET: secret || "",
  });
  if (!check.configured) {
    return check;
  }
  await execute(
    `CREATE TABLE IF NOT EXISTS system_runtime_config (
       config_key TEXT PRIMARY KEY,
       config_value JSONB NOT NULL,
       updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
     )`
  );
  await execute(
    `INSERT INTO system_runtime_config (config_key, config_value, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (config_key)
     DO UPDATE SET config_value = EXCLUDED.config_value, updated_at = NOW()`,
    [
      farmerWebhookConfigKey(farmerId),
      JSON.stringify({ webhookUrl: check.webhookUrl, secret: check.secret || undefined }),
    ]
  );
  return check;
}

export async function clearFarmerGmailWebhook(farmerId: number): Promise<void> {
  await execute(
    `DELETE FROM system_runtime_config WHERE config_key = $1`,
    [farmerWebhookConfigKey(farmerId)]
  ).catch(() => undefined);
}

export async function getEffectiveEmailEnvForFarmer(
  farmerId: number,
  env: NodeJS.ProcessEnv = getRuntimeNotificationEnv()
): Promise<{ env: NodeJS.ProcessEnv; webhookSource: "server_env" | "farmer_saved" | "none" }> {
  const serverWebhook = getEmailWebhookConfig(env);
  if (serverWebhook.configured) {
    return { env, webhookSource: "server_env" };
  }
  if (env.NODE_ENV === "test" || !cleanEnvVal(env.DATABASE_URL)) {
    return { env, webhookSource: "none" };
  }
  const saved = await getFarmerGmailWebhook(farmerId).catch(() => null);
  if (saved?.webhookUrl) {
    const merged: NodeJS.ProcessEnv = {
      ...env,
      GMAIL_WEBHOOK_URL: saved.webhookUrl,
      ...(saved.secret ? { GMAIL_WEBHOOK_SECRET: saved.secret } : {}),
    };
    if (getEmailWebhookConfig(merged).configured) {
      return { env: merged, webhookSource: "farmer_saved" };
    }
  }
  return { env, webhookSource: "none" };
}

export function getEmailProviderConfig(env: NodeJS.ProcessEnv = getRuntimeNotificationEnv()): EmailProviderConfig {
  const providerRaw = cleanEnvVal(env.EMAIL_PROVIDER).toLowerCase();
  const resendCfg = getResendConfig(env);
  const smtpCfg = getSmtpConfig(env);
  const webhookCfg = getEmailWebhookConfig(env);

  if (providerRaw === "none" || providerRaw === "disabled") {
    return {
      configured: false,
      provider: "none",
      providerLabel: "Not Configured",
      fromEmailMasked: null,
      error: "Transactional email provider is not configured.",
    };
  }

  if (providerRaw === "webhook" || providerRaw === "gmail_webhook" || providerRaw === "apps_script") {
    if (webhookCfg.configured) {
      return {
        configured: true,
        provider: "webhook",
        providerLabel: "Gmail HTTPS Relay",
        fromEmailMasked: webhookCfg.fromEmailMasked,
        error: null,
      };
    }
    return {
      configured: false,
      provider: providerRaw,
      providerLabel: "Gmail HTTPS Relay (Not Configured)",
      fromEmailMasked: null,
      error: webhookCfg.error || "Set GMAIL_WEBHOOK_URL to connect Gmail HTTPS Relay.",
    };
  }

  // Prefer HTTPS Gmail Apps Script relay automatically over blocked SMTP or Resend sandbox
  if (
    (!providerRaw || providerRaw === "resend" || providerRaw === "gmail" || providerRaw === "smtp") &&
    webhookCfg.configured &&
    (!resendCfg.configured || resendCfg.fromEmail.toLowerCase() === "onboarding@resend.dev" || providerRaw === "gmail")
  ) {
    return {
      configured: true,
      provider: "webhook",
      providerLabel: "Gmail HTTPS Relay",
      fromEmailMasked: webhookCfg.fromEmailMasked,
      error: null,
    };
  }

  if (providerRaw === "smtp" || providerRaw === "gmail") {
    if (smtpCfg.configured) {
      return {
        configured: true,
        provider: "smtp",
        providerLabel: smtpCfg.providerLabel,
        fromEmailMasked: smtpCfg.fromEmailMasked,
        error: null,
      };
    }
    return {
      configured: false,
      provider: providerRaw,
      providerLabel: `${smtpCfg.providerLabel} (Not Configured)`,
      fromEmailMasked: null,
      error: smtpCfg.error || `Set SMTP_USER and SMTP_PASS (Gmail App Password) to connect ${providerRaw}.`,
    };
  }

  if ((!providerRaw || providerRaw === "resend") && smtpCfg.configured && (!resendCfg.configured || resendCfg.fromEmail.toLowerCase() === "onboarding@resend.dev")) {
    return {
      configured: true,
      provider: "smtp",
      providerLabel: smtpCfg.providerLabel,
      fromEmailMasked: smtpCfg.fromEmailMasked,
      error: null,
    };
  }

  if ((!providerRaw || providerRaw === "resend") && resendCfg.configured) {
    return {
      configured: true,
      provider: "resend",
      providerLabel: "Resend",
      fromEmailMasked: resendCfg.fromEmailMasked,
      error: null,
    };
  }

  if (providerRaw && providerRaw !== "resend") {
    return {
      configured: false,
      provider: providerRaw,
      providerLabel: `${providerRaw} (not connected)`,
      fromEmailMasked: null,
      error: `Email provider "${providerRaw}" adapter is not connected yet.`,
    };
  }

  // providerRaw is "", undefined, or "resend" but resend is not configured
  const resendHint =
    providerRaw === "resend" ? " Set RESEND_API_KEY and RESEND_FROM_EMAIL in .env.local to connect resend." : "";
  return {
    configured: false,
    provider: "none",
    providerLabel: "Not Configured",
    fromEmailMasked: null,
    error: `No transactional email provider configured.${resendHint}`,
  };
}

function buildAlertHtml(
  input: AlertEvaluationInput,
  alert: TriggeredFieldAlert,
  farmerName?: string | null
): string {
  const locationPart = input.farmName ? ` — ${input.farmName}` : "";
  const moistureLine =
    input.soilMoisture != null && Number.isFinite(input.soilMoisture)
      ? `<p><strong>Soil Moisture:</strong> ${input.soilMoisture.toFixed(1)}%</p>`
      : "<p><strong>Soil Moisture:</strong> Not available.</p>";
  const tempLine =
    input.airTemperature != null && Number.isFinite(input.airTemperature)
      ? `<p><strong>Temperature:</strong> ${input.airTemperature.toFixed(1)}°C</p>`
      : "<p><strong>Temperature:</strong> Not available.</p>";
  const rainLine =
    input.forecastRainMm != null && Number.isFinite(input.forecastRainMm)
      ? `<p><strong>Rainfall Forecast:</strong> ${input.forecastRainMm.toFixed(1)} mm</p>`
      : "<p><strong>Rainfall Forecast:</strong> Not available.</p>";
  const mlLine =
    input.mlIrrigationRequired != null
      ? `<p><strong>ML Irrigation Prediction:</strong> ${input.mlIrrigationRequired ? "Irrigation required" : "No irrigation required"}${input.mlConfidence != null && Number.isFinite(input.mlConfidence) ? ` (Confidence: ${Math.round(input.mlConfidence * 100)}%)` : ""}</p>`
      : "<p><strong>ML Irrigation Prediction:</strong> Not available.</p>";
  const recParts: string[] = [];
  if (input.recommendedLitres != null && Number.isFinite(input.recommendedLitres) && input.recommendedLitres > 0) {
    recParts.push(`${Math.round(input.recommendedLitres).toLocaleString("en-IN")} L`);
  }
  if (input.recommendedMm != null && Number.isFinite(input.recommendedMm) && input.recommendedMm > 0) {
    recParts.push(`${input.recommendedMm.toFixed(1)} mm`);
  }
  const recLine = recParts.length > 0 ? `<p><strong>Recommended Irrigation:</strong> ${recParts.join(" / ")}.</p>` : "";
  const timestamp = new Date().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>BHOOMI Farm Alert</title>
</head>
<body style="font-family:sans-serif;line-height:1.6;color:#1a202c;max-width:600px;margin:0 auto;padding:20px;background:#f7faf7">
  <div style="background:#166534;color:#ffffff;padding:24px;border-radius:8px 8px 0 0;text-align:center">
    <h1 style="margin:0;font-size:22px">BHOOMI Smart Irrigation</h1>
    <p style="margin:4px 0 0;font-size:14px;opacity:0.9">Farm Alert Notification</p>
  </div>
  <div style="background:#ffffff;padding:24px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 8px 8px">
    <h2 style="margin-top:0;color:#166534;font-size:18px">🚨 Farm Alert${locationPart}</h2>
    <p><strong>Alert:</strong> ${alert.title}</p>
    <p><strong>Severity:</strong> ${alert.severity}</p>
    <p><strong>Reason:</strong> ${alert.reason}</p>
    ${moistureLine}
    ${tempLine}
    ${rainLine}
    ${mlLine}
    ${recLine}
    <p><strong>Recommended Action:</strong> Please check your irrigation schedule in BHOOMI.</p>
    <p><strong>Date &amp; Time:</strong> ${timestamp}</p>
    ${farmerName ? `<p><strong>To:</strong> ${farmerName}</p>` : ""}
    <p style="margin-top:24px;font-size:12px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:12px">
      This is an automated alert from BHOOMI Smart Irrigation System. Do not reply to this email.
    </p>
  </div>
</body>
</html>`;
}

export async function sendResendEmail(
  toEmail: string | null | undefined,
  subject: string,
  textBody: string,
  htmlBody?: string
): Promise<ChannelDispatchOutcome> {
  const cfg = getResendConfig();
  const recipient = (toEmail || "").trim();

  if (!cfg.configured) {
    return {
      channel: "email",
      alertCode: "email",
      status: "not_configured",
      deliveryStatus: "not_configured",
      twilioSid: null,
      httpStatus: null,
      recipient: recipient || null,
      detail: `Not Configured — ${cfg.error || "Set RESEND_API_KEY and RESEND_FROM_EMAIL in .env.local."}`,
    };
  }
  if (!isValidEmail(recipient)) {
    return {
      channel: "email",
      alertCode: "email",
      status: "skipped",
      deliveryStatus: "skipped",
      twilioSid: null,
      httpStatus: null,
      recipient: recipient || null,
      detail: "No valid supervisor email configured for this field.",
    };
  }

  try {
    const resend = new Resend(cfg.apiKey);
    const resp = await resend.emails.send({
      from: cfg.fromEmail,
      to: recipient,
      subject,
      text: textBody,
      html: htmlBody,
    });
    const httpStatus = resp?.data?.id ? 200 : 500;
    const error = (resp as { error?: { message?: string } })?.error;
    if (error) {
      const msg = error.message || "Resend rejected the email.";
      const isSandboxRestriction = /only send testing emails to your own email|verify a domain/i.test(msg);
      return {
        channel: "email",
        alertCode: "email",
        status: "failed",
        deliveryStatus: "failed",
        twilioSid: null,
        httpStatus: isSandboxRestriction ? 403 : 400,
        recipient,
        provider: "resend",
        detail: isSandboxRestriction
          ? "Resend sandbox only sends to your own email. To send to any email entered here, add SMTP_USER & SMTP_PASS (Gmail App Password) on Render or verify a domain in Resend."
          : `Resend error: ${msg}`.slice(0, 300),
      };
    }
    return {
      channel: "email",
      alertCode: "email",
      status: "sent",
      deliveryStatus: "accepted",
      twilioSid: null,
      httpStatus,
      recipient,
      provider: "resend",
      detail: `HTTP ${httpStatus} — Accepted by Resend`,
    };
  } catch (err) {
    const e = err as {
      code?: number;
      message?: string;
      status?: number;
      response?: { status?: number; body?: { message?: string; errors?: Array<{ message?: string }> } };
    };
    const httpStatus =
      typeof e?.response?.status === "number"
        ? e.response.status
        : typeof e?.status === "number"
          ? e.status
          : typeof e?.code === "number"
            ? e.code
            : 502;
    const body = e?.response?.body;
    const resendErrors = body?.errors
      ?.map((x) => x?.message)
      .filter((m): m is string => typeof m === "string" && m.trim().length > 0)
      .join("; ");
    const detailMsg = resendErrors || body?.message || e?.message || "Resend send failed";
    return {
      channel: "email",
      alertCode: "email",
      status: "failed",
      deliveryStatus: "failed",
      twilioSid: null,
      httpStatus,
      recipient,
      detail: `Resend HTTP ${httpStatus}: ${detailMsg}`.slice(0, 300),
    };
  }
}

export async function sendSmtpEmail(
  toEmail: string | null | undefined,
  subject: string,
  textBody: string,
  htmlBody?: string,
  env: NodeJS.ProcessEnv = getRuntimeNotificationEnv()
): Promise<ChannelDispatchOutcome> {
  const cfg = getSmtpConfig(env);
  const recipient = (toEmail || "").trim();

  if (!cfg.configured) {
    return {
      channel: "email",
      alertCode: "email",
      status: "not_configured",
      deliveryStatus: "not_configured",
      twilioSid: null,
      httpStatus: null,
      recipient: recipient || null,
      provider: "smtp",
      detail: `Not Configured — ${cfg.error || "Set SMTP_USER and SMTP_PASS (Gmail App Password)."}`,
    };
  }
  if (!isValidEmail(recipient)) {
    return {
      channel: "email",
      alertCode: "email",
      status: "skipped",
      deliveryStatus: "skipped",
      twilioSid: null,
      httpStatus: null,
      recipient: recipient || null,
      provider: "smtp",
      detail: "No valid supervisor email configured for this field.",
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: { user: cfg.user, pass: cfg.pass },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
    const info = await transporter.sendMail({
      from: `BHOOMI Smart Irrigation <${cfg.fromEmail}>`,
      to: recipient,
      subject,
      text: textBody,
      html: htmlBody,
    });
    return {
      channel: "email",
      alertCode: "email",
      status: "sent",
      deliveryStatus: "accepted",
      twilioSid: null,
      httpStatus: 250,
      recipient,
      provider: "smtp",
      detail: `Accepted by ${cfg.providerLabel}${info?.messageId ? ` (${info.messageId})` : ""}`.slice(0, 300),
    };
  } catch (err) {
    const e = err as { code?: string; responseCode?: number; message?: string };
    const httpStatus =
      e?.code === "EAUTH" || e?.responseCode === 535
        ? 401
        : typeof e?.responseCode === "number" && e.responseCode >= 400
          ? e.responseCode
          : 502;
    const rawMsg = e?.message || "SMTP send failed";
    const isTimeout = /timeout|timed out|ETIMEDOUT|ECONNREFUSED|ENETUNREACH/i.test(rawMsg) || e?.code === "ETIMEDOUT";
    const detail =
      httpStatus === 401
        ? `${cfg.providerLabel} authentication failed (535). Verify SMTP_USER and Gmail App Password (SMTP_PASS).`
        : isTimeout
          ? `${cfg.providerLabel} connection timed out (Render Free tier blocks outbound SMTP ports 25/465/587). Use GMAIL_WEBHOOK_URL (free Google Apps Script over HTTPS) instead.`
          : `${cfg.providerLabel} error: ${rawMsg}`;
    return {
      channel: "email",
      alertCode: "email",
      status: "failed",
      deliveryStatus: "failed",
      twilioSid: null,
      httpStatus,
      recipient,
      provider: "smtp",
      detail: detail.slice(0, 300),
    };
  }
}

export async function sendWebhookEmail(
  toEmail: string | null | undefined,
  subject: string,
  textBody: string,
  htmlBody?: string,
  env: NodeJS.ProcessEnv = getRuntimeNotificationEnv()
): Promise<ChannelDispatchOutcome> {
  const cfg = getEmailWebhookConfig(env);
  const recipient = (toEmail || "").trim();

  if (!cfg.configured) {
    return {
      channel: "email",
      alertCode: "email",
      status: "not_configured",
      deliveryStatus: "not_configured",
      twilioSid: null,
      httpStatus: null,
      recipient: recipient || null,
      provider: "webhook",
      detail: `Not Configured — ${cfg.error || "Set GMAIL_WEBHOOK_URL."}`,
    };
  }
  if (!isValidEmail(recipient)) {
    return {
      channel: "email",
      alertCode: "email",
      status: "skipped",
      deliveryStatus: "skipped",
      twilioSid: null,
      httpStatus: null,
      recipient: recipient || null,
      provider: "webhook",
      detail: "No valid supervisor email configured for this field.",
    };
  }

  try {
    const res = await fetch(cfg.webhookUrl, {
      method: "POST",
      redirect: "follow",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        to: recipient,
        subject,
        text: textBody,
        html: htmlBody || undefined,
        secret: cfg.secret || undefined,
      }),
    });
    const rawText = await res.text().catch(() => "");
    let parsed: { ok?: boolean; error?: string; message?: string } | null = null;
    try {
      parsed = rawText ? (JSON.parse(rawText) as { ok?: boolean; error?: string; message?: string }) : null;
    } catch {
      parsed = null;
    }

    if (!res.ok || !parsed || parsed.ok !== true) {
      const errMsg =
        parsed?.error ||
        parsed?.message ||
        (rawText.trim().startsWith("<")
          ? "Apps Script returned HTML instead of JSON — check deployment 'Who has access' is set to 'Anyone'."
          : rawText.slice(0, 180)) ||
        `HTTP ${res.status}`;
      return {
        channel: "email",
        alertCode: "email",
        status: "failed",
        deliveryStatus: "failed",
        twilioSid: null,
        httpStatus: res.status || 502,
        recipient,
        provider: "webhook",
        detail: `Gmail HTTPS Relay error: ${errMsg}`.slice(0, 300),
      };
    }

    return {
      channel: "email",
      alertCode: "email",
      status: "sent",
      deliveryStatus: "accepted",
      twilioSid: null,
      httpStatus: res.status || 200,
      recipient,
      provider: "webhook",
      detail: `HTTP ${res.status || 200} — Accepted by Gmail HTTPS Relay`,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : "Gmail HTTPS Relay request failed";
    const isTimeout = (err instanceof Error && err.name === "TimeoutError") || /timeout|timed out|aborted/i.test(rawMsg);
    const msg = isTimeout
      ? "Google Apps Script request timed out after 15s. Verify the /exec URL is reachable."
      : rawMsg;
    return {
      channel: "email",
      alertCode: "email",
      status: "failed",
      deliveryStatus: "failed",
      twilioSid: null,
      httpStatus: 502,
      recipient,
      provider: "webhook",
      detail: `Gmail HTTPS Relay error: ${msg}`.slice(0, 300),
    };
  }
}

export async function sendTransactionalEmail(
  toEmail: string | null | undefined,
  subject: string,
  textBody: string,
  htmlBody?: string,
  env: NodeJS.ProcessEnv = getRuntimeNotificationEnv()
): Promise<ChannelDispatchOutcome> {
  const providerCfg = getEmailProviderConfig(env);
  const recipient = (toEmail || "").trim();

  if (!providerCfg.configured) {
    return {
      channel: "email",
      alertCode: "email",
      status: "not_configured",
      deliveryStatus: "not_configured",
      twilioSid: null,
      httpStatus: null,
      recipient: recipient || null,
      detail: `Not Configured — ${providerCfg.error || "Transactional email provider is not connected."}`,
    };
  }

  if (providerCfg.provider === "webhook") {
    return sendWebhookEmail(toEmail, subject, textBody, htmlBody, env);
  }

  if (providerCfg.provider === "smtp") {
    return sendSmtpEmail(toEmail, subject, textBody, htmlBody, env);
  }

  if (providerCfg.provider === "resend") {
    return sendResendEmail(toEmail, subject, textBody, htmlBody);
  }

  return {
    channel: "email",
    alertCode: "email",
    status: "not_configured",
    deliveryStatus: "not_configured",
    twilioSid: null,
    httpStatus: null,
    recipient: recipient || null,
    detail: `Not Configured — Email provider "${providerCfg.provider}" is not connected.`,
  };
}

export async function loadFarmOwnerTelegramProfile(
  farmerId: number,
  farmRecordId: number
): Promise<FarmOwnerTelegramProfile | null> {
  const row = await queryOne<{
    farm_record_id: number;
    owner_id: number;
    farmer_name: string;
    telegram_chat_id: string | null;
    telegram_username: string | null;
    telegram_connected_at: string | null;
    telegram_notifications_enabled: boolean | null;
  }>(
    `SELECT ch.id AS farm_record_id,
            f.id AS owner_id,
            f.farmer_name,
            f.telegram_chat_id,
            f.telegram_username,
            f.telegram_connected_at::text,
            COALESCE(f.telegram_notifications_enabled, TRUE) AS telegram_notifications_enabled
       FROM crop_history ch
       JOIN farms f ON f.id = ch.farm_id
      WHERE ch.id = $1 AND ch.farm_id = $2
      LIMIT 1`,
    [farmRecordId, farmerId]
  ).catch(() => null);

  if (!row) return null;
  return {
    farmRecordId: row.farm_record_id,
    ownerId: row.owner_id,
    farmerName: row.farmer_name,
    telegramChatId: row.telegram_chat_id,
    telegramUsername: row.telegram_username,
    telegramConnectedAt: row.telegram_connected_at,
    telegramNotificationsEnabled: row.telegram_notifications_enabled !== false,
  };
}

export async function loadFarmOwnerSmsProfile(
  farmerId: number,
  farmRecordId: number
): Promise<FarmOwnerSmsProfile | null> {
  const row = await queryOne<{
    farm_record_id: number;
    owner_id: number;
    farmer_name: string;
    mobile: string | null;
    mobile_verified: boolean | null;
    sms_opt_in: boolean | null;
  }>(
    `SELECT ch.id AS farm_record_id,
            f.id AS owner_id,
            f.farmer_name,
            f.mobile,
            COALESCE(f.mobile_verified, FALSE) AS mobile_verified,
            COALESCE(f.sms_opt_in, FALSE) AS sms_opt_in
       FROM crop_history ch
       JOIN farms f ON f.id = ch.farm_id
      WHERE ch.id = $1 AND ch.farm_id = $2
      LIMIT 1`,
    [farmRecordId, farmerId]
  ).catch(() => null);

  if (!row) return null;
  return {
    farmRecordId: row.farm_record_id,
    ownerId: row.owner_id,
    farmerName: row.farmer_name,
    mobile: row.mobile,
    mobileVerified: Boolean(row.mobile_verified),
    smsOptIn: Boolean(row.sms_opt_in),
  };
}

export async function loadFieldAlertSettings(
  farmerId: number,
  farmRecordId: number
): Promise<AlertThresholds> {
  const row = await queryOne<Partial<AlertThresholds>>(
    `SELECT moisture_low_threshold, moisture_high_threshold, heat_stress_temp_c,
            rain_skip_mm, ml_confidence_min, COALESCE(sensor_stale_hours, 6) AS sensor_stale_hours,
            push_enabled, COALESCE(telegram_enabled, FALSE) AS telegram_enabled, telegram_chat_id,
            sms_enabled, sms_phone, email_enabled, supervisor_email
       FROM alert_notification_settings
      WHERE farmer_id = $1 AND farm_record_id = $2
      LIMIT 1`,
    [farmerId, farmRecordId]
  ).catch(() => null);

  const farmerRow = await queryOne<{ mobile: string | null; telegram_chat_id: string | null }>(
    `SELECT mobile, telegram_chat_id FROM farms WHERE id = $1 LIMIT 1`,
    [farmerId]
  ).catch(() => null);

  if (row) {
    return {
      ...DEFAULT_ALERT_THRESHOLDS,
      ...row,
      sensor_stale_hours:
        typeof row.sensor_stale_hours === "number" && Number.isFinite(row.sensor_stale_hours) && row.sensor_stale_hours > 0
          ? row.sensor_stale_hours
          : DEFAULT_ALERT_THRESHOLDS.sensor_stale_hours,
      telegram_enabled: Boolean(row.telegram_enabled),
      telegram_chat_id: row.telegram_chat_id || farmerRow?.telegram_chat_id || null,
      sms_phone: row.sms_phone || farmerRow?.mobile || null,
    };
  }

  return {
    ...DEFAULT_ALERT_THRESHOLDS,
    telegram_chat_id: farmerRow?.telegram_chat_id ?? null,
    sms_phone: farmerRow?.mobile ?? null,
  };
}

export async function logDelivery(
  farmerId: number,
  farmRecordId: number,
  channel: "push" | "in_app" | "telegram" | "sms" | "email",
  alertCode: string,
  severity: string,
  recipient: string | null,
  message: string,
  status: DeliveryStatus,
  httpStatus: number | null,
  providerResponse: string,
  options?: { twilioSid?: string | null; telegramMessageId?: number | null; deliveryStatus?: string | null }
) {
  await execute(
    `INSERT INTO notification_delivery_logs
       (farmer_id, farm_record_id, channel, alert_code, severity, recipient, message, status, http_status, provider_response, twilio_sid, telegram_message_id, delivery_status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [
      farmerId,
      farmRecordId,
      channel,
      alertCode,
      severity,
      recipient,
      message.slice(0, 1000),
      status,
      httpStatus,
      providerResponse.slice(0, 500),
      options?.twilioSid ?? null,
      options?.telegramMessageId ?? null,
      options?.deliveryStatus ?? status,
    ]
  ).catch(() => undefined);
}

const ALL_ALERT_CODES: TriggeredFieldAlert["code"][] = [
  "low_moisture",
  "high_moisture",
  "heat_stress",
  "rain_skip",
  "ml_irrigation_needed",
  "low_water_availability",
  "sensor_failure",
];

export async function evaluateAndDispatchAlertsForField(
  farmerId: number,
  input: AlertEvaluationInput
): Promise<{
  alerts: TriggeredFieldAlert[];
  suppressedAlerts: Array<{ code: string; reason: string }>;
  outcomes: ChannelDispatchOutcome[];
}> {
  // Enforce farm ownership before sending any notifications
  const owner = await loadFarmOwnerTelegramProfile(farmerId, input.farmRecordId);
  if (!owner) {
    throw new Error("Farm ownership check failed.");
  }

  const settings = await loadFieldAlertSettings(farmerId, input.farmRecordId);
  const triggered = evaluateFieldAlertTriggers(input, settings);
  const triggeredCodes = new Set(triggered.map((a) => a.code));

  // Resolve any alert codes no longer triggered
  const resolvedCodes = ALL_ALERT_CODES.filter((c) => !triggeredCodes.has(c));
  if (resolvedCodes.length > 0) {
    await execute(
      `UPDATE active_field_alerts
          SET resolved_at = NOW()
        WHERE farmer_id = $1 AND farm_record_id = $2
          AND alert_code = ANY($3::text[])
          AND resolved_at IS NULL`,
      [farmerId, input.farmRecordId, resolvedCodes]
    ).catch(() => undefined);
  }

  if (triggered.length === 0) {
    return { alerts: [], suppressedAlerts: [], outcomes: [] };
  }

  const actionable: TriggeredFieldAlert[] = [];
  const suppressedAlerts: Array<{ code: string; reason: string }> = [];

  for (const alert of triggered) {
    const existing = await queryOne<{ last_sent_at: string | null; first_triggered_at: string | null }>(
      `SELECT last_sent_at::text, first_triggered_at::text
         FROM active_field_alerts
        WHERE farmer_id = $1 AND farm_record_id = $2 AND alert_code = $3 AND resolved_at IS NULL
        LIMIT 1`,
      [farmerId, input.farmRecordId, alert.code]
    ).catch(() => null);

    const firstTriggeredMs = existing?.first_triggered_at ? Date.parse(existing.first_triggered_at) : NaN;
    const withinCooldown = Number.isFinite(firstTriggeredMs) && Date.now() - firstTriggeredMs < 30 * 60_000;

    if (existing?.last_sent_at) {
      suppressedAlerts.push({
        code: alert.code,
        reason: `Already alerted for this unresolved condition at ${new Date(existing.last_sent_at).toLocaleString()}.`,
      });
    } else if (withinCooldown && existing?.first_triggered_at) {
      suppressedAlerts.push({
        code: alert.code,
        reason: `Already evaluated and logged for this unresolved condition at ${new Date(existing.first_triggered_at).toLocaleString()} (cooldown active).`,
      });
    } else {
      actionable.push(alert);
    }
  }

  if (actionable.length === 0) {
    return { alerts: triggered, suppressedAlerts, outcomes: [] };
  }

  const outcomes: ChannelDispatchOutcome[] = [];
  const subs = settings.push_enabled
    ? await query<{ endpoint: string; p256dh: string; auth: string }>(
        `SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE farmer_id = $1`,
        [farmerId]
      ).catch(() => [])
    : [];

  for (const alert of actionable) {
    let anySent = false;

    if (settings.push_enabled) {
      const vapid = await getOrCreateVapidConfig();
      const pushRes = await sendWebPushToSubscriptions(
        subs,
        {
          title: alert.title,
          body: alert.message,
          url: "/alerts",
          tag: `bhoomi-${input.farmRecordId}-${alert.code}`,
          severity: alert.severity,
        },
        vapid
      );
      for (const ep of pushRes.expiredEndpoints) {
        await execute(`DELETE FROM push_subscriptions WHERE endpoint = $1`, [ep]).catch(() => undefined);
      }
      const status: DeliveryStatus =
        pushRes.sent > 0
          ? "sent"
          : !vapid.configured
            ? "not_configured"
            : subs.length === 0
              ? "skipped"
              : "failed";
      if (status === "sent") anySent = true;
      const outcome: ChannelDispatchOutcome = {
        channel: "push",
        alertCode: alert.code,
        status,
        deliveryStatus: status,
        httpStatus: pushRes.httpStatus,
        recipient: pushRes.recipientSummary,
        detail: pushRes.detail,
        requiresResubscribe: pushRes.requiresResubscribe,
      };
      outcomes.push(outcome);
      await logDelivery(
        farmerId,
        input.farmRecordId,
        "push",
        alert.code,
        alert.severity,
        outcome.recipient,
        alert.message,
        status,
        pushRes.httpStatus,
        pushRes.detail
      );
    }

    if (settings.telegram_enabled) {
      const telegramBody = formatFarmAlertTelegram(input, alert, owner.farmerName);
      const targetChatId = owner.telegramChatId || settings.telegram_chat_id;
      let tgRes: ChannelDispatchOutcome;
      if (!targetChatId) {
        tgRes = {
          channel: "telegram",
          alertCode: alert.code,
          status: "skipped",
          deliveryStatus: "skipped",
          telegramMessageId: null,
          httpStatus: null,
          recipient: null,
          detail: "Skipped — Connect your Telegram account in Alerts to receive Telegram notifications.",
          provider: "telegram",
        };
      } else if (!owner.telegramNotificationsEnabled) {
        tgRes = {
          channel: "telegram",
          alertCode: alert.code,
          status: "skipped",
          deliveryStatus: "skipped",
          telegramMessageId: null,
          httpStatus: null,
          recipient: maskTelegramChatId(targetChatId),
          detail: "Skipped — Telegram notifications are paused for this account (send /enable to resume).",
          provider: "telegram",
        };
      } else {
        tgRes = await sendAlertTelegram(targetChatId, telegramBody, alert.code);
      }

      if (tgRes.status === "sent") anySent = true;
      outcomes.push(tgRes);
      await logDelivery(
        farmerId,
        input.farmRecordId,
        "telegram",
        alert.code,
        alert.severity,
        tgRes.recipient,
        telegramBody,
        tgRes.status,
        tgRes.httpStatus,
        tgRes.detail,
        { telegramMessageId: tgRes.telegramMessageId, deliveryStatus: tgRes.deliveryStatus }
      );
    }

    if (settings.email_enabled) {
      const { env: effectiveEmailEnv } = await getEffectiveEmailEnvForFarmer(farmerId);
      const emailHtml = buildAlertHtml(input, alert, owner.farmerName);
      const emailRes = await sendTransactionalEmail(
        settings.supervisor_email,
        `[BHOOMI] ${alert.title}`,
        `${alert.message}\n\nFarm Record ID: ${input.farmRecordId}\nOpen BHOOMI: /alerts`,
        emailHtml,
        effectiveEmailEnv
      );
      emailRes.alertCode = alert.code;
      if (emailRes.status === "sent") anySent = true;
      outcomes.push(emailRes);
      await logDelivery(
        farmerId,
        input.farmRecordId,
        "email",
        alert.code,
        alert.severity,
        emailRes.recipient,
        alert.message,
        emailRes.status,
        emailRes.httpStatus,
        emailRes.detail,
        { deliveryStatus: emailRes.deliveryStatus }
      );
    }

    await execute(
      `INSERT INTO active_field_alerts
         (farmer_id, farm_record_id, alert_code, severity, first_triggered_at, last_sent_at, resolved_at, last_message)
       VALUES ($1,$2,$3,$4,NOW(),CASE WHEN $6 THEN NOW() ELSE NULL END,NULL,$5)
       ON CONFLICT (farmer_id, farm_record_id, alert_code)
       DO UPDATE SET
         severity = EXCLUDED.severity,
         first_triggered_at = CASE WHEN active_field_alerts.resolved_at IS NOT NULL THEN NOW() ELSE active_field_alerts.first_triggered_at END,
         last_sent_at = CASE WHEN $6 THEN NOW() ELSE active_field_alerts.last_sent_at END,
         resolved_at = NULL,
         last_message = EXCLUDED.last_message`,
      [farmerId, input.farmRecordId, alert.code, alert.severity, alert.message.slice(0, 1000), anySent]
    ).catch(() => undefined);
  }

  return { alerts: triggered, suppressedAlerts, outcomes };
}
