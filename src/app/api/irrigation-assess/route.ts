/**
 * /api/irrigation-assess
 *
 * Multi-factor irrigation assessment endpoint.
 *
 * Accepts a farmer-supplied manual input payload (farm, crop, soil, weather,
 * crop-water-requirement, irrigation-history, water-availability) and returns a
 * combined recommendation:
 *   1. LightGBM classifier + Extra Trees regressor (ML service /predict-irrigation)
 *        — ONLY the model's trained 18-feature contract is sent to the ML model.
 *   2. FAO-56 ETc water-balance calculation (indicative, reference_unvalidated Kc)
 *   3. Supporting agronomic signals (soil moisture trend, water availability, history)
 *   4. A documented recommendation layer combining ML + FAO-56 + context.
 *
 * Advanced soil/weather/water inputs that are NOT part of the trained model's
 * feature contract are used for supporting explanation and FAO-56 only — they are
 * NEVER sent to the ML model as inputs, and never presented as ML outputs.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { findKc } from "@/lib/waterRequirementParams";
import { evaluateAndDispatchAlertsForField } from "@/lib/notifications";
import { fetchMlService, getMlServiceUrl } from "@/lib/mlClient";
import { computeUsableWaterCapacity, computeWaterBalance } from "@/lib/waterBalance";

const ACRE_TO_SQM = 4046.86;

/** The exact 18-feature contract of the trained LightGBM + Extra Trees bundle. */
const ML_NUMERIC = [
  "field_area_acres", "soil_moisture", "soil_temperature", "air_temperature",
  "air_humidity", "rainfall_mm", "forecast_rainfall_mm", "wind_speed",
  "forecast_temperature", "et0_mm",
];
const ML_CATEGORICAL = ["crop_type", "growth_stage", "soil_type"] as const;

type SourceTag = "sensor_measured" | "farmer_entered" | "laboratory_measured" | "estimated" | "unavailable";

type ManualInput = {
  farm_record_id?: number;
  farm_name?: string;
  crop_name?: string;
  growth_stage?: string;
  soil_type?: string;
  farm_area?: number;
  area_unit?: string;
  location?: string;
  latitude?: number;
  longitude?: number;
  planting_date?: string;

  soil_moisture?: number | null;
  soil_moisture_source?: SourceTag;
  soil_temperature?: number | null;
  soil_temperature_source?: SourceTag;
  soil_ph?: number | null;
  soil_ec?: number | null;
  soil_nitrogen?: number | null;
  soil_phosphorus?: number | null;
  soil_potassium?: number | null;
  soil_organic_matter?: number | null;
  soil_texture?: string | null;
  soil_depth_cm?: number | null;
  soil_drainage?: string | null;
  water_holding_capacity_mm?: number | null;
  field_capacity_pct?: number | null;
  permanent_wilting_point_pct?: number | null;

  air_temperature?: number | null;
  air_temperature_max?: number | null;
  air_temperature_min?: number | null;
  air_humidity?: number | null;
  wind_speed?: number | null;
  wind_direction?: string | null;
  solar_radiation?: number | null;
  cloud_cover?: number | null;
  atmospheric_pressure?: number | null;
  rainfall_today?: number | null;
  rainfall_last_3d?: number | null;
  rainfall_last_7d?: number | null;
  forecast_rainfall_24h?: number | null;
  forecast_rainfall_3d?: number | null;
  forecast_temperature?: number | null;
  et0_mm?: number | null;
  dew_point?: number | null;
  weather_source?: string;

  kc_override?: number | null;
  root_depth_m?: number | null;
  crop_water_sensitivity?: string | null;
  critical_growth_period?: string | null;

  last_irrigation_date?: string | null;
  last_irrigation_quantity_mm?: number | null;
  last_irrigation_duration_min?: number | null;
  irrigation_frequency_days?: number | null;
  avg_daily_water_consumption_l?: number | null;

  water_source?: string | null;
  available_water_qty?: number | null;
  water_storage_capacity?: number | null;
  tank_water_level?: number | null;
  daily_water_supply_l?: number | null;
  water_flow_rate_lpm?: number | null;
  available_pumping_hours_per_day?: number | null;
  water_application_rate_mm_h?: number | null;
  water_availability_status?: string | null;
  irrigation_system_type?: string | null;
  irrigation_efficiency?: number | null;
  pump_capacity_hp?: number | null;

  timestamp?: string;
};

type ReasonCard = {
  key: string; title: string; value: string | null; unit: string | null;
  relevance: string; color: "red" | "amber" | "green" | "gray";
};

function areaToAcres(area: number | null, unit: string | null): number | null {
  if (!area || area <= 0) return null;
  const u = (unit || "acres").toLowerCase();
  if (u === "hectare" || u === "hectares") return area * 2.47105;
  if (u === "sqm" || u === "m2" || u === "square meter") return area / ACRE_TO_SQM;
  if (u === "cents" || u === "cent") return area / 100;
  return area;
}

function addDays(date: Date, n: number): string {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d.toISOString().split("T")[0];
}

function effectiveRainfall(pMm: number): number {
  if (!Number.isFinite(pMm) || pMm <= 0) return 0;
  const pe = pMm <= 70 ? 0.6 * pMm - 10 : 0.8 * pMm - 24;
  return Math.max(0, Math.min(pMm, pe));
}

