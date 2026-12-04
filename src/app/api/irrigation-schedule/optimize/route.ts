/**
 * /api/irrigation-schedule/optimize
 *
 * Farm-specific Irrigation Schedule Optimizer.
 *
 * Generates time-slotted irrigation plans for the selected farm only.
 * Never mixes schedules between farms.
 *
 * Optimization logic:
 *   - Accepts farm_record_id to target a single farm.
 *   - Calculates required irrigation quantity (from current assessment or latest DB prediction).
 *   - Computes usable daily water capacity from source, tank, daily supply, and pump capacity.
 *   - Allocates scheduled water = min(recommended, usableCapacity) across suitable sessions.
 *   - Calculates actual pumping duration: Duration (min) = Water (L) / Flow Rate (L/min).
 *   - Checks forecast rainfall and postpones when heavy rain is expected.
 *   - Prevents duplicate schedules for the same farm and date.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { getWeatherForecast, geocodeLocation, isWeatherConfigured } from "@/lib/weather";
import { computeUsableWaterCapacity, localDateYmd } from "@/lib/irrigationWaterSync";
import { allocateIrrigationSessions, resolveOperatingWindow, type AllocatedSlot } from "@/lib/scheduleAllocator";
import { evaluateRainAdjustment } from "@/lib/rainAdjustment";

const ACRE_TO_SQM = 4046.86;
const CENT_TO_SQM = 40.4686;

type FarmRecord = {
  id: number;
  farm_id: number;
  farm_name: string | null;
  crop_name: string | null;
  location: string | null;
  planting_date: string | null;
  growth_stage: string | null;
  soil_type: string | null;
  farm_area: string | null;
  area_unit: string | null;
};

type InfraRow = {
  id: number;
  farmer_id: number;
  farm_id: number | null;
  pump_name: string | null;
  pump_flow_rate_lps: number | null;
  pump_operating_start_time: string | null;
  pump_operating_end_time: string | null;
  daily_water_limit_litres: number | null;
  shared_pump: boolean;
  irrigation_method: string | null;
  irrigation_efficiency: number | null;
  water_source: string | null;
  available_water_qty: number | null;
  water_storage_capacity: number | null;
  tank_water_level: number | null;
  daily_water_supply_l: number | null;
  water_flow_rate_lpm: number | null;
  available_pumping_hours_per_day: number | null;
  water_application_rate_mm_h: number | null;
  pump_capacity_hp: number | null;
};

function addDaysLocal(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + n);
  return localDateYmd(dt);
}

function effectiveRainfall(pMm: number): number {
  if (!Number.isFinite(pMm) || pMm <= 0) return 0;
  const pe = pMm <= 70 ? 0.6 * pMm - 10 : 0.8 * pMm - 24;
  return Math.max(0, Math.min(pMm, pe));
}

function timeToMinutes(t: string | null): number | null {
  if (!t) return null;
  const m = t.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

function areaToSqm(area: number | null, unit: string | null): number | null {
  if (!area || area <= 0) return null;
  const u = (unit || "acres").toLowerCase();
  if (u === "hectare" || u === "hectares") return area * 10000;
  if (u === "sqm" || u === "m2" || u === "square meter") return area;
  if (u === "cents" || u === "cent") return area * CENT_TO_SQM;
  if (u === "acres" || u === "acre") return area * ACRE_TO_SQM;
  return area;
}

function sqmToLitres(sqm: number, mm: number): number {
  return sqm * mm; // 1 mm over 1 m² = 1 litre
}

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const farmRecordId = body.farm_record_id != null ? Number(body.farm_record_id) : null;
    const optimizeDate =
      typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
        ? body.date
        : localDateYmd(new Date());

    // ── Load the selected farm record only ─────────────────────────────────────
    const record = await queryOne<FarmRecord>(
      `SELECT id, farm_id, farm_name, crop_name, location, planting_date, growth_stage,
              soil_type, farm_area, area_unit
         FROM crop_history WHERE id=$1 AND farm_id=$2`,
      [farmRecordId, farmer.farmerId],
    );
    if (!record) {
      return NextResponse.json({ ok: false, error: "Selected farm record not found." }, { status: 404 });
    }

    // ── Load irrigation infrastructure strictly for this farm_record_id ──────
    const infra = await queryOne<InfraRow>(
      `SELECT * FROM irrigation_infrastructure
        WHERE farm_id=$1 AND farm_record_id=$2
        ORDER BY updated_at DESC, id DESC LIMIT 1`,
      [record.farm_id, record.id],
    ).catch(() => null);

    const waterOverride = (body.water && typeof body.water === "object" ? body.water : {}) as Record<string, unknown>;
    const pickNum = (overrideVal: unknown, dbVal: number | null | undefined): number | null => {
      if (overrideVal !== undefined && overrideVal !== null && overrideVal !== "") {
        const n = Number(overrideVal);
        if (Number.isFinite(n)) return n;
      }
      return dbVal != null && Number.isFinite(Number(dbVal)) ? Number(dbVal) : null;
    };

    const sharedPump = infra?.shared_pump ?? false;
    const farmAreaSqm = areaToSqm(record.farm_area != null ? Number(record.farm_area) : null, record.area_unit);
    const appRateMmH = pickNum(waterOverride.water_application_rate_mm_h, infra?.water_application_rate_mm_h);
    const derivedFlowFromAppRate =
      appRateMmH != null && appRateMmH > 0 && farmAreaSqm != null && farmAreaSqm > 0
        ? parseFloat(((appRateMmH * farmAreaSqm) / 60).toFixed(2))
        : null;
    const overrideFlowLpm = pickNum(waterOverride.water_flow_rate_lpm, infra?.water_flow_rate_lpm);
    const pumpFlowLpm =
      overrideFlowLpm != null && overrideFlowLpm > 0
        ? overrideFlowLpm
        : infra?.pump_flow_rate_lps != null && Number(infra.pump_flow_rate_lps) > 0
          ? Number(infra.pump_flow_rate_lps) * 60
          : derivedFlowFromAppRate;

    const dailyLimitLitres = infra?.daily_water_limit_litres != null ? Number(infra.daily_water_limit_litres) : null;
    const dailySupplyLitres = pickNum(waterOverride.daily_water_supply_l, infra?.daily_water_supply_l);
    const tankWaterLevelL = pickNum(waterOverride.tank_water_level, infra?.tank_water_level);
    const waterStorageCapL = pickNum(waterOverride.water_storage_capacity, infra?.water_storage_capacity);
    const pumpStartMin = timeToMinutes(infra?.pump_operating_start_time ?? null);
    const pumpEndMin = timeToMinutes(infra?.pump_operating_end_time ?? null);
    const irrigationMethod =
      typeof waterOverride.irrigation_system_type === "string" && waterOverride.irrigation_system_type.trim()
        ? waterOverride.irrigation_system_type.trim()
        : infra?.irrigation_method ?? null;
    const rawEff = pickNum(waterOverride.irrigation_efficiency, infra?.irrigation_efficiency);
    const irrigationEfficiency = rawEff != null && rawEff > 0 ? (rawEff > 1 ? rawEff / 100 : rawEff) : null;
    const availableWaterQtyRaw = pickNum(waterOverride.available_water_qty, infra?.available_water_qty);
    const pumpingHoursPerDay = pickNum(waterOverride.available_pumping_hours_per_day, infra?.available_pumping_hours_per_day);

    const { effectiveOperatingMinutes, pumpWindowLabel } = resolveOperatingWindow(
      pumpStartMin,
      pumpEndMin,
      pumpingHoursPerDay,
    );

    const maxDailyPumpL =
      pumpFlowLpm != null && pumpFlowLpm > 0 && effectiveOperatingMinutes > 0
        ? Math.round(pumpFlowLpm * effectiveOperatingMinutes)
        : null;

    const usableWaterCapacity = computeUsableWaterCapacity({
      availableWaterQty: availableWaterQtyRaw,
      tankWaterLevel: tankWaterLevelL,
      dailyWaterSupplyL: dailySupplyLitres,
      dailyWaterLimitL: dailyLimitLitres,
      maxDailyPumpingL: maxDailyPumpL,
      waterStorageCapacity: waterStorageCapL,
    });

    // ── Determine water need from current assessment or latest DB prediction ──
    const assessmentBody = (body.assessment && typeof body.assessment === "object" ? body.assessment : null) as {
      decision?: string;
      priority?: string;
      summary?: string;
      ml?: { ok?: boolean; irrigation_required?: boolean | null; irrigation_amount_mm?: number | null; water_litres?: number | null };
      fao?: { available?: boolean; gross_irrigation_mm?: number | null; gross_litres?: number | null };
      water?: { recommended_mm?: number | null; recommended_litres?: number | null };
    } | null;

    let needMm = 0;
    let needLitres = 0;
    let assessmentProvidedGross = false;
    let irrigationRequired = false;
    let reason = "No irrigation data available for this farm.";
    let priority = "none";
    const missingInfo: string[] = [];

    if (assessmentBody && assessmentBody.decision) {
      if (["no_action", "excess_moisture", "insufficient_data"].includes(assessmentBody.decision)) {
        irrigationRequired = false;
        priority = "none";
        reason = assessmentBody.summary || "Current assessment indicates irrigation is not required.";
      } else if (assessmentBody.water?.recommended_litres != null && assessmentBody.water.recommended_litres > 0) {
        needMm = Number(assessmentBody.water.recommended_mm ?? 0);
        needLitres = Number(assessmentBody.water.recommended_litres);
        assessmentProvidedGross = true;
        irrigationRequired = true;
        priority = assessmentBody.priority || (needMm > 10 ? "high" : needMm > 5 ? "moderate" : "low");
        reason = "Assessment indicates irrigation is required.";
      } else if (assessmentBody.ml?.irrigation_required === true && assessmentBody.ml.irrigation_amount_mm != null) {
        needMm = Number(assessmentBody.ml.irrigation_amount_mm);
        needLitres =
          assessmentBody.ml.water_litres != null
            ? Number(assessmentBody.ml.water_litres)
            : farmAreaSqm
              ? sqmToLitres(farmAreaSqm, needMm)
              : 0;
        irrigationRequired = true;
        priority = assessmentBody.priority || (needMm > 10 ? "high" : needMm > 5 ? "moderate" : "low");
        reason = "Assessment indicates irrigation is required.";
      } else if (
        assessmentBody.fao?.available &&
        assessmentBody.fao.gross_irrigation_mm != null &&
        assessmentBody.fao.gross_irrigation_mm > 0
      ) {
        needMm = Number(assessmentBody.fao.gross_irrigation_mm);
        needLitres =
          assessmentBody.fao.gross_litres != null
            ? Number(assessmentBody.fao.gross_litres)
            : farmAreaSqm
              ? sqmToLitres(farmAreaSqm, needMm)
              : 0;
        assessmentProvidedGross = true;
        irrigationRequired = true;
        priority = assessmentBody.priority || "moderate";
        reason = "FAO-56 assessment indicates irrigation is required.";
      } else {
        missingInfo.push("irrigation assessment");
      }
    } else {
      const latestPred = await queryOne<{
        irrigation_needed: boolean | null;
        irrigation_amount_mm: number | null;
        irrigation_probability: number | null;
        water_litres: number | null;
        created_at: string;
      }>(
        `SELECT irrigation_needed, irrigation_amount_mm, irrigation_probability,
                water_litres, created_at
           FROM ml_prediction_history
          WHERE farm_record_id=$1
          ORDER BY created_at DESC LIMIT 1`,
        [record.id],
      );

      if (latestPred && latestPred.irrigation_needed === true && latestPred.irrigation_amount_mm != null) {
        needMm = Number(latestPred.irrigation_amount_mm);
        needLitres =
          latestPred.water_litres != null
            ? Number(latestPred.water_litres)
            : farmAreaSqm
              ? sqmToLitres(farmAreaSqm, needMm)
              : 0;
        irrigationRequired = true;
        priority = needMm > 10 ? "high" : needMm > 5 ? "moderate" : "low";
        reason = "Assessment indicates irrigation is required.";
      } else if (latestPred && latestPred.irrigation_needed === false) {
        irrigationRequired = false;
        priority = "none";
        reason = "Assessment indicates irrigation is not required at this time.";
      } else {
        missingInfo.push("irrigation assessment");
      }
    }

    // ── Weather / rainfall forecast ────────────────────────────────────────────
    let forecastRain = 0;
    let forecastAvailable = false;
    if (isWeatherConfigured() && record.location) {
      try {
        const g = await geocodeLocation(record.location);
        if (g) {
          const fc = await getWeatherForecast(g.lat, g.lon);
          const list = fc.list ?? [];
          if (list.length > 0) forecastAvailable = true;
          for (const slot of list) {
            const date = localDateYmd(new Date(slot.dtTxt));
            if (date === optimizeDate) {
              forecastRain += slot.rainMm ?? 0;
            }
          }
        }
      } catch {
        /* weather unavailable — proceed without forecast */
      }
    }

    // Fallback to assessment-supplied forecast rainfall when provider call didn't return data
    const assessForecastRain = (body.assessment as { ml?: { features_used?: { forecast_rainfall_mm?: number | null } } } | null)?.ml?.features_used?.forecast_rainfall_mm;
    if (!forecastAvailable && assessForecastRain != null && Number.isFinite(Number(assessForecastRain))) {
      forecastAvailable = true;
      forecastRain = Math.max(0, Number(assessForecastRain));
    }

    // Also include farmer-configured or default efficiency for rain calculation
    const eff = irrigationEfficiency != null && irrigationEfficiency > 0 ? irrigationEfficiency : 0.85;
    const baseGrossLitres = assessmentProvidedGross
      ? needLitres
      : (() => {
          const baseLitres = farmAreaSqm ? sqmToLitres(farmAreaSqm, needMm) : needLitres;
          return baseLitres / eff;
        })();

    const postponeDate = addDaysLocal(optimizeDate, 2);
    const rainAdj = evaluateRainAdjustment({
      forecastAvailable,
      forecastRainMm: forecastRain,
      baseGrossLitres,
      farmAreaSqm,
      efficiency: eff,
      optimizeDate,
      postponeDate,
    });

    const farmerId = farmer.farmerId;
    const recordId = record.id;

    async function persistScheduleRun(payload: {
      summary: string;
      dailyFrequency: number;
      totalWaterLitres: number;
      totalDurationMinutes: number;
      recommendedWaterLitres: number | null;
      remainingWaterLitres: number | null;
      waterDeficitLitres: number | null;
      constraints: Record<string, unknown>;
    }) {
      await query(
        `INSERT INTO irrigation_schedule_runs (
           farmer_id, farm_record_id, optimize_date, summary, daily_frequency,
           total_water_litres, total_duration_minutes, recommended_water_litres,
           water_available_litres, remaining_water_litres, water_deficit_litres,
           rain_action, forecast_rain_mm, effective_rain_mm, rain_explanation,
           irrigation_method, flow_rate_lpm, constraints, created_at, updated_at
         ) VALUES ($1,$2,$3::date,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,NOW(),NOW())
         ON CONFLICT (farmer_id, farm_record_id, optimize_date)
         DO UPDATE SET
           summary=EXCLUDED.summary,
           daily_frequency=EXCLUDED.daily_frequency,
           total_water_litres=EXCLUDED.total_water_litres,
           total_duration_minutes=EXCLUDED.total_duration_minutes,
           recommended_water_litres=EXCLUDED.recommended_water_litres,
           water_available_litres=EXCLUDED.water_available_litres,
           remaining_water_litres=EXCLUDED.remaining_water_litres,
           water_deficit_litres=EXCLUDED.water_deficit_litres,
           rain_action=EXCLUDED.rain_action,
           forecast_rain_mm=EXCLUDED.forecast_rain_mm,
           effective_rain_mm=EXCLUDED.effective_rain_mm,
           rain_explanation=EXCLUDED.rain_explanation,
           irrigation_method=EXCLUDED.irrigation_method,
           flow_rate_lpm=EXCLUDED.flow_rate_lpm,
           constraints=EXCLUDED.constraints,
           updated_at=NOW()`,
        [
          farmerId,
          recordId,
          optimizeDate,
          payload.summary,
          payload.dailyFrequency,
          payload.totalWaterLitres,
          payload.totalDurationMinutes,
          payload.recommendedWaterLitres,
          usableWaterCapacity,
          payload.remainingWaterLitres,
          payload.waterDeficitLitres,
          rainAdj.action,
          rainAdj.forecastRainMm,
          rainAdj.effectiveForecastRainMm,
          `${rainAdj.explanation} ${rainAdj.forecastCaveat}`,
          irrigationMethod,
          pumpFlowLpm,
          JSON.stringify(payload.constraints),
        ],
      ).catch(() => null);
    }

    // ── If no irrigation required (avoid generating unnecessary sessions) ─────
    if (!irrigationRequired || needMm <= 0) {
      await query(
        `DELETE FROM irrigation_schedules
          WHERE farmer_id=$1 AND farm_record_id=$2 AND scheduled_date=$3::date
            AND status IN ('pending','suggested','scheduled','confirmed','overdue')`,
        [farmer.farmerId, record.id, optimizeDate],
      ).catch(() => null);
      const noActionConstraints = {
        sharedPump,
        pump_flow_rate_lpm: pumpFlowLpm,
        pump_operating_window: pumpWindowLabel,
        daily_water_limit_litres: dailyLimitLitres ?? null,
        actual_available_water_litres: usableWaterCapacity ?? null,
        irrigationMethod,
        irrigationEfficiency,
        forecast_available: rainAdj.forecastAvailable,
        forecast_rain_mm: rainAdj.forecastRainMm,
        irrigation_not_required: true,
        reason,
      };
      const noActionSummary = reason || "No irrigation required today.";
      await persistScheduleRun({
        summary: noActionSummary,
        dailyFrequency: 0,
        totalWaterLitres: 0,
        totalDurationMinutes: 0,
        recommendedWaterLitres: 0,
        remainingWaterLitres: usableWaterCapacity,
        waterDeficitLitres: 0,
        constraints: noActionConstraints,
      });
      return NextResponse.json({
        ok: true,
        farm_record_id: record.id,
        optimize_date: optimizeDate,
        lookahead_days: 1,
        slots: [],
        count: 0,
        summary: noActionSummary,
        daily_frequency: 0,
        total_water_litres: 0,
        total_duration_minutes: 0,
        recommended_water_litres: 0,
        water_available_litres: usableWaterCapacity,
        remaining_water_litres: usableWaterCapacity,
        water_deficit_litres: 0,
        irrigation_method: irrigationMethod,
        flow_rate_lpm: pumpFlowLpm,
        rain_adjustment: rainAdj,
        constraints: noActionConstraints,
      });
    }

    // ── If sufficient rainfall is expected, postpone & clear stale auto-slots ─
    if (rainAdj.action === "postpone") {
      await query(
        `DELETE FROM irrigation_schedules
          WHERE farmer_id=$1 AND farm_record_id=$2 AND scheduled_date=$3::date
            AND status IN ('pending','suggested','scheduled','confirmed','overdue')`,
        [farmer.farmerId, record.id, optimizeDate],
      ).catch(() => null);
      const postponeConstraints = {
        sharedPump,
        pump_flow_rate_lpm: pumpFlowLpm,
        pump_operating_window: pumpWindowLabel,
        daily_water_limit_litres: dailyLimitLitres ?? null,
        actual_available_water_litres: usableWaterCapacity ?? null,
        irrigationMethod,
        irrigationEfficiency,
        forecast_available: rainAdj.forecastAvailable,
        forecast_rain_mm: rainAdj.forecastRainMm,
        heavy_rain_postponed: true,
      };
      await persistScheduleRun({
        summary: `${rainAdj.explanation} ${rainAdj.forecastCaveat}`,
        dailyFrequency: 0,
        totalWaterLitres: 0,
        totalDurationMinutes: 0,
        recommendedWaterLitres: parseFloat(baseGrossLitres.toFixed(2)),
        remainingWaterLitres: usableWaterCapacity,
        waterDeficitLitres: 0,
        constraints: postponeConstraints,
      });
      return NextResponse.json({
        ok: true,
        farm_record_id: record.id,
        optimize_date: postponeDate,
        lookahead_days: 1,
        slots: [],
        count: 0,
        summary: rainAdj.explanation,
        daily_frequency: 0,
        total_water_litres: 0,
        total_duration_minutes: 0,
        recommended_water_litres: parseFloat(baseGrossLitres.toFixed(2)),
        water_available_litres: usableWaterCapacity,
        remaining_water_litres: usableWaterCapacity,
        water_deficit_litres: 0,
        irrigation_method: irrigationMethod,
        flow_rate_lpm: pumpFlowLpm,
        rain_adjustment: rainAdj,
        constraints: postponeConstraints,
      });
    }

    // ── Recommended gross water (after rain-aware adjustment if moderate rain) ─
    const recommendedGrossLitres = rainAdj.adjustedGrossLitres;

    // Check if morning session is already completed today so we don't duplicate it
    const completedTodayRows = await query<{ scheduled_time: string | null }>(
      `SELECT scheduled_time::text AS scheduled_time
         FROM irrigation_schedules
        WHERE farmer_id=$1 AND farm_record_id=$2 AND scheduled_date=$3::date
          AND status IN ('completed', 'partially_completed')`,
      [farmer.farmerId, record.id, optimizeDate],
    ).catch(() => [] as { scheduled_time: string | null }[]);
    const morningAlreadyCompletedToday = completedTodayRows.some((r) => {
      const m = timeToMinutes(r.scheduled_time);
      return m != null && m < 12 * 60;
    });

    const allocation = allocateIrrigationSessions({
      farmRecordId: record.id,
      farmName: record.farm_name,
      cropName: record.crop_name,
      growthStage: record.growth_stage,
      soilType: record.soil_type,
      farmAreaSqm,
      irrigationMethod,
      pumpName: infra?.pump_name ?? null,
      pumpFlowLpm,
      pumpingHoursPerDay,
      pumpStartMin,
      pumpEndMin,
      recommendedGrossLitres,
      usableWaterCapacity,
      optimizeDate,
      priority,
      forecastRain: rainAdj.forecastRainMm,
      weatherNoteOverride: rainAdj.forecastAvailable
        ? `Rain forecast: ${rainAdj.forecastRainMm} mm (${rainAdj.action})`
        : "Weather forecast unavailable",
      morningAlreadyCompletedToday,
    });

    if (allocation.missingFlowRate && !missingInfo.includes("pump flow rate")) {
      missingInfo.push("pump flow rate");
    }
    const missingInfoConstraint = missingInfo.length > 0 ? Array.from(new Set(missingInfo)) : null;

    const slots: AllocatedSlot[] = allocation.slots;
    const totalScheduledWater = slots.reduce((sum, s) => sum + s.water_quantity_litres, 0);
    const totalScheduledDuration = slots.reduce((sum, s) => sum + s.duration_minutes, 0);

    // Replace uncompleted/overdue auto-generated slots for this farm+date to prevent duplicates
    if (slots.length > 0) {
      try {
        await query(
          `DELETE FROM irrigation_schedules
            WHERE farmer_id=$1 AND farm_record_id=$2 AND scheduled_date=$3::date
              AND status IN ('pending','suggested','scheduled','confirmed','overdue')`,
          [farmer.farmerId, record.id, optimizeDate],
        );
        for (const slot of slots) {
          const inserted = await queryOne<{ id: number }>(
            `INSERT INTO irrigation_schedules
              (farmer_id, farm_id, farm_record_id, crop_name, growth_stage, status, suggested_at,
               scheduled_date, scheduled_time, end_time, duration_minutes, flow_rate_lpm, irrigation_method,
               irrigation_amount_mm, water_litres, priority, reason,
               weather_consideration, weather_adjustment_action, weather_forecast_rain_mm, weather_adjustment_reason,
               notes, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,'scheduled',NOW(),$6::date,$7::time,$8::time,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,NOW(),NOW())
             RETURNING id`,
            [
              farmer.farmerId,
              record.farm_id,
              record.id,
              slot.crop_name,
              slot.growth_stage,
              slot.scheduled_date,
              slot.scheduled_time,
              slot.end_time,
              slot.duration_minutes,
              slot.flow_rate_lpm,
              slot.irrigation_method,
              slot.water_quantity_mm,
              slot.water_quantity_litres,
              slot.priority,
              slot.reason,
              slot.weather_consideration,
              rainAdj.action,
              rainAdj.forecastRainMm,
              rainAdj.explanation,
              `end_time=${slot.end_time};duration_min=${slot.duration_minutes};flow_rate_lpm=${slot.flow_rate_lpm ?? ""};method=${irrigationMethod ?? ""}`,
            ],
          );
          if (inserted?.id) slot.id = inserted.id;
        }
      } catch (e) {
        console.error("[irrigation-schedule/optimize persist]", e);
        return NextResponse.json(
          { ok: false, error: "Schedule generated but failed to save. Run migrations and retry." },
          { status: 500 },
        );
      }
    }

    const finalSummary =
      slots.length > 0
        ? `Generated ${slots.length} irrigation session(s) totaling ${Math.round(totalScheduledWater).toLocaleString("en-IN")} L for ${record.farm_name} on ${optimizeDate}.`
        : missingInfoConstraint
          ? `Cannot generate schedule: missing ${missingInfoConstraint.join(", ")}.`
          : usableWaterCapacity === 0
            ? "No usable water available today (0 L). Update water availability to schedule irrigation."
            : "No irrigation sessions could be scheduled within the available pumping window.";

    const finalConstraints = {
      sharedPump,
      pump_flow_rate_lpm: pumpFlowLpm,
      pump_operating_window: pumpWindowLabel,
      available_pumping_hours_per_day: pumpingHoursPerDay,
      daily_water_limit_litres: dailyLimitLitres ?? null,
      daily_water_supply_l: dailySupplyLitres ?? null,
      actual_available_water_litres: usableWaterCapacity ?? null,
      max_daily_pumping_litres: maxDailyPumpL,
      irrigationMethod,
      irrigationEfficiency,
      forecast_available: rainAdj.forecastAvailable,
      forecast_rain_mm: rainAdj.forecastRainMm,
      missing_info: missingInfoConstraint,
      water_insufficient: allocation.waterDeficitLitres > 0,
    };

    await persistScheduleRun({
      summary: finalSummary,
      dailyFrequency: slots.length,
      totalWaterLitres: parseFloat(totalScheduledWater.toFixed(2)),
      totalDurationMinutes: totalScheduledDuration,
      recommendedWaterLitres: parseFloat(recommendedGrossLitres.toFixed(2)),
      remainingWaterLitres: allocation.remainingUsableWaterLitres,
      waterDeficitLitres: allocation.waterDeficitLitres,
      constraints: finalConstraints,
    });

    return NextResponse.json({
      ok: true,
      farm_record_id: record.id,
      optimize_date: optimizeDate,
      lookahead_days: 1,
      slots,
      count: slots.length,
      summary: finalSummary,
      daily_frequency: slots.length,
      total_water_litres: parseFloat(totalScheduledWater.toFixed(2)),
      total_duration_minutes: totalScheduledDuration,
      recommended_water_litres: parseFloat(recommendedGrossLitres.toFixed(2)),
      water_available_litres: usableWaterCapacity,
      remaining_water_litres: allocation.remainingUsableWaterLitres,
      water_deficit_litres: allocation.waterDeficitLitres,
      irrigation_method: irrigationMethod,
      flow_rate_lpm: pumpFlowLpm,
      rain_adjustment: rainAdj,
      constraints: finalConstraints,
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01" || code === "42703") {
      return NextResponse.json(
        { ok: false, error: "Database needs migrations. Run: npm run migrate", code: "needs_migration" },
        { status: 503 },
      );
    }
    console.error("[irrigation-schedule/optimize]", err);
    return NextResponse.json({ ok: false, error: "Schedule optimization failed." }, { status: 500 });
  }
}
