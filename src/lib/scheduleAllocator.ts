import { computeWaterBalance } from "@/lib/irrigationWaterSync";

export type AllocatedSlot = {
  id?: number;
  farm_record_id: number;
  farm_name: string | null;
  crop_name: string | null;
  growth_stage: string | null;
  scheduled_date: string;
  scheduled_time: string;
  end_time: string;
  duration_minutes: number;
  water_quantity_mm: number;
  water_quantity_litres: number;
  flow_rate_lpm: number | null;
  priority: string;
  status: string;
  reason: string;
  weather_consideration: string | null;
  pump_name: string | null;
  irrigation_method: string | null;
};

export type AllocateSessionsInput = {
  farmRecordId: number;
  farmName: string | null;
  cropName: string | null;
  growthStage: string | null;
  soilType: string | null;
  farmAreaSqm: number | null;
  irrigationMethod: string | null;
  pumpName: string | null;
  pumpFlowLpm: number | null;
  pumpingHoursPerDay: number | null;
  pumpStartMin: number | null;
  pumpEndMin: number | null;
  recommendedGrossLitres: number;
  usableWaterCapacity: number | null;
  optimizeDate: string;
  priority: string;
  forecastRain: number;
  weatherNoteOverride?: string | null;
  morningAlreadyCompletedToday?: boolean;
};

export type AllocateSessionsOutput = {
  slots: AllocatedSlot[];
  scheduledWaterLitres: number;
  waterDeficitLitres: number;
  remainingUsableWaterLitres: number | null;
  totalDurationMinutes: number;
  effectiveOperatingMinutes: number;
  pumpWindowLabel: string;
  missingFlowRate: boolean;
};

export function minutesToTime(m: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(m)));
  if (clamped === 1440) return "24:00";
  const h = Math.floor(clamped / 60);
  const min = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

export function resolveOperatingWindow(
  pumpStartMin: number | null,
  pumpEndMin: number | null,
  pumpingHoursPerDay: number | null,
): { dayMinStart: number; dayMaxEnd: number; effectiveOperatingMinutes: number; pumpWindowLabel: string } {
  if (pumpStartMin != null && pumpEndMin != null && pumpEndMin > pumpStartMin) {
    const clockSpan = pumpEndMin - pumpStartMin;
    const effectiveOperatingMinutes =
      pumpingHoursPerDay != null && pumpingHoursPerDay > 0
        ? Math.min(clockSpan, Math.round(pumpingHoursPerDay * 60))
        : clockSpan;
    return {
      dayMinStart: pumpStartMin,
      dayMaxEnd: pumpEndMin,
      effectiveOperatingMinutes,
      pumpWindowLabel: `${minutesToTime(pumpStartMin)}–${minutesToTime(pumpEndMin)}`,
    };
  }

  const effectiveOperatingMinutes =
    pumpingHoursPerDay != null && pumpingHoursPerDay > 0
      ? Math.min(1440, Math.round(pumpingHoursPerDay * 60))
      : 720;
  return {
    dayMinStart: 0,
    dayMaxEnd: 1440,
    effectiveOperatingMinutes,
    pumpWindowLabel:
      pumpingHoursPerDay != null && pumpingHoursPerDay > 0
        ? `${pumpingHoursPerDay}h/day flexible`
        : "06:00–18:00 (default 12h)",
  };
}

/**
 * Dynamically allocate scheduled water across suitable irrigation sessions
 * based on crop, growth stage, soil type, irrigation method, flow rate,
 * pumping window, and usable water capacity. Never uses fixed volume caps.
 */