function fmtNum(v: number | null, d = 1): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toFixed(d);
}

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const body = (await req.json().catch(() => ({}))) as ManualInput;

    // ── Resolve farm record / context ────────────────────────────────────────
    const farmRecordId = body.farm_record_id ?? null;
    let record: {
      farm_id?: number;
      crop_name?: string | null;
      growth_stage?: string | null;
      soil_type?: string | null;
      farm_area?: string | null;
      area_unit?: string | null;
      location?: string | null;
    } | null = null;
    if (farmRecordId) {
      record = await queryOne(
        `SELECT farm_id, crop_name, growth_stage, soil_type, farm_area, area_unit, location
           FROM crop_history WHERE id=$1 AND farm_id=$2`,
        [farmRecordId, farmer.farmerId]
      ).catch(() => null);
    }

    const farmProfile = await queryOne<{
      crop_name: string | null;
      growth_stage: string | null;
      soil_type: string | null;
      farm_area: string | null;
      area_unit: string | null;
    }>("SELECT crop_name, growth_stage, soil_type, farm_area, area_unit FROM farms WHERE id=$1", [farmer.farmerId]).catch(() => null);

    // Load persisted water availability for THIS farm_record_id if any body fields omitted
    const savedWater = farmRecordId
      ? await queryOne<{
          water_source: string | null;
          available_water_qty: number | null;
          water_storage_capacity: number | null;
          tank_water_level: number | null;
          daily_water_supply_l: number | null;
          water_flow_rate_lpm: number | null;
          available_pumping_hours_per_day: number | null;
          water_application_rate_mm_h: number | null;
          irrigation_method: string | null;
          irrigation_efficiency: number | null;
          pump_capacity_hp: number | null;
        }>(
          `SELECT water_source, available_water_qty, water_storage_capacity, tank_water_level,
                  daily_water_supply_l, water_flow_rate_lpm, available_pumping_hours_per_day,
                  water_application_rate_mm_h, irrigation_method, irrigation_efficiency, pump_capacity_hp
             FROM irrigation_infrastructure
            WHERE farm_id=$1 AND farm_record_id=$2
            ORDER BY updated_at DESC, id DESC LIMIT 1`,
          [farmer.farmerId, farmRecordId]
        ).catch(() => null)
      : null;

    // Load latest saved last irrigation event for THIS farm_record_id
    const savedLastEvent = farmRecordId
      ? await queryOne<{
          started_at: string | null;
          duration_min: number | null;
          water_volume_mm: number | null;
          water_quantity_litres: number | null;
          method: string | null;
          irrigation_type: string | null;
          status: string | null;
          source: string | null;
          not_irrigated_yet: boolean | null;
        }>(
          `SELECT started_at, duration_min, water_volume_mm, water_quantity_litres,
                  method, irrigation_type, status, source, not_irrigated_yet
             FROM irrigation_events
            WHERE farm_id=$1 AND farm_record_id=$2
            ORDER BY COALESCE(not_irrigated_yet, FALSE) ASC, started_at DESC NULLS LAST, created_at DESC LIMIT 1`,
          [farmer.farmerId, farmRecordId]
        ).catch(() => null)
      : null;

    const cleanStr = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
    const cropName = cleanStr(body.crop_name) ?? cleanStr(record?.crop_name) ?? cleanStr(farmProfile?.crop_name) ?? null;
    const growthStage = cleanStr(body.growth_stage) ?? cleanStr(record?.growth_stage) ?? cleanStr(farmProfile?.growth_stage) ?? null;
    const soilType = cleanStr(body.soil_type) ?? cleanStr(record?.soil_type) ?? cleanStr(farmProfile?.soil_type) ?? null;

    const rawArea = body.farm_area != null && String(body.farm_area).trim() !== ""
      ? parseFloat(String(body.farm_area))
      : (record?.farm_area ? parseFloat(String(record.farm_area)) : (farmProfile?.farm_area ? parseFloat(String(farmProfile.farm_area)) : NaN));
    const resolvedUnit = cleanStr(body.area_unit) ?? cleanStr(record?.area_unit) ?? cleanStr(farmProfile?.area_unit) ?? "acres";
    const areaAcres = Number.isFinite(rawArea) && rawArea > 0 ? areaToAcres(rawArea, resolvedUnit) : null;
    const farmName = body.farm_name ?? null;
    const location = body.location ?? record?.location ?? null;

    // Merge saved water availability with request body (request body overrides when provided)
    const waterSource = cleanStr(body.water_source) ?? savedWater?.water_source ?? null;
    const availableWaterQtyVal = body.available_water_qty ?? savedWater?.available_water_qty ?? null;
    const waterStorageCapVal = body.water_storage_capacity ?? savedWater?.water_storage_capacity ?? null;
    const tankWaterLevelVal = body.tank_water_level ?? savedWater?.tank_water_level ?? null;
    const dailyWaterSupplyVal = body.daily_water_supply_l ?? savedWater?.daily_water_supply_l ?? null;
    const waterFlowRateLpmVal = body.water_flow_rate_lpm ?? savedWater?.water_flow_rate_lpm ?? null;
    const availablePumpingHoursVal = body.available_pumping_hours_per_day ?? savedWater?.available_pumping_hours_per_day ?? null;
    const waterAppRateVal = body.water_application_rate_mm_h ?? savedWater?.water_application_rate_mm_h ?? null;
    const irrigationSystemVal = cleanStr(body.irrigation_system_type) ?? savedWater?.irrigation_method ?? null;
    const rawEfficiencyVal = body.irrigation_efficiency ?? savedWater?.irrigation_efficiency ?? null;
    const effNormalized = rawEfficiencyVal != null && Number.isFinite(Number(rawEfficiencyVal)) && Number(rawEfficiencyVal) > 0
      ? (Number(rawEfficiencyVal) > 1 ? Number(rawEfficiencyVal) / 100 : Number(rawEfficiencyVal))
      : null;

    const timestamp = body.timestamp || new Date().toISOString();
    let hour = new Date(timestamp).getHours();
    let month = new Date(timestamp).getMonth() + 1;
    if (!Number.isFinite(hour)) hour = new Date().getHours();
    if (!Number.isFinite(month)) month = new Date().getMonth() + 1;

    // ── Resolve ML-model inputs (the 18 trained features ONLY) ───────────────
    const mlInputs: Record<string, number | string | null> = {
      field_area_acres: areaAcres ?? null,
      soil_moisture: body.soil_moisture ?? null,
      soil_temperature: body.soil_temperature ?? null,
      air_temperature: body.air_temperature ?? null,
      air_humidity: body.air_humidity ?? null,
      rainfall_mm: body.rainfall_today ?? null,
      forecast_rainfall_mm: body.forecast_rainfall_24h ?? null,
      wind_speed: body.wind_speed ?? null,
      forecast_temperature: body.forecast_temperature ?? null,
      et0_mm: body.et0_mm ?? null,
      hour,
      month,
    };

    // Derived engineered features (exact training formulas)
    const soilTemp = mlInputs.soil_temperature as number | null;
    const airTemp = mlInputs.air_temperature as number | null;
    const rain = mlInputs.rainfall_mm as number | null;
    const fcRain = mlInputs.forecast_rainfall_mm as number | null;
    const et0 = mlInputs.et0_mm as number | null;
    const humidity = mlInputs.air_humidity as number | null;
    const temp_gap = (airTemp != null && soilTemp != null) ? airTemp - soilTemp : null;
    const rain_net = (rain != null && fcRain != null && et0 != null) ? rain + fcRain - et0 : null;
    const dryness = (et0 != null && humidity != null) ? et0 * (100 - humidity) / 100 : null;

    const mlFeatures: Record<string, number | string | null> = {
      ...mlInputs,
      temp_gap, rain_net, dryness,
      crop_type: cropName ?? "",
      growth_stage: growthStage ?? "",
      soil_type: soilType ?? "",
    };

    // Track missing ML inputs honestly. Core minimum to invoke trained pipeline:
    // field_area_acres (>0), soil_moisture, crop_type, growth_stage, soil_type.
    // Secondary numeric features (e.g. soil_temperature, wind_speed) are imputed
    // by the trained bundle's own SimpleImputer when missing and explicitly noted.
    const mlMissing: string[] = [];
    for (const f of ML_NUMERIC) {
      if (mlFeatures[f] == null || !Number.isFinite(mlFeatures[f] as number)) mlMissing.push(f);
    }
    for (const f of ML_CATEGORICAL) {
      if (!mlFeatures[f]) mlMissing.push(f);
    }

    const mlCoreMissing: string[] = [];
    if (mlFeatures.field_area_acres == null || !Number.isFinite(mlFeatures.field_area_acres as number) || Number(mlFeatures.field_area_acres) <= 0) {
      mlCoreMissing.push("field_area_acres");
    }
    if (mlFeatures.soil_moisture == null || !Number.isFinite(mlFeatures.soil_moisture as number)) {
      mlCoreMissing.push("soil_moisture");
    }
    if (!mlFeatures.crop_type) mlCoreMissing.push("crop_type");
    if (!mlFeatures.growth_stage) mlCoreMissing.push("growth_stage");
    if (!mlFeatures.soil_type) mlCoreMissing.push("soil_type");

    // ── Call trained ML model (LightGBM + Extra Trees) ───────────────────────
    type MlOut = { ok: boolean; irrigation_required?: boolean; irrigation_probability?: number; irrigation_probability_pct?: number; irrigation_amount_mm?: number; water_litres?: number; threshold?: number; warnings?: string[]; missing_features?: string[]; error?: string; code?: "ml_unavailable" | "ml_missing_inputs" | "ml_error"; prediction_label?: string; note?: string; classifier?: string; regressor?: string };
    let mlResult: MlOut = {
      ok: false,
      code: "ml_missing_inputs",
      error: `Missing required ML inputs: ${mlCoreMissing.join(", ")}.`,
    };

    if (mlCoreMissing.length === 0) {
      const mlPayload = {
        timestamp,
        crop_type: String(mlFeatures.crop_type),
        growth_stage: String(mlFeatures.growth_stage),
        soil_type: String(mlFeatures.soil_type),
        field_area_acres: Number(mlFeatures.field_area_acres),
        soil_moisture: Number(mlFeatures.soil_moisture),
        soil_temperature: mlFeatures.soil_temperature != null ? Number(mlFeatures.soil_temperature) : null,
        air_temperature: mlFeatures.air_temperature != null ? Number(mlFeatures.air_temperature) : null,
        air_humidity: mlFeatures.air_humidity != null ? Number(mlFeatures.air_humidity) : null,
        rainfall_mm: mlFeatures.rainfall_mm != null ? Number(mlFeatures.rainfall_mm) : null,
        forecast_rainfall_mm: mlFeatures.forecast_rainfall_mm != null ? Number(mlFeatures.forecast_rainfall_mm) : null,
        wind_speed: mlFeatures.wind_speed != null ? Number(mlFeatures.wind_speed) : null,
        forecast_temperature: mlFeatures.forecast_temperature != null ? Number(mlFeatures.forecast_temperature) : null,
        et0_mm: mlFeatures.et0_mm != null ? Number(mlFeatures.et0_mm) : null,
      };
      try {
        const r = await fetchMlService("/predict-irrigation", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(mlPayload),
        }, 15000);
        const j = (await r.json().catch(() => ({}))) as MlOut & { detail?: unknown };
        if (r.ok && j.ok) {
          mlResult = j;
        } else {
          const detailMsg = typeof j.detail === "string"
            ? j.detail
            : Array.isArray(j.detail)
              ? j.detail.map((d: { msg?: string }) => d?.msg).filter(Boolean).join("; ")
              : null;
          mlResult = { ok: false, code: "ml_error", error: detailMsg ?? j.error ?? "ML prediction failed" };
        }
      } catch (e) {
        mlResult = {
          ok: false,
          code: "ml_unavailable",
          error: e instanceof Error && e.name === "AbortError"
            ? "ML service timed out."
            : `ML service not reachable at ${getMlServiceUrl()}. Start it with npm run ml or npm run dev:all.`,
        };
      }
    }

    // ── FAO-56 ETc water-balance calculation (indicative) ────────────────────
    type FaoOut = { available: boolean; et0_mm: number | null; kc: number | null; etc_mm: number | null; effective_rain_mm: number | null; net_irrigation_mm: number | null; gross_irrigation_mm: number | null; gross_litres: number | null; notes: string[]; error: string | null };
    let fao: FaoOut = { available: false, et0_mm: null, kc: null, etc_mm: null, effective_rain_mm: null, net_irrigation_mm: null, gross_irrigation_mm: null, gross_litres: null, notes: [], error: null };

    if (et0 != null && cropName && growthStage) {
      const kcLookup = findKc(cropName, growthStage);
      if (kcLookup) {
        const kc = body.kc_override != null ? body.kc_override : kcLookup.entry.kc.value;
        const etc = et0 * kc;
        const pe = effectiveRainfall(rain ?? 0);
        const net = Math.max(0, etc - pe);
        const eff = effNormalized ?? 0.85;
        const gross = net / eff;
        const sqm = areaAcres != null ? areaAcres * ACRE_TO_SQM : null;
        const litres = sqm != null ? gross * sqm : null;
        fao = {
          available: true, et0_mm: et0, kc, etc_mm: parseFloat(etc.toFixed(2)),
          effective_rain_mm: parseFloat(pe.toFixed(2)), net_irrigation_mm: parseFloat(net.toFixed(2)),
          gross_irrigation_mm: parseFloat(gross.toFixed(2)), gross_litres: litres != null ? parseFloat(litres.toFixed(0)) : null,
          notes: [
            `Kc=${fmtNum(kc, 2)} (${kcLookup.entry.kc.source}, ${kcLookup.entry.kc.validationStatus})`,
            `ET₀=${et0.toFixed(2)} mm/day (${body.weather_source || "provided"})`,
            `ETc = ET₀ × Kc = ${etc.toFixed(2)} mm/day`,
            `Effective rainfall = ${pe.toFixed(2)} mm`,
            `Net irrigation need = ETc − Pe = ${net.toFixed(2)} mm/day`,
            `Irrigation efficiency used = ${(eff * 100).toFixed(0)}%`,
          ],
          error: null,
        };
      } else {
        fao.error = `No Kc value configured for crop="${cropName}", stage="${growthStage}"`;
      }
    } else {
      fao.error = et0 == null ? "ET₀ unavailable" : "Crop or growth stage missing";
    }

    // ── Multi-factor decision layer ─────────────────────────────────────────
    type Decision = "irrigate" | "irrigate_soon" | "no_action" | "delay_rain" | "excess_moisture" | "insufficient_data";
    let decision: Decision = "insufficient_data";
    let priority: "critical" | "high" | "moderate" | "low" | "none" = "none";
    let headline = "Unable to Make a Reliable Recommendation";
    let summary = "Provide soil moisture and crop details to receive a recommendation.";

    // ── Assessment factors (simplified) ─────────────────────────────────────────
    const reasons: ReasonCard[] = [];

    // Soil moisture
    if (mlInputs.soil_moisture != null) {
      const sm = Number(mlInputs.soil_moisture);
      reasons.push({
        key: "soil_moisture", title: "Soil Moisture", value: fmtNum(sm), unit: "%",
        relevance: sm < 30 ? "Below 30% — crop may need water." : sm > 70 ? "Above 70% — soil is wet, irrigation likely unnecessary." : "Within a moderate range.",
        color: sm < 30 ? "red" : sm > 70 ? "green" : "amber",
      });
    } else {
      reasons.push({ key: "soil_moisture", title: "Soil Moisture", value: null, unit: "%", relevance: "Soil moisture not provided.", color: "gray" });
    }

    // Water loss (ET₀)
    if (et0 != null) {
      reasons.push({ key: "et0", title: "Water Loss (ET₀)", value: fmtNum(et0, 2), unit: "mm/day",
        relevance: et0 > 5 ? "High atmospheric demand — soil dries faster." : "Moderate water loss.",
        color: et0 > 5 ? "red" : "green" });
    }

    // Rain forecast & today's observed rainfall
    if (mlInputs.rainfall_mm != null) {
      const obsRain = Number(mlInputs.rainfall_mm);
      reasons.push({
        key: "rainfall_today",
        title: "Observed Rainfall (Today)",
        value: fmtNum(obsRain),
        unit: "mm",
        relevance: obsRain >= 5 ? "Significant rain recorded today — reduces immediate irrigation need." : "Minimal or no rainfall recorded today.",
        color: obsRain >= 5 ? "green" : "gray",
      });
    }

    if (mlInputs.air_temperature != null) {
      const at = Number(mlInputs.air_temperature);
      reasons.push({
        key: "air_temperature",
        title: "Air Temperature",
        value: fmtNum(at),
        unit: "°C",
        relevance: at >= 34 ? "High heat increases crop transpiration and evaporation." : at <= 18 ? "Cool weather slows water loss." : "Moderate air temperature.",
        color: at >= 34 ? "amber" : "green",
      });
    }

    if (mlInputs.forecast_rainfall_mm != null) {
      const v = mlInputs.forecast_rainfall_mm as number;
      reasons.push({ key: "forecast_rain", title: "Rain Forecast (24h)", value: fmtNum(v), unit: "mm",
        relevance: v >= 10 ? "Heavy rain forecast — consider delaying irrigation, and verify actual rain (forecast has not occurred yet)." : v >= 3 ? "Moderate rain forecast — may reduce irrigation need, though not yet confirmed as actual rainfall." : "No significant rain expected in the next 24h.",
        color: v >= 10 ? "green" : v >= 3 ? "amber" : "amber" });
    }

    // Crop water requirement (ETc)
    if (fao.available && fao.etc_mm != null) {
      reasons.push({ key: "etc", title: "Crop Water Need (ETc)", value: fmtNum(fao.etc_mm), unit: "mm/day",
        relevance: `${cropName ?? "Crop"} at ${growthStage ?? "current stage"} needs ~${fao.etc_mm.toFixed(1)} mm/day (ET₀ × Kc).`,
        color: "gray" });
    }

    // ML model output
    if (mlResult.ok) {
      reasons.push({ key: "ml", title: "ML Model Prediction", value: mlResult.irrigation_required == null ? "—" : (mlResult.irrigation_required ? "Irrigation required" : "Irrigation not required"), unit: null,
        relevance: `Model probability: ${mlResult.irrigation_probability_pct ?? 0}% (threshold ${Math.round((mlResult.threshold ?? 0.3) * 100)}%).`,
        color: mlResult.irrigation_required === true ? "red" : "green" });
    } else {
      reasons.push({ key: "ml", title: "ML Model Prediction", value: "—", unit: null,
        relevance: `ML prediction unavailable: ${mlResult.error || "service unreachable"}. No ML prediction will be displayed.`,
        color: "gray" });
    }

    // Soil temperature
    if (mlInputs.soil_temperature != null) {
      const st = Number(mlInputs.soil_temperature);
      reasons.push({ key: "soil_temperature", title: "Soil Temperature", value: fmtNum(st), unit: "°C",
        relevance: st > 35 ? "High — increases evaporation." : st < 15 ? "Low — slower water uptake." : "Moderate.",
        color: st > 35 || st < 15 ? "amber" : "green" });
    }

    // Soil pH
    if (body.soil_ph != null) {
      const ph = Number(body.soil_ph);
      reasons.push({ key: "soil_ph", title: "Soil pH", value: fmtNum(ph), unit: "pH",
        relevance: ph < 5.5 || ph > 8.5 ? "Outside optimal range — may affect water uptake." : "Within acceptable range.",
        color: ph < 5.5 || ph > 8.5 ? "amber" : "green" });
    }

    // Soil EC
    if (body.soil_ec != null) {
      const ec = Number(body.soil_ec);
      reasons.push({ key: "soil_ec", title: "Soil EC", value: fmtNum(ec), unit: "dS/m",
        relevance: ec > 4 ? "High salinity — may reduce water availability." : ec > 2 ? "Moderate salinity — monitor." : "Within acceptable range.",
        color: ec > 4 ? "red" : ec > 2 ? "amber" : "green" });
    }

    // Soil nutrients (NPK)
    if (body.soil_nitrogen != null || body.soil_phosphorus != null || body.soil_potassium != null) {
      const n = body.soil_nitrogen != null ? fmtNum(Number(body.soil_nitrogen)) : "—";
      const p = body.soil_phosphorus != null ? fmtNum(Number(body.soil_phosphorus)) : "—";
      const k = body.soil_potassium != null ? fmtNum(Number(body.soil_potassium)) : "—";
      reasons.push({ key: "soil_npk", title: "Soil Nutrients (N/P/K)", value: `${n} / ${p} / ${k}`, unit: "mg/kg",
        relevance: "Nutrients support healthy water uptake.", color: "green" });
    }

    // Organic matter
    if (body.soil_organic_matter != null) {
      const om = Number(body.soil_organic_matter);
      reasons.push({ key: "soil_organic_matter", title: "Soil Organic Matter", value: fmtNum(om), unit: "%",
        relevance: om < 1 ? "Low — reduced water-holding capacity." : om > 3 ? "Good — helps retain moisture." : "Moderate.",
        color: om < 1 ? "amber" : "green" });
    }

    // Soil water holding capacity
    if (body.field_capacity_pct != null && body.permanent_wilting_point_pct != null) {
      const fc = Number(body.field_capacity_pct);
      const pwp = Number(body.permanent_wilting_point_pct);
      const awc = fc - pwp;
      reasons.push({ key: "soil_water_holding", title: "Soil Water Holding Capacity", value: fmtNum(awc), unit: "%",
        relevance: awc > 0 ? `Available water between field capacity (${fmtNum(fc)}%) and wilting point (${fmtNum(pwp)}%).` : "Data may be incorrect.",
        color: awc > 0 ? "green" : "red" });
    }

    // Last irrigation (from request body or persisted irrigation_events for THIS farm_record_id)
    const savedNotIrrigated = Boolean(savedLastEvent?.not_irrigated_yet) || savedLastEvent?.irrigation_type === "not_irrigated";
    const toIsoOrDateStr = (val: unknown): string | null => {
      if (val == null) return null;
      if (val instanceof Date) return Number.isFinite(val.getTime()) ? val.toISOString() : null;
      const s = String(val).trim();
      return s || null;
    };
    const resolvedLastDateStr = body.last_irrigation_date
      ? toIsoOrDateStr(body.last_irrigation_date)
      : (!savedNotIrrigated && savedLastEvent?.status === "completed" ? toIsoOrDateStr(savedLastEvent?.started_at) : null);
    const resolvedLastLitres = savedLastEvent?.water_quantity_litres ?? null;
    const resolvedLastMm = body.last_irrigation_quantity_mm ?? savedLastEvent?.water_volume_mm ?? null;
    const resolvedLastDuration = body.last_irrigation_duration_min ?? savedLastEvent?.duration_min ?? null;

    let elapsedHoursSinceLast: number | null = null;
    let elapsedDaysSinceLast: number | null = null;
    if (resolvedLastDateStr) {
      const last = new Date(resolvedLastDateStr);
      if (Number.isFinite(last.getTime())) {
        elapsedHoursSinceLast = Math.max(0, (Date.now() - last.getTime()) / 36e5);
        elapsedDaysSinceLast = elapsedHoursSinceLast / 24;
        reasons.push({
          key: "last_irrigation",
          title: "Last Irrigation Timing",
          value: elapsedDaysSinceLast >= 1 ? `${elapsedDaysSinceLast.toFixed(1)} days ago` : `${elapsedHoursSinceLast.toFixed(1)} hrs ago`,
          unit: resolvedLastLitres != null ? `(${Math.round(resolvedLastLitres).toLocaleString("en-IN")} L)` : resolvedLastMm != null ? `(${fmtNum(resolvedLastMm)} mm)` : null,
          relevance: `Recorded ${resolvedLastDateStr.slice(0, 10)}${resolvedLastDuration != null ? `, ${resolvedLastDuration} min` : ""}. Used as historical context only — current soil moisture and forecast govern the decision.`,
          color: "gray",
        });
      }
    } else if (savedNotIrrigated) {
      reasons.push({
        key: "last_irrigation",
        title: "Last Irrigation",
        value: "Not irrigated yet",
        unit: null,
        relevance: "Farmer indicated this farm has not been irrigated yet. No previous irrigation date is assumed.",
        color: "gray",
      });
    }

    // Water availability & pumping capacity
    const waterStatus = body.water_availability_status ?? (
      availableWaterQtyVal != null && Number(availableWaterQtyVal) > 0
        ? "available"
        : (dailyWaterSupplyVal != null && Number(dailyWaterSupplyVal) > 0)
          ? "available"
          : (tankWaterLevelVal != null && Number(tankWaterLevelVal) > 0)
            ? "limited"
            : null
    );
    const areaSqmForFlow = areaAcres != null ? areaAcres * ACRE_TO_SQM : null;
    const effectiveFlowLpmForAssess =
      waterFlowRateLpmVal != null && Number(waterFlowRateLpmVal) > 0
        ? Number(waterFlowRateLpmVal)
        : waterAppRateVal != null && Number(waterAppRateVal) > 0 && areaSqmForFlow != null && areaSqmForFlow > 0
          ? (Number(waterAppRateVal) * areaSqmForFlow) / 60
          : null;
    const maxDailyPumpL =
      effectiveFlowLpmForAssess != null && availablePumpingHoursVal != null && effectiveFlowLpmForAssess > 0 && Number(availablePumpingHoursVal) > 0
        ? Math.round(effectiveFlowLpmForAssess * 60 * Number(availablePumpingHoursVal))
        : null;
    if (waterStatus || waterSource || irrigationSystemVal) {
      const parts: string[] = [];
      if (waterSource) parts.push(`Source: ${waterSource}`);
      if (irrigationSystemVal) parts.push(`System: ${irrigationSystemVal}${effNormalized != null ? ` (${(effNormalized * 100).toFixed(0)}% eff.)` : ""}`);
      if (maxDailyPumpL != null) parts.push(`Daily pump capacity: ${maxDailyPumpL.toLocaleString("en-IN")} L/day`);
      reasons.push({
        key: "water_availability",
        title: "Water & System Capacity",
        value: waterStatus ?? (irrigationSystemVal || "Configured"),
        unit: null,
        relevance: parts.length > 0 ? parts.join(" • ") : (/scarce|unavailable|limited/i.test(String(waterStatus)) ? "Limited water — schedule carefully." : "Water appears available."),
        color: /scarce|unavailable|limited/i.test(String(waterStatus)) ? "amber" : "green",
      });
    }

    // Decision variables
    const mlSays = mlResult.ok ? (mlResult.irrigation_required === true ? "irrigate" : "no_action") : null;
    const mlProb = mlResult.ok ? mlResult.irrigation_probability : null;
    const heavyRain = ((mlInputs.forecast_rainfall_mm as number | null) != null && Number(mlInputs.forecast_rainfall_mm) >= 10);
    const someRain = ((mlInputs.forecast_rainfall_mm as number | null) != null && Number(mlInputs.forecast_rainfall_mm) >= 5);
    const lowMoisture = mlInputs.soil_moisture != null && Number(mlInputs.soil_moisture) < 30;
    const highMoisture = mlInputs.soil_moisture != null && Number(mlInputs.soil_moisture) > 70;
    const recentRain = ((mlInputs.rainfall_mm as number | null) != null && Number(mlInputs.rainfall_mm) >= 5);
    const faoIrrigate = fao.available && (fao.net_irrigation_mm ?? 0) > 1;

    // Decision logic (NEVER triggers irrigation solely from days since last irrigation)
    if (mlInputs.soil_moisture == null && !mlResult.ok) {
      decision = "insufficient_data";
      headline = "Soil Moisture Needed";
      summary = "Please enter today's soil moisture reading. Without this key measurement, a reliable recommendation cannot be made.";
    } else if (mlSays === "irrigate" && heavyRain) {
      decision = "delay_rain"; priority = "moderate";
      headline = "Delay Irrigation — Rain Expected";
      summary = `The model suggests irrigation may be needed, but heavy rain (${mlInputs.forecast_rainfall_mm} mm) is forecast in the next 24h. Wait for the rain and recheck soil moisture.`;
    } else if (mlSays === "irrigate") {
      decision = "irrigate"; priority = highMoisture ? "low" : (lowMoisture ? "critical" : "high");
      headline = "Irrigation Recommended";
      summary = `The model and field conditions indicate irrigation is needed for ${cropName ?? "the crop"} (growth stage: ${growthStage ?? "not specified"}).`;
    } else if (mlSays === "no_action" && lowMoisture && faoIrrigate && !recentRain && !someRain) {
      decision = "monitor" as Decision; priority = "moderate";
      headline = "Monitor Field — Mixed Signals";
      summary = "The model indicates no irrigation, but soil is dry and estimated crop water demand is unmet. Check the field manually.";
    } else if (mlSays === "no_action") {
      decision = "no_action"; priority = "none";
      headline = "Irrigation Not Required Right Now";
      summary = "Conditions do not indicate an immediate irrigation requirement. Recheck soil moisture in the next day or two.";
    } else if (highMoisture) {
      decision = "excess_moisture"; priority = "none";
      headline = "Excess Soil Moisture";
      summary = "Soil moisture is high — do not irrigate. Allow the field to drain and recheck.";
    } else if (mlProb != null && mlProb >= 0.3 && mlProb < 0.5) {
      decision = "monitor" as Decision; priority = "moderate";
      headline = "Monitor Your Field";
      summary = "Conditions are uncertain. Check soil moisture manually before deciding.";
    } else if (!mlResult.ok && mlInputs.soil_moisture != null) {
      decision = "insufficient_data"; priority = "none";
      if (mlResult.code === "ml_missing_inputs") {
        headline = "More Farm Details Needed for ML Prediction";
        summary = `${mlResult.error || "Required farm inputs missing."} Please fill in the missing farm/field details and retry.`;
      } else {
        headline = "Prediction Unavailable — ML Service Unreachable";
        summary = `${mlResult.error || "Could not reach the ML service."} Start the ML service (npm run ml or npm run dev:all) and retry.`;
      }
    }

    // Next check date
    const nextCheckDays = decision === "irrigate" ? 1 : (decision === "delay_rain" ? 2 : 2);
    const nextCheck = addDays(new Date(), nextCheckDays);

    // ── Water Balance Calculation ────────────────────────────────────────────
    const areaSqm = areaAcres != null ? areaAcres * ACRE_TO_SQM : null;

    let totalCropWaterReqMm: number | null = null;
    let totalCropWaterReqBasis: string | null = null;
    if (mlResult.ok && mlResult.irrigation_amount_mm != null) {
      totalCropWaterReqMm = mlResult.irrigation_amount_mm;
      totalCropWaterReqBasis = "ML regressor (Extra Trees)";
    } else if (fao.available && fao.gross_irrigation_mm != null) {
      totalCropWaterReqMm = fao.gross_irrigation_mm;
      totalCropWaterReqBasis = "FAO-56 gross requirement (ETc / efficiency)";
    }

    const effectiveRainMm = fao.available ? (fao.effective_rain_mm ?? 0) : 0;

    let existingSoilWaterMm: number | null = null;
    let existingSoilWaterBasis: string | null = null;
    if (mlInputs.soil_moisture != null && body.field_capacity_pct != null && body.permanent_wilting_point_pct != null) {
      const fc = Number(body.field_capacity_pct);
      const pwp = Number(body.permanent_wilting_point_pct);
      const sm = Number(mlInputs.soil_moisture);
      const awcPct = Math.max(0, fc - pwp);
      const currentAvailPct = Math.max(0, Math.min(100, sm - pwp));
      const depletPct = Math.max(0, awcPct - currentAvailPct);
      const rootDepthMm = (body.root_depth_m != null ? Number(body.root_depth_m) : 0.3) * 1000;
      existingSoilWaterMm = Number(((depletPct / 100) * rootDepthMm * 0.1).toFixed(2));
      existingSoilWaterBasis = "Soil moisture deficit vs field capacity/root zone";
    } else if (mlInputs.soil_moisture != null) {
      const sm = Number(mlInputs.soil_moisture);
      if (sm < 30) { existingSoilWaterMm = 0; existingSoilWaterBasis = "Soil moisture critically low (~0 mm available)"; }
      else if (sm < 50) { existingSoilWaterMm = Number((((sm - 30) / 100) * 30).toFixed(2)); existingSoilWaterBasis = "Estimated from soil moisture (no field capacity provided)"; }
      else { existingSoilWaterMm = Number((((50 - 30) / 100) * 30).toFixed(2)); existingSoilWaterBasis = "Estimated from soil moisture (adequate)"; }
    }

    let netIrrigationReqMm: number | null = null;
    if (totalCropWaterReqMm != null) {
      netIrrigationReqMm = Math.max(0, totalCropWaterReqMm - effectiveRainMm - (existingSoilWaterMm ?? 0));
    }

    const effForRec = effNormalized ?? (fao.available ? 0.85 : 1.0);
    let recommendedIrrigationMm: number | null = null;
    let recommendedIrrigationLitres: number | null = null;
    if (netIrrigationReqMm != null && netIrrigationReqMm > 0 && effForRec != null && areaSqm != null) {
      recommendedIrrigationMm = parseFloat((netIrrigationReqMm / effForRec).toFixed(2));
      recommendedIrrigationLitres = parseFloat((recommendedIrrigationMm * areaSqm).toFixed(0));
    } else if (totalCropWaterReqMm != null && totalCropWaterReqMm > 0 && effForRec != null && areaSqm != null) {
      recommendedIrrigationMm = parseFloat((totalCropWaterReqMm / effForRec).toFixed(2));
      recommendedIrrigationLitres = parseFloat((recommendedIrrigationMm * areaSqm).toFixed(0));
    }

    const availableWaterQtyL = availableWaterQtyVal != null ? Number(availableWaterQtyVal) : null;
    const tankWaterLevelL = tankWaterLevelVal != null ? Number(tankWaterLevelVal) : null;
    const dailyWaterSupplyL = dailyWaterSupplyVal != null ? Number(dailyWaterSupplyVal) : null;
    const waterStorageCapL = waterStorageCapVal != null ? Number(waterStorageCapVal) : null;

    const actualAvailableWaterL = computeUsableWaterCapacity({
      availableWaterQty: availableWaterQtyL,
      tankWaterLevel: tankWaterLevelL,
      dailyWaterSupplyL,
      maxDailyPumpingL: maxDailyPumpL,
      waterStorageCapacity: waterStorageCapL,
    });
    const availableWaterBasis: string[] = [];
    if (actualAvailableWaterL != null) {
      availableWaterBasis.push(`limiting water/pumping supply = ${actualAvailableWaterL.toLocaleString("en-IN")} L`);
    }

    const balance = computeWaterBalance(recommendedIrrigationLitres, actualAvailableWaterL);
    const scheduledIrrigationLitres = recommendedIrrigationLitres != null ? balance.scheduledLitres : null;
    const scheduledIrrigationMm =
      scheduledIrrigationLitres != null && areaSqm != null
        ? parseFloat((scheduledIrrigationLitres / areaSqm).toFixed(2))
        : recommendedIrrigationLitres != null && actualAvailableWaterL == null
          ? recommendedIrrigationMm
          : null;

    const waterDeficitLitres = recommendedIrrigationLitres != null ? balance.deficitLitres : null;
    const waterDeficitMm =
      waterDeficitLitres != null && areaSqm != null
        ? parseFloat((waterDeficitLitres / areaSqm).toFixed(2))
        : null;

    const waterBalanceExplanation: string[] = [];
    if (totalCropWaterReqMm != null) waterBalanceExplanation.push(`Total crop water requirement: ${totalCropWaterReqMm.toFixed(2)} mm (${totalCropWaterReqBasis}).`);
    if (effectiveRainMm > 0) waterBalanceExplanation.push(`Effective rainfall contribution: ${effectiveRainMm.toFixed(2)} mm.`);
    else waterBalanceExplanation.push(`Effective rainfall contribution: 0.00 mm (no significant rainfall).`);
    if (existingSoilWaterMm != null) waterBalanceExplanation.push(`Existing available soil water: ${existingSoilWaterMm.toFixed(2)} mm (${existingSoilWaterBasis || "estimated"}).`);
    if (netIrrigationReqMm != null) waterBalanceExplanation.push(`Net irrigation requirement: ${netIrrigationReqMm.toFixed(2)} mm (total need − effective rain − existing soil water).`);
    if (recommendedIrrigationLitres != null) {
      const effPct = (effForRec ?? 0.85) * 100;
      waterBalanceExplanation.push(`Recommended gross irrigation: ${recommendedIrrigationMm?.toFixed(2) ?? "—"} mm = ${recommendedIrrigationLitres.toLocaleString("en-IN")} L (net ÷ ${effPct.toFixed(0)}% efficiency × area ${areaSqm?.toFixed(0)} m²).`);
    }
    if (actualAvailableWaterL != null) waterBalanceExplanation.push(`Actual available water: ${actualAvailableWaterL.toLocaleString("en-IN")} L (${availableWaterBasis.join(", ")}).`);
    else waterBalanceExplanation.push(`Actual available water: not configured.`);
    if (scheduledIrrigationLitres != null) waterBalanceExplanation.push(`Scheduled irrigation volume: ${scheduledIrrigationLitres.toLocaleString("en-IN")} L (min of recommended vs available).`);
    if (waterDeficitLitres != null && waterDeficitLitres > 0) waterBalanceExplanation.push(`Remaining water deficit: ${waterDeficitLitres.toLocaleString("en-IN")} L (${waterDeficitMm?.toFixed(2)} mm) — recommended exceeds available supply.`);
    else if (waterDeficitLitres != null) waterBalanceExplanation.push(`Remaining water deficit: 0 L — available water meets the recommended requirement.`);

    // Save to prediction history if farm record available
    if (farmRecordId) {
       try {
        await query(
          `INSERT INTO ml_prediction_history (farm_id, farm_record_id, crop_type, input_features, prediction_value, irrigation_needed, prediction_label, confidence, probabilities, missing_features, provisional_label, label_rule, note, source, scenario_name, irrigation_amount_mm, water_litres, irrigation_probability, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'manual',NULL,$14,$15,$16,NOW())`,
          [farmer.farmerId, farmRecordId, cropName ?? null, JSON.stringify(mlFeatures),
           mlResult.ok ? (mlResult.irrigation_required === true ? 1 : 0) : null,
           mlResult.ok ? mlResult.irrigation_required : null,
           mlResult.ok ? mlResult.prediction_label ?? (mlResult.irrigation_required === true ? "Irrigation needed" : "Irrigation not needed") : null,
           mlResult.ok ? mlResult.irrigation_probability : null,
           mlResult.ok ? JSON.stringify({ probability: mlResult.irrigation_probability }) : null,
           JSON.stringify(mlMissing),
           true, bundleLabelRule(), mlResult.ok ? mlResult.note : "Manual multi-factor assessment.",
           mlResult.ok ? mlResult.irrigation_amount_mm ?? null : null,
           mlResult.ok ? mlResult.water_litres ?? null : null,
           mlResult.ok ? mlResult.irrigation_probability : null]
        );
        // eslint-disable-next-line no-empty
      } catch { /* history save is best-effort */ }
    }

    // ── Detailed structured farmer explanation (Feature 4) ───────────────────
    const forecastRainVal = mlInputs.forecast_rainfall_mm != null ? Number(mlInputs.forecast_rainfall_mm) : null;
    const observedRainVal = mlInputs.rainfall_mm != null ? Number(mlInputs.rainfall_mm) : null;
    const airTempVal = mlInputs.air_temperature != null ? Number(mlInputs.air_temperature) : null;
    const humidityVal = mlInputs.air_humidity != null ? Number(mlInputs.air_humidity) : null;
    const soilMoistureVal = mlInputs.soil_moisture != null ? Number(mlInputs.soil_moisture) : null;

    const soilConditionSummary =
      soilMoistureVal != null
        ? `Current soil moisture is ${soilMoistureVal.toFixed(1)}% (${soilMoistureVal < 30 ? "dry — below 30% stress threshold" : soilMoistureVal > 70 ? "wet — above 70%, drainage needed" : "moderate — between 30% and 70%"}).`
        : "Current soil moisture was not provided.";

    const cropRequirementSummary = `${cropName ?? "Selected crop"} (${growthStage ?? "unspecified growth stage"}): ${fao.available && fao.etc_mm != null ? `estimated crop water demand ETc is ${fao.etc_mm.toFixed(1)} mm/day (Kc=${fao.kc?.toFixed(2) ?? "—"})` : totalCropWaterReqMm != null ? `estimated water demand is ${totalCropWaterReqMm.toFixed(1)} mm` : "crop water requirement pending inputs"}.`;

    const weatherParts: string[] = [];
    if (airTempVal != null) weatherParts.push(`Temperature ${airTempVal.toFixed(1)}°C`);
    if (humidityVal != null) weatherParts.push(`Humidity ${humidityVal.toFixed(0)}%`);
    if (observedRainVal != null) weatherParts.push(`Observed rain today ${observedRainVal.toFixed(1)} mm`);
    if (forecastRainVal != null) weatherParts.push(`24h forecast rain ${forecastRainVal.toFixed(1)} mm`);
    if (et0 != null) weatherParts.push(`ET₀ ${et0.toFixed(2)} mm/day`);
    const weatherSummary = weatherParts.length > 0 ? weatherParts.join(" · ") : "Live weather inputs partially unavailable.";

    const rainForecastNote =
      forecastRainVal != null && forecastRainVal >= 10
        ? `Heavy rainfall (${forecastRainVal.toFixed(1)} mm) is forecast, so postponing irrigation is recommended. Forecast rainfall has NOT occurred yet — recheck actual rain and soil moisture before skipping permanently.`
        : forecastRainVal != null && forecastRainVal >= 3
          ? `Moderate rainfall (${forecastRainVal.toFixed(1)} mm) is forecast, which may reduce irrigation volume. Do NOT assume forecast rain has already fallen.`
          : "Expected rainfall is insufficient to replace irrigation. Forecast rainfall is never counted as already fallen.";

    const availableWaterSummary =
      actualAvailableWaterL != null
        ? `${actualAvailableWaterL.toLocaleString("en-IN")} L usable today (minimum of available supply, tank level, daily supply, and pumping capacity).`
        : "Available daily water capacity is not configured yet.";

    const recommendedQtySummary =
      recommendedIrrigationLitres != null
        ? `Recommended: ${recommendedIrrigationLitres.toLocaleString("en-IN")} L (${recommendedIrrigationMm?.toFixed(1) ?? "—"} mm). Scheduled today: ${scheduledIrrigationLitres != null ? `${scheduledIrrigationLitres.toLocaleString("en-IN")} L` : "—"}.`
        : "Recommended water volume unavailable without field area and water requirement.";

    const deficitSummary =
      waterDeficitLitres != null && waterDeficitLitres > 0
        ? `Estimated water deficit is ${waterDeficitLitres.toLocaleString("en-IN")} L (${waterDeficitMm?.toFixed(1) ?? "—"} mm) because recommended need exceeds usable water capacity.`
        : waterDeficitLitres === 0
          ? "No water deficit (0 L) — usable water covers the recommended irrigation need."
          : "Water deficit could not be estimated until usable water capacity and field area are provided.";

    const nextSteps: string[] = [];
    if (decision === "irrigate") {
      nextSteps.push("Click Generate Irrigation Schedule below to create morning and evening watering slots tailored to your flow rate.");
      if (waterDeficitLitres != null && waterDeficitLitres > 0) {
        nextSteps.push("Available water is less than full demand — prioritize critical root-zone watering and recheck soil moisture tomorrow.");
      }
      nextSteps.push("Mark each session Completed or Missed in the timetable after watering so water balance stays accurate.");
    } else if (decision === "delay_rain") {
      nextSteps.push(`Wait until ${nextCheck} and check actual rainfall and soil moisture before irrigating.`);
      nextSteps.push("If forecast rain does not occur, re-run assessment and generate a schedule immediately.");
    } else if (decision === "no_action" || decision === "excess_moisture") {
      nextSteps.push("Do not irrigate right now to avoid water waste or waterlogging.");
      nextSteps.push(`Recheck soil moisture around ${nextCheck}.`);
    } else if ((decision as string) === "monitor") {
      nextSteps.push("Inspect field topsoil moisture manually today and re-run assessment tomorrow.");
    } else {
      nextSteps.push("Ensure soil moisture and farm details are available, then run assessment again.");
    }

    if (farmRecordId != null && (mlResult.ok || mlInputs.soil_moisture != null)) {
      void evaluateAndDispatchAlertsForField(farmer.farmerId, {
        farmRecordId,
        farmName: farmName || `Farm #${farmRecordId}`,
        cropName,
        soilMoisture: typeof mlInputs.soil_moisture === "number" ? mlInputs.soil_moisture : null,
        airTemperature: typeof airTemp === "number" ? airTemp : null,
        forecastRainMm: typeof fcRain === "number" ? fcRain : null,
        mlIrrigationRequired: mlResult.ok ? (mlResult.irrigation_required ?? null) : null,
        mlConfidence: mlResult.ok ? (mlResult.irrigation_probability ?? null) : null,
        recommendedLitres: recommendedIrrigationLitres ?? null,
        recommendedMm: recommendedIrrigationMm ?? null,
      }).catch(() => undefined);
    }

    return NextResponse.json({
      ok: true,
      decision, priority, headline, summary, next_check: nextCheck,
      explanation: {
        why_decision: summary,
        soil_condition: soilConditionSummary,
        crop_requirement: cropRequirementSummary,
        weather_summary: weatherSummary,
        rain_forecast_note: rainForecastNote,
        available_water_summary: availableWaterSummary,
        recommended_quantity_summary: recommendedQtySummary,
        deficit_summary: deficitSummary,
        next_steps: nextSteps,
      },
      ml: { ...mlResult, features_used: mlFeatures, missing: mlMissing, core_missing: mlCoreMissing,
        source: mlResult.ok ? "trained ML model" : "unavailable",
        confidence: mlResult.ok ? mlResult.irrigation_probability : null,
        prediction_source: mlResult.ok
          ? (mlResult.irrigation_required === true ? "ML Model — Irrigation Required" : "ML Model — Irrigation Not Required")
          : (mlResult.error || "Prediction unavailable") },
      fao,
      water: {
        total_crop_water_requirement_mm: totalCropWaterReqMm != null ? parseFloat(totalCropWaterReqMm.toFixed(2)) : null,
        total_crop_water_requirement_basis: totalCropWaterReqBasis,
        effective_rainfall_mm: effectiveRainMm != null ? parseFloat(effectiveRainMm.toFixed(2)) : null,
        existing_soil_water_mm: existingSoilWaterMm != null ? parseFloat(existingSoilWaterMm.toFixed(2)) : null,
        existing_soil_water_basis: existingSoilWaterBasis,
        net_irrigation_requirement_mm: netIrrigationReqMm != null ? parseFloat(netIrrigationReqMm.toFixed(2)) : null,
        recommended_mm: recommendedIrrigationMm != null ? parseFloat(recommendedIrrigationMm.toFixed(2)) : null,
        recommended_litres: recommendedIrrigationLitres != null ? parseFloat(recommendedIrrigationLitres.toFixed(0)) : null,
        scheduled_mm: scheduledIrrigationMm != null ? parseFloat(scheduledIrrigationMm.toFixed(2)) : null,
        scheduled_litres: scheduledIrrigationLitres != null ? parseFloat(scheduledIrrigationLitres.toFixed(0)) : null,
        actual_available_water_litres: actualAvailableWaterL != null ? parseFloat(actualAvailableWaterL.toFixed(0)) : null,
        water_deficit_litres: waterDeficitLitres != null ? parseFloat(waterDeficitLitres.toFixed(0)) : null,
        water_deficit_mm: waterDeficitMm != null ? parseFloat(waterDeficitMm.toFixed(2)) : null,
        basis: mlResult.ok ? "trained regressor (Extra Trees)" : fao.available ? "FAO-56 gross requirement (indicative)" : "unavailable",
        explanation: waterBalanceExplanation,
        assumption: "Litres = mm × field area (acres) × 4046.86. 1 mm over 1 acre = 4,046.86 L. Model estimate only — not a guaranteed prescription.",
      },
      reasons,
      inputs: {
        farm: { name: farmName, crop: cropName, growth_stage: growthStage, soil_type: soilType, area_acres: areaAcres, location },
        ml_inputs_required: mlMissing,
        advanced_inputs_provided: {
          soil: { ph: body.soil_ph, ec: body.soil_ec, nitrogen: body.soil_nitrogen, phosphorus: body.soil_phosphorus, potassium: body.soil_potassium, organic_matter: body.soil_organic_matter, texture: body.soil_texture, depth_cm: body.soil_depth_cm, drainage: body.soil_drainage },
          weather: { temp_max: body.air_temperature_max, temp_min: body.air_temperature_min, wind_direction: body.wind_direction, solar_radiation: body.solar_radiation, cloud_cover: body.cloud_cover, pressure: body.atmospheric_pressure, dew_point: body.dew_point, rainfall_3d: body.rainfall_last_3d, rainfall_7d: body.rainfall_last_7d },
          water: { source: waterSource, available_qty: availableWaterQtyVal, storage: waterStorageCapVal, tank_level: tankWaterLevelVal, daily_supply_l: dailyWaterSupplyVal, flow_rate_lpm: waterFlowRateLpmVal, pumping_hours_per_day: availablePumpingHoursVal, application_rate_mm_h: waterAppRateVal, system: irrigationSystemVal, efficiency: rawEfficiencyVal, pump_capacity_hp: body.pump_capacity_hp ?? savedWater?.pump_capacity_hp ?? null },
          last_irrigation: { date: resolvedLastDateStr, quantity_mm: resolvedLastMm, quantity_litres: resolvedLastLitres, duration_min: resolvedLastDuration, elapsed_hours: elapsedHoursSinceLast, elapsed_days: elapsedDaysSinceLast, not_irrigated_yet: savedNotIrrigated },
        },
      },
      computed_at: new Date().toISOString(),
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01" || code === "42703") {
      return NextResponse.json({ ok: false, error: "Database needs migrations. Run: npm run migrate", decision: "insufficient_data" }, { status: 503 });
    }
    console.error("[irrigation-assess]", err);
    return NextResponse.json({ ok: false, error: "Assessment failed." }, { status: 500 });
  }
}

function bundleLabelRule(): string | null {
  try {
    return "Trained LightGBM classifier (threshold 0.30) + Extra Trees regressor. Not scientifically validated ground truth.";
  } catch { return null; }
}
