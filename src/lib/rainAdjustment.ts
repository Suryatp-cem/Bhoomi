export type RainAdjustmentAction = "postpone" | "reduce" | "maintain";

export interface RainAdjustmentDecision {
  action: RainAdjustmentAction;
  forecastAvailable: boolean;
  forecastRainMm: number;
  effectiveForecastRainMm: number;
  adjustedGrossLitres: number;
  postponeDate: string | null;
  explanation: string;
  forecastCaveat: string;
}

export function effectiveForecastRainfallMm(pMm: number): number {
  if (!Number.isFinite(pMm) || pMm <= 0) return 0;
  // Conservative effective rainfall credit for forecast rain (capped at 75% of forecast above 2 mm)
  if (pMm < 2) return 0;
  const raw = pMm <= 70 ? 0.6 * pMm : 0.8 * pMm - 14;
  return parseFloat(Math.max(0, Math.min(pMm * 0.75, raw)).toFixed(2));
}

/**
 * Evaluate expected forecast rainfall before generating or adjusting an irrigation schedule.
 * Never assumes forecast rainfall has already occurred.
 */
export function evaluateRainAdjustment(params: {
  forecastAvailable: boolean;
  forecastRainMm: number;
  baseGrossLitres: number;
  farmAreaSqm: number | null;
  efficiency: number;
  optimizeDate: string;
  postponeDate: string;
}): RainAdjustmentDecision {
  const {
    forecastAvailable,
    forecastRainMm,
    baseGrossLitres,
    farmAreaSqm,
    efficiency,
    optimizeDate,
    postponeDate,
  } = params;

  const rainMm = Number.isFinite(forecastRainMm) ? Math.max(0, parseFloat(forecastRainMm.toFixed(1))) : 0;
  const effRainMm = effectiveForecastRainfallMm(rainMm);
  const eff = efficiency > 0 && efficiency <= 1 ? efficiency : 0.85;
  const forecastCaveat =
    "Forecast rainfall is only a weather prediction and has NOT occurred yet. Verify actual rain and soil moisture before skipping irrigation permanently.";

  if (!forecastAvailable) {
    return {
      action: "maintain",
      forecastAvailable: false,
      forecastRainMm: 0,
      effectiveForecastRainMm: 0,
      adjustedGrossLitres: baseGrossLitres,
      postponeDate: null,
      explanation: `Weather forecast is currently unavailable for ${optimizeDate}; full required irrigation (${Math.round(baseGrossLitres).toLocaleString("en-IN")} L) is maintained.`,
      forecastCaveat,
    };
  }

  const rainReductionGrossLitres =
    farmAreaSqm && farmAreaSqm > 0 && effRainMm > 0 ? (effRainMm * farmAreaSqm) / eff : 0;

  if (rainMm >= 10 || (baseGrossLitres > 0 && rainReductionGrossLitres >= baseGrossLitres * 0.85)) {
    return {
      action: "postpone",
      forecastAvailable: true,
      forecastRainMm: rainMm,
      effectiveForecastRainMm: effRainMm,
      adjustedGrossLitres: 0,
      postponeDate,
      explanation: `Sufficient rainfall (${rainMm} mm, ~${effRainMm} mm effective) is forecast on ${optimizeDate}. Suggest postponing irrigation to ${postponeDate} to prevent over-watering and save water.`,
      forecastCaveat,
    };
  }

  if (rainMm >= 3 && effRainMm > 0 && baseGrossLitres > 0) {
    // Apply conservative 60% of forecast rain credit so crops are never underwatered if rain underperforms
    const conservativeReduction = rainReductionGrossLitres * 0.6;
    const reducedGross = Math.max(50, Math.round(baseGrossLitres - conservativeReduction));
    if (reducedGross < baseGrossLitres) {
      return {
        action: "reduce",
        forecastAvailable: true,
        forecastRainMm: rainMm,
        effectiveForecastRainMm: effRainMm,
        adjustedGrossLitres: reducedGross,
        postponeDate: null,
        explanation: `Moderate rainfall (${rainMm} mm) is forecast on ${optimizeDate}, which is insufficient for full crop needs. Scheduled water was reduced from ${Math.round(baseGrossLitres).toLocaleString("en-IN")} L to ${reducedGross.toLocaleString("en-IN")} L rather than skipped.`,
        forecastCaveat,
      };
    }
  }

  return {
    action: "maintain",
    forecastAvailable: true,
    forecastRainMm: rainMm,
    effectiveForecastRainMm: effRainMm,
    adjustedGrossLitres: baseGrossLitres,
    postponeDate: null,
    explanation:
      rainMm > 0
        ? `Expected rainfall (${rainMm} mm) on ${optimizeDate} is insufficient to meet crop water demand. Full irrigation requirement (${Math.round(baseGrossLitres).toLocaleString("en-IN")} L) is maintained.`
        : `No significant rainfall (0 mm) is forecast on ${optimizeDate}. Full irrigation schedule is maintained.`,
    forecastCaveat,
  };
}
