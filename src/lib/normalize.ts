/**
 * Compatibility wrapper. The rules live in sensorValidation.ts so that there is
 * only one range table and one set of conversions.
 */
import { validateAndNormalizeReading, type ValidatedReading } from "@/lib/sensorValidation";

export interface NormalizeResult {
  value: number | null;
  status: "valid" | "invalid" | "missing";
  unit: string;
  error?: string;
}

export function normalizeReading(value: string | number, sensorType: string): NormalizeResult {
  const r: ValidatedReading = validateAndNormalizeReading(sensorType, value);
  // The older API had only "valid" and "invalid", so a missing value counts as invalid here.
  return { value: r.value, status: r.status === "valid" ? "valid" : "invalid", unit: r.unit, error: r.error };
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function isWithinRange(value: number, min: number, max: number): boolean {
  return value >= min && value <= max;
}
