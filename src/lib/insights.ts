/**
 * Rule-based farm insights used by the dashboard.
 *
 * These are plain threshold rules, not machine learning. Functions return codes
 * and numbers so the UI can show them in English, Hindi or Kannada.
 */
import { CROP_RULES } from "@/lib/crop-rules";

export interface MoistureRange {
  min: number;
  max: number;
  /** true when no specific rule exists for this crop and stage. */
  isDefault: boolean;
}

export type MoistureLevel = "low" | "ok" | "high" | "unknown";

const DEFAULT_RANGE: MoistureRange = { min: 40, max: 70, isDefault: true };

/** Growth stages without their own rule use the closest stage that has one. */
const STAGE_FALLBACK: Record<string, string> = { flowering: "growing", fruiting: "growing" };

export function idealMoistureRange(crop: string | null | undefined, stage: string | null | undefined): MoistureRange {
  const c = (crop ?? "").trim().toLowerCase();
  const s = (stage ?? "").trim().toLowerCase();
  const rule =
    CROP_RULES.find((r) => r.crop === c && r.stage === s) ??
    CROP_RULES.find((r) => r.crop === c && r.stage === STAGE_FALLBACK[s]);
  return rule ? { min: rule.minMoisture, max: rule.maxMoisture, isDefault: false } : DEFAULT_RANGE;
}

export function moistureLevel(moisture: number | null | undefined, range: MoistureRange): MoistureLevel {
  if (moisture === null || moisture === undefined || !Number.isFinite(moisture)) return "unknown";
  if (moisture < range.min) return "low";
  if (moisture > range.max) return "high";
  return "ok";
}

export type AdvisoryCode = "no_data" | "irrigate_now" | "wait_for_rain" | "over_watered" | "adequate";

export interface Advisory {
  code: AdvisoryCode;
  moisture: number | null;
  min: number;
  max: number;
  rainChance: number | null; // 0 to 100
}

/** RAIN_WAIT_PERCENT: chance of rain above which irrigation is postponed. */
export const RAIN_WAIT_PERCENT = 60;

export function buildAdvisory(
  moisture: number | null,
  range: MoistureRange,
  rainChancePercent: number | null,
): Advisory {
  const base = { moisture, min: range.min, max: range.max, rainChance: rainChancePercent };
  const level = moistureLevel(moisture, range);
  if (level === "unknown") return { code: "no_data", ...base };
  if (level === "high") return { code: "over_watered", ...base };
  if (level === "low") {
    if (rainChancePercent !== null && rainChancePercent >= RAIN_WAIT_PERCENT) return { code: "wait_for_rain", ...base };
    return { code: "irrigate_now", ...base };
  }
  return { code: "adequate", ...base };
}

export type AlertCode =
  | "low_moisture"
  | "high_moisture"
  | "low_water_level"
  | "heat_stress"
  | "rain_expected"
  | "no_recent_data"
  | "many_invalid";

export interface InsightAlert {
  code: AlertCode;
  severity: "info" | "warning" | "critical";
  value?: number;
}

export interface AlertInput {
  moisture: number | null;
  airTemperature: number | null;
  waterLevel: number | null;
  lastReadingAt: Date | null;
  hasSensors: boolean;
  rainChancePercent: number | null;
  invalidPercent: number | null; // share of invalid readings in the last 30 days
  range: MoistureRange;
  now?: Date;
}

export const STALE_AFTER_MS = 2 * 60 * 60 * 1000;

export function buildAlerts(i: AlertInput): InsightAlert[] {
  const now = i.now ?? new Date();
  const out: InsightAlert[] = [];
  const level = moistureLevel(i.moisture, i.range);
  if (level === "low") out.push({ code: "low_moisture", severity: "warning", value: i.moisture ?? undefined });
  if (level === "high") out.push({ code: "high_moisture", severity: "warning", value: i.moisture ?? undefined });
  if (i.waterLevel !== null && i.waterLevel < 20) out.push({ code: "low_water_level", severity: "critical", value: i.waterLevel });
  if (i.airTemperature !== null && i.airTemperature > 38) out.push({ code: "heat_stress", severity: "warning", value: i.airTemperature });
  if (i.rainChancePercent !== null && i.rainChancePercent >= RAIN_WAIT_PERCENT) {
    out.push({ code: "rain_expected", severity: "info", value: i.rainChancePercent });
  }
  if (i.hasSensors && (!i.lastReadingAt || now.getTime() - i.lastReadingAt.getTime() > STALE_AFTER_MS)) {
    out.push({ code: "no_recent_data", severity: "warning" });
  }
  if (i.invalidPercent !== null && i.invalidPercent >= 20) {
    out.push({ code: "many_invalid", severity: "warning", value: Math.round(i.invalidPercent) });
  }
  const rank = { critical: 0, warning: 1, info: 2 } as const;
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}
