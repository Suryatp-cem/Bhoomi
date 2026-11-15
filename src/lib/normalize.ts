export interface NormalizeResult {
  value: number | null;
  status: "valid" | "invalid" | "missing";
  unit: string;
  error?: string;
}

const RANGES: Record<string, { min: number; max: number; unit: string }> = {
  soil: { min: 0, max: 100, unit: "%" },
  temp: { min: -50, max: 60, unit: "°C" },
  humidity: { min: 0, max: 100, unit: "%" },
};

export function normalizeReading(value: string | number, sensorType: string): NormalizeResult {
  const num = Number(value);
  const range = RANGES[sensorType] ?? { min: 0, max: 100, unit: "" };

  if (!Number.isFinite(num)) {
    return { value: null, status: "invalid", unit: range.unit, error: "not a number" };
  }
  if (num < range.min || num > range.max) {
    return {
      value: Math.round(num * 100) / 100,
      status: "invalid",
      unit: range.unit,
      error: `out of range (${range.min}-${range.max}${range.unit})`,
    };
  }
  return { value: Math.round(num * 100) / 100, status: "valid", unit: range.unit };
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function isWithinRange(value: number, min: number, max: number): boolean {
  return value >= min && value <= max;
}