export function allocateIrrigationSessions(input: AllocateSessionsInput): AllocateSessionsOutput {
  const {
    farmRecordId,
    farmName,
    cropName,
    growthStage,
    soilType,
    farmAreaSqm,
    irrigationMethod,
    pumpName,
    pumpFlowLpm,
    pumpingHoursPerDay,
    pumpStartMin,
    pumpEndMin,
    recommendedGrossLitres,
    usableWaterCapacity,
    optimizeDate,
    priority,
    forecastRain,
    weatherNoteOverride,
    morningAlreadyCompletedToday = false,
  } = input;

  const { dayMinStart, dayMaxEnd, effectiveOperatingMinutes, pumpWindowLabel } = resolveOperatingWindow(
    pumpStartMin,
    pumpEndMin,
    pumpingHoursPerDay,
  );

  const balance = computeWaterBalance(recommendedGrossLitres, usableWaterCapacity);
  const scheduledWaterLitres = parseFloat((balance.scheduledLitres ?? 0).toFixed(2));
  const waterDeficitLitres = parseFloat((balance.deficitLitres ?? 0).toFixed(2));
  const remainingUsableWaterLitres =
    balance.remainingWaterLitres != null ? parseFloat(balance.remainingWaterLitres.toFixed(2)) : null;

  if (scheduledWaterLitres <= 0) {
    return {
      slots: [],
      scheduledWaterLitres: 0,
      waterDeficitLitres,
      remainingUsableWaterLitres,
      totalDurationMinutes: 0,
      effectiveOperatingMinutes,
      pumpWindowLabel,
      missingFlowRate: false,
    };
  }

  if (!pumpFlowLpm || pumpFlowLpm <= 0) {
    return {
      slots: [],
      scheduledWaterLitres,
      waterDeficitLitres,
      remainingUsableWaterLitres,
      totalDurationMinutes: 0,
      effectiveOperatingMinutes,
      pumpWindowLabel,
      missingFlowRate: true,
    };
  }

  const sqm = farmAreaSqm != null && farmAreaSqm > 0 ? farmAreaSqm : 0;
  const totalDurationMinutes = Math.max(1, Math.min(effectiveOperatingMinutes, Math.ceil(scheduledWaterLitres / pumpFlowLpm)));
  const someRain = forecastRain >= 3;
  const weatherNote =
    weatherNoteOverride ??
    (someRain
      ? `Expected rain (${forecastRain} mm) adjusted schedule; verify actual rain.`
      : null);

  const isSandy = /sand/i.test(soilType ?? "");
  const isSprinkler = /sprinkler/i.test(irrigationMethod ?? "");

  // Split into Morning & Evening sessions whenever at least 50 L is scheduled
  // (e.g., 200 L -> 100 L morning + 100 L evening; 2,000 L -> 1,000 L + 1,000 L),
  // unless morning was already completed today or pump window only allows 1 minute.
  const canSplit = !morningAlreadyCompletedToday && effectiveOperatingMinutes >= 2 && totalDurationMinutes >= 2;
  const shouldSplit = canSplit && scheduledWaterLitres >= 50;

  const slots: AllocatedSlot[] = [];

  if (shouldSplit) {
    const morningShare = isSandy && isSprinkler ? 0.55 : 0.5;
    const morningWater = parseFloat((scheduledWaterLitres * morningShare).toFixed(2));
    const eveningWater = parseFloat((scheduledWaterLitres - morningWater).toFixed(2));

    let morningDur = Math.max(1, Math.round(morningWater / pumpFlowLpm));
    let eveningDur = Math.max(1, Math.round(eveningWater / pumpFlowLpm));
    if (morningDur + eveningDur > effectiveOperatingMinutes) {
      if (morningDur >= effectiveOperatingMinutes) {
        morningDur = Math.max(1, effectiveOperatingMinutes - 1);
      }
      eveningDur = Math.max(1, effectiveOperatingMinutes - morningDur);
    }

    const prefEvening = Math.max(dayMinStart, 960); // 16:00
    let eveningStart = prefEvening + eveningDur <= dayMaxEnd ? prefEvening : Math.max(dayMinStart, dayMaxEnd - eveningDur);

    const prefMorning = Math.max(dayMinStart, 360); // 06:00
    let morningStart = prefMorning;
    if (morningStart + morningDur > eveningStart) {
      const desiredBreak = eveningStart - dayMinStart >= morningDur + 30 ? 30 : 0;
      morningStart = Math.max(dayMinStart, eveningStart - desiredBreak - morningDur);
    }
    if (morningStart + morningDur > eveningStart) {
      morningStart = dayMinStart;
      eveningStart = Math.min(dayMaxEnd - eveningDur, morningStart + morningDur);
    }

    slots.push({
      farm_record_id: farmRecordId,
      farm_name: farmName,
      crop_name: cropName,
      growth_stage: growthStage,
      scheduled_date: optimizeDate,
      scheduled_time: minutesToTime(morningStart),
      end_time: minutesToTime(morningStart + morningDur),
      duration_minutes: morningDur,
      water_quantity_mm: sqm > 0 ? parseFloat((morningWater / sqm).toFixed(2)) : 0,
      water_quantity_litres: morningWater,
      flow_rate_lpm: pumpFlowLpm,
      priority,
      status: "scheduled",
      reason: "Cool morning session — low evaporation",
      weather_consideration: weatherNote,
      pump_name: pumpName,
      irrigation_method: irrigationMethod,
    });

    slots.push({
      farm_record_id: farmRecordId,
      farm_name: farmName,
      crop_name: cropName,
      growth_stage: growthStage,
      scheduled_date: optimizeDate,
      scheduled_time: minutesToTime(eveningStart),
      end_time: minutesToTime(eveningStart + eveningDur),
      duration_minutes: eveningDur,
      water_quantity_mm: sqm > 0 ? parseFloat((eveningWater / sqm).toFixed(2)) : 0,
      water_quantity_litres: eveningWater,
      flow_rate_lpm: pumpFlowLpm,
      priority,
      status: "scheduled",
      reason: "Evening session — reduces heat stress",
      weather_consideration: weatherNote,
      pump_name: pumpName,
      irrigation_method: irrigationMethod,
    });
  } else {
    const dur = totalDurationMinutes;
    const targetStart = morningAlreadyCompletedToday ? 960 : 360;
    const start = Math.max(dayMinStart, Math.min(targetStart, dayMaxEnd - dur));
    slots.push({
      farm_record_id: farmRecordId,
      farm_name: farmName,
      crop_name: cropName,
      growth_stage: growthStage,
      scheduled_date: optimizeDate,
      scheduled_time: minutesToTime(start),
      end_time: minutesToTime(start + dur),
      duration_minutes: dur,
      water_quantity_mm: sqm > 0 ? parseFloat((scheduledWaterLitres / sqm).toFixed(2)) : 0,
      water_quantity_litres: scheduledWaterLitres,
      flow_rate_lpm: pumpFlowLpm,
      priority,
      status: "scheduled",
      reason: morningAlreadyCompletedToday
        ? "Evening session — remaining daily water"
        : "Morning session — optimal root uptake",
      weather_consideration: weatherNote,
      pump_name: pumpName,
      irrigation_method: irrigationMethod,
    });
  }

  const totalDur = slots.reduce((sum, s) => sum + s.duration_minutes, 0);
  return {
    slots,
    scheduledWaterLitres,
    waterDeficitLitres,
    remainingUsableWaterLitres,
    totalDurationMinutes: totalDur,
    effectiveOperatingMinutes,
    pumpWindowLabel,
    missingFlowRate: false,
  };
}
