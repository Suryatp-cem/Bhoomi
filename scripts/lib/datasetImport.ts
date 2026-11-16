/**
 * Turns the rows of a CSV file into rows of the ml_training_data table.
 * Pure functions only (no database), so they can be tested.
 */
import { RANGES, convertToStandardUnit } from "../../src/lib/sensorValidation";

export interface DatasetMapping {
  name: string;
  source: string;
  sourceUrl?: string | null;
  license?: string | null;
  isSynthetic?: boolean;
  description?: string | null;
  /** ml_training_data column -> CSV column name */
  columns: Record<string, string>;
  /** ml_training_data column -> unit used in the CSV (C, F, K, mm, in, cm, %, fraction) */
  units?: Record<string, string>;
  label?: { column: string; trueValues: string[] } | null;
  volume?: { column: string } | null;
}

export interface TrainingRow {
  observed_at: string | null;
  crop_type: string | null;
  growth_stage: string | null;
  soil_type: string | null;
  soil_moisture: number | null;
  soil_temperature: number | null;
  air_temperature: number | null;
  humidity: number | null;
  rainfall_mm: number | null;
  rain_forecast_mm: number | null;
  wind_speed: number | null;
  pressure: number | null;
  water_level: number | null;
  days_since_irrigation: number | null;
  irrigation_needed: boolean | null;
  water_volume_mm: number | null;
  split: "train" | "validation" | "test";
  raw: Record<string, string>;
}

export const NUMERIC_FEATURES: Record<string, string> = {
  soil_moisture: "soil",
  soil_temperature: "soil_temp",
  air_temperature: "air_temp",
  humidity: "humidity",
  rainfall_mm: "rainfall",
  rain_forecast_mm: "rainfall",
  water_level: "water_level",
  wind_speed: "other",
  pressure: "other",
  days_since_irrigation: "other",
};
export const TEXT_FEATURES = ["crop_type", "growth_stage", "soil_type"] as const;

export interface BuildResult {
  rows: TrainingRow[];
  rejected: Array<{ line: number; reason: string }>;
  nullPercent: Record<string, number>;
  splitCounts: Record<"train" | "validation" | "test", number>;
  usedChronologicalSplit: boolean;
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function checkMappedColumns(headers: string[], mapping: DatasetMapping): void {
  const wanted = [
    ...Object.values(mapping.columns),
    ...(mapping.label ? [mapping.label.column] : []),
    ...(mapping.volume ? [mapping.volume.column] : []),
  ];
  const missing = wanted.filter((c) => !headers.includes(c));
  if (missing.length > 0) {
    throw new Error(
      `These mapped columns are not in the CSV: ${missing.map((m) => `"${m}"`).join(", ")}.\n` +
        `Columns found in the CSV: ${headers.map((h) => `"${h}"`).join(", ")}`,
    );
  }
}

function toNumber(raw: string): number | null {
  const s = raw.trim().replace(/,/g, "");
  if (s === "" || /^(na|n\/a|nan|null|none|-)$/i.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export function buildTrainingRows(records: Record<string, string>[], mapping: DatasetMapping): BuildResult {
  const rows: Omit<TrainingRow, "split">[] = [];
  const rejected: BuildResult["rejected"] = [];

  records.forEach((rec, idx) => {
    const line = idx + 2; // header is line 1
    const out: Omit<TrainingRow, "split"> = {
      observed_at: null, crop_type: null, growth_stage: null, soil_type: null,
      soil_moisture: null, soil_temperature: null, air_temperature: null, humidity: null,
      rainfall_mm: null, rain_forecast_mm: null, wind_speed: null, pressure: null, water_level: null,
      days_since_irrigation: null, irrigation_needed: null, water_volume_mm: null, raw: rec,
    };

    for (const col of TEXT_FEATURES) {
      const src = mapping.columns[col];
      if (src && rec[src]) out[col] = rec[src].trim().toLowerCase();
    }
    const dateSrc = mapping.columns.observed_at;
    if (dateSrc && rec[dateSrc]) {
      const d = new Date(rec[dateSrc]);
      if (!Number.isNaN(d.getTime())) out.observed_at = d.toISOString();
    }

    let reason: string | null = null;
    let featureCount = 0;
    for (const [col, type] of Object.entries(NUMERIC_FEATURES)) {
      const src = mapping.columns[col];
      if (!src) continue;
      const n = toNumber(rec[src] ?? "");
      if (n === null) continue;
      if (Number.isNaN(n)) { reason = `${col}: "${rec[src]}" is not a number`; break; }
      const conv = convertToStandardUnit(type, n, mapping.units?.[col]);
      if (!conv) { reason = `${col}: unit "${mapping.units?.[col]}" is not supported`; break; }
      const value = Math.round(conv.value * 10) / 10;
      const range = RANGES[type];
      if (value < range.min || value > range.max) { reason = `${col}: ${value} is out of range`; break; }
      (out as Record<string, unknown>)[col] = value;
      featureCount++;
    }
    if (!reason && featureCount === 0) reason = "no usable feature values";

    if (!reason && mapping.label) {
      const v = (rec[mapping.label.column] ?? "").trim().toLowerCase();
      if (v === "") reason = "label is empty";
      else out.irrigation_needed = mapping.label.trueValues.map((t) => t.toLowerCase()).includes(v);
    }
    if (!reason && mapping.volume) {
      const n = toNumber(rec[mapping.volume.column] ?? "");
      if (n !== null && !Number.isNaN(n) && n >= 0) out.water_volume_mm = Math.round(n * 10) / 10;
    }

    if (reason) rejected.push({ line, reason });
    else rows.push(out);
  });

  // Train / validation / test split (70 / 15 / 15).
  const dated = rows.filter((r) => r.observed_at).length;
  const chronological = rows.length > 0 && dated / rows.length >= 0.9;
  const order = rows.map((_, i) => i);
  if (chronological) {
    order.sort((a, b) => (rows[a].observed_at ?? "").localeCompare(rows[b].observed_at ?? ""));
  } else {
    const rnd = mulberry32(42);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
  }
  const nTrain = Math.floor(rows.length * 0.7);
  const nVal = Math.floor(rows.length * 0.15);
  const splitCounts = { train: 0, validation: 0, test: 0 };
  const result: TrainingRow[] = new Array(rows.length);
  order.forEach((rowIndex, pos) => {
    const split = pos < nTrain ? "train" : pos < nTrain + nVal ? "validation" : "test";
    splitCounts[split]++;
    result[rowIndex] = { ...rows[rowIndex], split };
  });

  const nullPercent: Record<string, number> = {};
  for (const col of [...Object.keys(NUMERIC_FEATURES), ...TEXT_FEATURES]) {
    if (!mapping.columns[col]) continue;
    const nulls = result.filter((r) => (r as unknown as Record<string, unknown>)[col] === null).length;
    nullPercent[col] = result.length ? Math.round((nulls / result.length) * 1000) / 10 : 0;
  }

  return { rows: result, rejected, nullPercent, splitCounts, usedChronologicalSplit: chronological };
}
