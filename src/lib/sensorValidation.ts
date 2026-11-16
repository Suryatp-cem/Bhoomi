/**
 * Sensor validation and normalization (single source of truth).
 *
 * - validateAndNormalizeReading: one value of one sensor type (used by the
 *   sensor registration page and /api/sensor-data).
 * - validateReadingRecord: a multi-parameter record (used by /api/sensors/readings).
 *
 * Standard units stored in the database: percent (%), degrees Celsius (°C),
 * millimetres (mm). Other units are converted before saving.
 */

export type SensorType =
  | "soil"
  | "temp"
  | "humidity"
  | "soil_temp"
  | "air_temp"
  | "water_level"
  | "rainfall"
  | "other";

export interface ValidatedReading {
  sensorType: string;
  value: number | null;
  unit: string;
  status: "valid" | "invalid" | "missing";
  error?: string;
  /** Set when a unit conversion was applied, e.g. "converted from °F". */
  note?: string;
}

export const RANGES: Record<string, { min: number; max: number; unit: string }> = {
  soil: { min: 0, max: 100, unit: "%" },
  temp: { min: -50, max: 60, unit: "°C" },
  humidity: { min: 0, max: 100, unit: "%" },
  soil_temp: { min: -5, max: 60, unit: "°C" },
  air_temp: { min: -50, max: 60, unit: "°C" },
  water_level: { min: 0, max: 100, unit: "%" },
  rainfall: { min: 0, max: 500, unit: "mm" },
  other: { min: Number.NEGATIVE_INFINITY, max: Number.POSITIVE_INFINITY, unit: "" },
};

const TEMPERATURE_TYPES = new Set(["temp", "soil_temp", "air_temp"]);

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Convert a value to the standard unit for its sensor type. Returns null if the unit is unknown. */
export function convertToStandardUnit(
  sensorType: string,
  value: number,
  unit?: string | null,
): { value: number; note?: string } | null {
  const u = (unit ?? "").trim().toLowerCase().replace("°", "");
  if (!u) return { value };

  if (TEMPERATURE_TYPES.has(sensorType)) {
    if (u === "c" || u === "celsius") return { value };
    if (u === "f" || u === "fahrenheit") return { value: ((value - 32) * 5) / 9, note: "converted from °F" };
    if (u === "k" || u === "kelvin") return { value: value - 273.15, note: "converted from K" };
    return null;
  }
  if (sensorType === "rainfall") {
    if (u === "mm" || u === "millimetre" || u === "millimeter") return { value };
    if (u === "cm") return { value: value * 10, note: "converted from cm" };
    if (u === "in" || u === "inch" || u === "inches") return { value: value * 25.4, note: "converted from inches" };
    return null;
  }
  if (sensorType === "soil" || sensorType === "humidity" || sensorType === "water_level") {
    if (u === "%" || u === "percent" || u === "pct") return { value };
    if (u === "fraction") return { value: value * 100, note: "converted from fraction" };
    return null;
  }
  return { value };
}

export function validateAndNormalizeReading(
  sensorType: string,
  rawValue: unknown,
  unit?: string | null,
): ValidatedReading {
  const range = RANGES[sensorType] ?? RANGES.other;

  if (rawValue === undefined || rawValue === null || (typeof rawValue === "string" && rawValue.trim() === "")) {
    return {
      sensorType,
      value: null,
      unit: range.unit,
      status: "missing",
      error: `${sensorType} reading is missing`,
    };
  }

  const num = Number(rawValue);
  if (!Number.isFinite(num)) {
    return {
      sensorType,
      value: null,
      unit: range.unit,
      status: "invalid",
      error: `${sensorType} reading must be a number`,
    };
  }

  const converted = convertToStandardUnit(sensorType, num, unit);
  if (!converted) {
    return {
      sensorType,
      value: null,
      unit: range.unit,
      status: "invalid",
      error: `unit "${unit}" is not supported for ${sensorType}`,
    };
  }

  const value = sensorType === "other" ? round2(converted.value) : round1(converted.value);

  if (value < range.min || value > range.max) {
    return {
      sensorType,
      value,
      unit: range.unit,
      status: "invalid",
      error: `${sensorType} reading ${value}${range.unit} is out of range (${range.min} to ${range.max}${range.unit})`,
      note: converted.note,
    };
  }

  return { sensorType, value, unit: range.unit, status: "valid", note: converted.note };
}

export function validateSensorBatch(
  readings: Array<{ sensorId: string; sensorType: string; value: unknown }>,
): {
  valid: Array<{ sensorId: string; reading: ValidatedReading }>;
  invalid: Array<{ sensorId: string; reading: ValidatedReading }>;
} {
  const valid: Array<{ sensorId: string; reading: ValidatedReading }> = [];
  const invalid: Array<{ sensorId: string; reading: ValidatedReading }> = [];
  for (const r of readings) {
    const reading = validateAndNormalizeReading(r.sensorType, r.value);
    if (reading.status === "valid") valid.push({ sensorId: r.sensorId, reading });
    else invalid.push({ sensorId: r.sensorId, reading });
  }
  return { valid, invalid };
}

// ─────────────────────────────────────────────────────────────────────────────
// Multi-parameter record validation
// ─────────────────────────────────────────────────────────────────────────────

export const READING_SOURCES = ["manual", "iot_gateway_rest", "simulator", "seed"] as const;
export type ReadingSource = (typeof READING_SOURCES)[number];

/** A metric may be a plain number/string or { value, unit }. */
export type MetricInput = number | string | { value: unknown; unit?: string } | null | undefined;

