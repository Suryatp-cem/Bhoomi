export type SensorType = "soil" | "temp" | "humidity" | "other";

export interface ValidatedReading {
  sensorType: string;
  value: number | null;
  unit: string;
  status: "valid" | "invalid" | "missing";
  error?: string;
}

const RANGES: Record<string, { min: number; max: number; unit: string }> = {
  soil: { min: 0, max: 100, unit: "%" },
  temp: { min: -50, max: 60, unit: "°C" },
  humidity: { min: 0, max: 100, unit: "%" },
  other: { min: Number.NEGATIVE_INFINITY, max: Number.POSITIVE_INFINITY, unit: "" },
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function validateAndNormalizeReading(
  sensorType: string,
  rawValue: unknown,
): ValidatedReading {
  const range = RANGES[sensorType] ?? RANGES.other;

  if (rawValue === undefined || rawValue === null || rawValue === "") {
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

  if (num < range.min || num > range.max) {
    return {
      sensorType,
      value: round2(num),
      unit: range.unit,
      status: "invalid",
      error: `${sensorType} reading ${num}${range.unit} is out of valid range (${range.min} to ${range.max}${range.unit})`,
    };
  }

  return {
    sensorType,
    value: round2(num),
    unit: range.unit,
    status: "valid",
  };
}

export function validateSensorBatch(
  readings: Array<{ sensorId: string; sensorType: string; value: unknown }>,
): { valid: Array<{ sensorId: string; reading: ValidatedReading }>; invalid: Array<{ sensorId: string; reading: ValidatedReading }> } {
  const valid: Array<{ sensorId: string; reading: ValidatedReading }> = [];
  const invalid: Array<{ sensorId: string; reading: ValidatedReading }> = [];

  for (const r of readings) {
    const reading = validateAndNormalizeReading(r.sensorType, r.value);
    if (reading.status === "valid") {
      valid.push({ sensorId: r.sensorId, reading });
    } else {
      invalid.push({ sensorId: r.sensorId, reading });
    }
  }

  return { valid, invalid };
}
