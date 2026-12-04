/** Return YYYY-MM-DD in local timezone (avoids UTC date shifts). */
export function localDateYmd(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export type WaterCapacityInputs = {
  availableWaterQty?: number | null;
  tankWaterLevel?: number | null;
  dailyWaterSupplyL?: number | null;
  dailyWaterLimitL?: number | null;
  maxDailyPumpingL?: number | null;
  waterStorageCapacity?: number | null;
};

/**
 * Compute usable daily water capacity from source, tank, daily supply, and
 * pump delivery constraints. Storage capacity is never treated as available water.
 */
export function computeUsableWaterCapacity(inputs: WaterCapacityInputs): number | null {
  const candidates = [
    inputs.availableWaterQty,
    inputs.tankWaterLevel,
    inputs.dailyWaterSupplyL,
    inputs.dailyWaterLimitL,
    inputs.maxDailyPumpingL,
  ].filter((v): v is number => v != null && Number.isFinite(v) && v >= 0);

  if (candidates.length === 0) return null;
  return Math.min(...candidates);
}

/**
 * Compute consistent water balance figures:
 *   scheduled = min(recommended, usableCapacity)
 *   deficit   = max(0, recommended - scheduled)
 *   remaining = max(0, usableCapacity - scheduled)
 */
export function computeWaterBalance(
  recommendedLitres: number | null,
  usableWaterCapacity: number | null,
): {
  scheduledLitres: number | null;
  deficitLitres: number | null;
  remainingWaterLitres: number | null;
} {
  if (recommendedLitres == null || !Number.isFinite(recommendedLitres) || recommendedLitres <= 0) {
    return {
      scheduledLitres: 0,
      deficitLitres: 0,
      remainingWaterLitres: usableWaterCapacity != null ? Math.max(0, usableWaterCapacity) : null,
    };
  }
  if (usableWaterCapacity == null) {
    return {
      scheduledLitres: recommendedLitres,
      deficitLitres: 0,
      remainingWaterLitres: null,
    };
  }
  const usable = Math.max(0, usableWaterCapacity);
  const scheduled = Math.min(recommendedLitres, usable);
  const deficit = Math.max(0, recommendedLitres - scheduled);
  const remaining = Math.max(0, usable - scheduled);
  return {
    scheduledLitres: scheduled,
    deficitLitres: deficit,
    remainingWaterLitres: remaining,
  };
}