export interface ReadingRecordInput {
  sensor_id?: unknown;
  soil_moisture?: MetricInput;
  soil_temperature?: MetricInput;
  air_temperature?: MetricInput;
  /** Older field name, treated as air temperature. */
  temperature?: MetricInput;
  humidity?: MetricInput;
  water_level?: MetricInput;
  rainfall?: MetricInput;
  recorded_at?: unknown;
  notes?: unknown;
}

const METRICS: Array<{ key: keyof ReadingRecordInput; type: SensorType; column: NormalizedColumn }> = [
  { key: "soil_moisture", type: "soil", column: "moisture" },
  { key: "soil_temperature", type: "soil_temp", column: "soil_temperature" },
  { key: "air_temperature", type: "air_temp", column: "air_temperature" },
  { key: "temperature", type: "air_temp", column: "air_temperature" },
  { key: "humidity", type: "humidity", column: "humidity" },
  { key: "water_level", type: "water_level", column: "water_level" },
  { key: "rainfall", type: "rainfall", column: "rainfall" },
];

export type NormalizedColumn =
  | "moisture"
  | "soil_temperature"
  | "air_temperature"
  | "humidity"
  | "water_level"
  | "rainfall";

export type NormalizedValues = Record<NormalizedColumn, number | null>;

export interface PreviousReading {
  moisture: number | null;
  recordedAt: Date;
}

export interface RecordValidation {
  /** "valid" when every supplied metric passed, otherwise "invalid". */
  status: "valid" | "invalid";
  /** "ok", "warning" (saved but suspicious) or "invalid". */
  qualityFlag: "ok" | "warning" | "invalid";
  recordedAt: string | null;
  normalized: NormalizedValues;
  metrics: Array<{ field: string } & ValidatedReading>;
  errors: string[];
  warnings: string[];
}

function splitMetric(input: MetricInput): { value: unknown; unit?: string } {
  if (input !== null && typeof input === "object") return { value: input.value, unit: input.unit };
  return { value: input };
}

const MAX_FUTURE_MS = 5 * 60 * 1000;
const MAX_AGE_MS = 5 * 365 * 24 * 60 * 60 * 1000;
const SPIKE_POINTS = 40;
const SPIKE_WINDOW_MS = 10 * 60 * 1000;

export function validateReadingRecord(
  input: ReadingRecordInput,
  ctx: { now?: Date; previous?: PreviousReading | null } = {},
): RecordValidation {
  const now = ctx.now ?? new Date();
  const errors: string[] = [];
  const warnings: string[] = [];
  const metrics: RecordValidation["metrics"] = [];
  const normalized: NormalizedValues = {
    moisture: null,
    soil_temperature: null,
    air_temperature: null,
    humidity: null,
    water_level: null,
    rainfall: null,
  };

  // Timestamp
  let recordedAt: Date | null = now;
  if (input.recorded_at !== undefined && input.recorded_at !== null && input.recorded_at !== "") {
    const d = new Date(String(input.recorded_at));
    if (Number.isNaN(d.getTime())) {
      errors.push("recorded_at is not a valid date");
      recordedAt = null;
    } else if (d.getTime() - now.getTime() > MAX_FUTURE_MS) {
      errors.push("recorded_at is in the future");
      recordedAt = null;
    } else if (now.getTime() - d.getTime() > MAX_AGE_MS) {
      errors.push("recorded_at is more than 5 years old");
      recordedAt = null;
    } else {
      recordedAt = d;
    }
  }

  // Metrics
  let supplied = 0;
  for (const m of METRICS) {
    const raw = input[m.key] as MetricInput;
    if (raw === undefined || raw === null || raw === "") continue;
    // "temperature" is only used when "air_temperature" was not sent.
    if (m.key === "temperature" && input.air_temperature !== undefined && input.air_temperature !== null) continue;
    supplied += 1;
    const { value, unit } = splitMetric(raw);
    const v = validateAndNormalizeReading(m.type, value, unit);
    metrics.push({ field: String(m.key), ...v });
    if (v.status === "valid") {
      normalized[m.column] = v.value;
      if (v.note) warnings.push(`${m.key}: ${v.note}`);
    } else {
      errors.push(v.error ?? `${m.key} is invalid`);
    }
  }
  if (supplied === 0) {
    errors.push("At least one measurement is required (soil_moisture, soil_temperature, air_temperature, humidity, water_level, rainfall)");
  }

  // Cross-checks (suspicious, but not impossible, so they only warn)
  const { moisture, soil_temperature: st, air_temperature: at, humidity: hum, rainfall } = normalized;
  if (rainfall !== null && rainfall > 0 && hum !== null && hum < 20) {
    warnings.push("Rain reported but humidity is below 20%. Check the sensors.");
  }
  if (st !== null && at !== null && Math.abs(st - at) > 25) {
    warnings.push("Soil and air temperature differ by more than 25°C. Check the sensors.");
  }
  if (moisture !== null && (moisture === 0 || moisture === 100)) {
    warnings.push(`Soil moisture is exactly ${moisture}%. The sensor may be disconnected or stuck.`);
  }
  const prev = ctx.previous;
  if (prev && prev.moisture !== null && moisture !== null && recordedAt) {
    const dt = Math.abs(recordedAt.getTime() - prev.recordedAt.getTime());
    if (dt <= SPIKE_WINDOW_MS && Math.abs(moisture - prev.moisture) > SPIKE_POINTS) {
      warnings.push(`Soil moisture jumped by more than ${SPIKE_POINTS} points within 10 minutes. Check the sensor.`);
    }
  }

  const status = errors.length === 0 ? "valid" : "invalid";
  const qualityFlag = errors.length > 0 ? "invalid" : warnings.length > 0 ? "warning" : "ok";
  return {
    status,
    qualityFlag,
    recordedAt: recordedAt ? recordedAt.toISOString() : null,
    normalized,
    metrics,
    errors,
    warnings,
  };
}
