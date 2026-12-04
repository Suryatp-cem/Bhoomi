/**
 * /api/irrigation-recommend
 *
 * Unified multi-condition irrigation recommendation endpoint.
 * Combines:
 *   1. LightGBM + Extra Trees trained bundle (/predict-irrigation in ML service)
 *   2. Sensor readings (moisture trend, soil temp, humidity, EC, pH)
 *   3. Weather (OpenWeatherMap current + Open-Meteo ET₀ + forecast rain)
 *   4. FAO-56 agronomic calculation (ETc = ET₀ × Kc)
 *   5. Irrigation schedule history (last completed, pending)
 *   6. Moisture trend (last 5 valid readings)
 *
 * Returns a structured recommendation object with:
 *   - decision: "irrigate" | "monitor" | "no_action"
 *   - reasons[]: human-readable explanation cards
 *   - ml result (classifier + regressor)
 *   - water_estimate (ML mm + litres)
 *   - fao_estimate (ETc-based mm + litres, provisional)
 *   - frequency suggestion
 *   - next_check date
 *   - suggested_schedule_date/time
 *   - full inputs (sourced, never fabricated)
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { findKc, convertAreaToSqm } from "@/lib/waterRequirementParams";
import { getCurrentWeather, getWeatherForecast, geocodeLocation, isWeatherConfigured } from "@/lib/weather";
import { fetchMlService } from "@/lib/mlClient";

const ACRE_TO_SQM = 4046.86;

// ─── Types ───────────────────────────────────────────────────────────────────

type FarmRecord = {
  id: number; farm_id: number; farm_name: string | null; crop_name: string | null;
  location: string | null; planting_date: string | null; growth_stage: string | null;
  soil_type: string | null; farm_area: string | null; area_unit: string | null;
  soil_water_mm_per_m: number | null; root_depth_m: number | null;
  depletion_fraction: number | null; irrigation_efficiency: number | null;
};
type FarmProfile = {
  id: number; farm_name: string | null; farm_location: string | null;
  village: string | null; district: string | null; state: string | null;
  latitude: number | null; longitude: number | null; farm_area: string | null; area_unit: string | null;
};
type SensorReading = {
  moisture: number | null; soil_temperature: number | null; air_temperature: number | null;
  humidity: number | null; rainfall: number | null; ec: number | null; ph: number | null;
  recorded_at: string;
};
type WeatherRow = {
  temperature: number | null; humidity: number | null; pressure: number | null;
  wind_speed: number | null; rainfall_mm: number | null; recorded_at: string | null; city: string | null;
};
type ScheduleRow = {
  id: number; status: string; scheduled_date: string | null; suggested_at: string;
  crop_name: string | null; soil_moisture_at_prediction: number | null;
  irrigation_amount_mm: number | null; completed_at: string | null; created_at: string;
};

type ReasonCard = {
  key: string; title: string; value: string | null; unit: string | null;
  relevance: string; source: string; color: "red" | "amber" | "green" | "gray";
};

export type IrrigationRecommendation = {
  ok: boolean;
  decision: "irrigate" | "monitor" | "no_action" | "insufficient_data";
  headline: string;
  summary: string;
  reasons: ReasonCard[];
  ml: {
    available: boolean; irrigation_required: boolean | null;
    irrigation_probability: number | null; irrigation_probability_pct: number | null;
    irrigation_amount_mm: number | null; water_litres: number | null;
    threshold: number | null; warnings: string[]; error: string | null;
  };
  fao: {
    available: boolean; et0_mm: number | null; kc: number | null; etc_mm: number | null;
    effective_rain_mm: number | null; net_irrigation_mm: number | null;
    gross_irrigation_mm: number | null; gross_litres: number | null;
    provisional: boolean; notes: string[]; error: string | null;
  };
  sensors: {
    moisture: number | null; moisture_source: string | null; moisture_age_min: number | null;
    soil_temperature: number | null; air_temperature: number | null; humidity: number | null;
    rainfall: number | null; ec: number | null; ph: number | null;
    trend: "drying" | "stable" | "wetting" | null; trend_readings: number;
    last_updated: string | null;
  };
  weather: {
    temperature: number | null; humidity: number | null; wind_speed: number | null;
    current_rain_mm: number | null; forecast_rain_mm: number | null;
    forecast_temperature: number | null; et0_mm: number | null;
    source: string | null; recorded_at: string | null;
  };
  farm: {
    name: string | null; crop: string | null; growth_stage: string | null;
    soil_type: string | null; area_acres: number | null; location: string | null;
  };
  schedule: {
    pending_id: number | null; last_completed_at: string | null;
    days_since_last_irrigation: number | null;
    suggested_date: string | null; suggested_time: string | null;
    frequency_note: string | null; next_check: string | null;
  };
  inputs_summary: Record<string, { value: unknown; source: string; unit: string | null }>;
  computed_at: string;
  error: string | null;
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function areaToAcres(area: string | null, unit: string | null): number | null {
  if (!area) return null;
  const val = parseFloat(area);
  if (!Number.isFinite(val) || val <= 0) return null;
  const u = (unit || "acres").toLowerCase();
  if (u === "hectare" || u === "hectares") return val * 2.47105;
  if (u === "sqm" || u === "m2" || u === "square meter") return val / ACRE_TO_SQM;
  if (u === "cents" || u === "cent") return val / 100;
  return val;
}

function daysAgo(iso: string | null): number | null {
  if (!iso) return null;
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 0) return null;
  return Math.floor(ms / (1000 * 60 * 60 * 24));
}

function minutesAgo(iso: string | null): number | null {
  if (!iso) return null;
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 0) return null;
  return Math.floor(ms / 60000);
}

function effectiveRainfall(rainMm: number): number {
  if (rainMm <= 0) return 0;
  const pe = rainMm <= 70 ? 0.6 * rainMm - 10 : 0.8 * rainMm - 24;
  return Math.max(0, Math.min(rainMm, pe));
}

function addDays(date: Date, n: number): string {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d.toISOString().split("T")[0];
}

/** Build location queries for geocoding */
function locationQueries(farm: FarmProfile, recordLoc: string | null): string[] {
  const parts = [recordLoc, farm.farm_location, farm.village, farm.district, farm.state]
    .map((p) => (p || "").trim()).filter(Boolean);
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (q: string) => {
    const c = q.trim(); if (c && !seen.has(c.toLowerCase())) { seen.add(c.toLowerCase()); out.push(c); }
  };
  if (parts[0]) push([...parts, "India"].join(", "));
  if (farm.village && farm.district) push([farm.village, farm.district, farm.state, "India"].filter(Boolean).join(", "));
  if (farm.district) push([farm.district, farm.state, "India"].filter(Boolean).join(", "));
  return out;
}

async function resolveCoords(farm: FarmProfile, recordLoc: string | null) {
  if (farm.latitude != null && farm.longitude != null) return { lat: Number(farm.latitude), lon: Number(farm.longitude) };
  for (const q of locationQueries(farm, recordLoc)) {
    try { const g = await geocodeLocation(q); if (g) return { lat: g.lat, lon: g.lon }; } catch { /* continue */ }
  }
  return null;
}

async function fetchOpenMeteoEt0(lat: number, lon: number) {
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=et0_fao_evapotranspiration,precipitation_sum,temperature_2m_max,windspeed_10m_max&timezone=auto&forecast_days=2&past_days=1`;
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    const j = (await res.json()) as { daily?: { time?: string[]; et0_fao_evapotranspiration?: (number | null)[]; precipitation_sum?: (number | null)[]; temperature_2m_max?: (number | null)[]; windspeed_10m_max?: (number | null)[] } };
    const d = j?.daily;
    if (!d?.time || !d.et0_fao_evapotranspiration) return null;
    // Today's ET0
    const today = new Date().toISOString().split("T")[0];
    const todayIdx = d.time.findIndex((t) => t === today);
    const tomorrowIdx = d.time.findIndex((t) => t === addDays(new Date(), 1));
    const idx = todayIdx >= 0 ? todayIdx : d.time.length - 1;
    const et0 = d.et0_fao_evapotranspiration[idx];
    const rain = d.precipitation_sum?.[idx];
    const forecastRain = tomorrowIdx >= 0 ? d.precipitation_sum?.[tomorrowIdx] : null;
    const forecastTemp = tomorrowIdx >= 0 ? d.temperature_2m_max?.[tomorrowIdx] : null;
    return {
      et0_mm: typeof et0 === "number" ? et0 : null,
      today_rain_mm: typeof rain === "number" ? rain : null,
      forecast_rain_mm: typeof forecastRain === "number" ? forecastRain : null,
      forecast_temperature: typeof forecastTemp === "number" ? forecastTemp : null,
    };
  } catch { return null; }
}

/** Determine moisture trend from last N readings */
function moistureTrend(readings: { moisture: number | null }[]): "drying" | "stable" | "wetting" | null {
  const vals = readings.map((r) => r.moisture).filter((v): v is number => v != null && Number.isFinite(v));
  if (vals.length < 2) return null;
  const first = vals[vals.length - 1]; // oldest
  const last = vals[0]; // newest
  const diff = last - first;
  if (diff < -3) return "drying";
  if (diff > 3) return "wetting";
  return "stable";
}

/** Suggested irrigation frequency in days based on crop, stage, soil type */
function irrigationFrequencyNote(crop: string | null, stage: string | null, soil: string | null, et0: number | null): { days: number | null; note: string } {
  const c = (crop || "").toLowerCase();
  const s = (stage || "").toLowerCase();
  const soil_ = (soil || "").toLowerCase();
  // Rice needs frequent water
  if (c.includes("rice") || c.includes("paddy")) return { days: 2, note: "Rice needs frequent irrigation (every 2–3 days). Maintain shallow flooding where possible." };
  // Coconut / banana — once a week typical
  if (c.includes("coconut") || c.includes("palm")) return { days: 7, note: "Coconut palms typically need irrigation every 5–10 days depending on rainfall and season." };
  if (c.includes("banana")) return { days: 4, note: "Bananas need irrigation every 3–5 days during dry weather." };
  if (c.includes("pepper")) return { days: 5, note: "Pepper needs irrigation every 4–7 days; reduce during monsoon." };
  if (c.includes("vegetable")) {
    if (s.includes("newly") || s.includes("seedling")) return { days: 2, note: "Newly planted vegetables need irrigation every 1–2 days until established." };
    return { days: 3, note: "Vegetables generally need irrigation every 2–4 days." };
  }
  // Sandy soil dries faster
  if (soil_.includes("sandy")) return { days: 2, note: "Sandy soil drains quickly. Check moisture every 1–2 days and irrigate when dry." };
  // General
  if (et0 != null && et0 > 6) return { days: 2, note: "High evapotranspiration today — check soil moisture every 1–2 days." };
  if (et0 != null && et0 > 4) return { days: 3, note: "Moderate evapotranspiration — check soil every 2–3 days." };
  return { days: 3, note: "Without specific crop data, check soil moisture every 2–4 days and irrigate when it drops below 30–40%." };
}

/** Determine suggested irrigation date/time */
function suggestSchedule(forecastRainMm: number | null, et0Mm: number | null): { date: string; time: string; note: string } {
  const now = new Date();
  // If heavy rain expected today/tomorrow, suggest day after
  if (forecastRainMm != null && forecastRainMm >= 10) {
    return { date: addDays(now, 2), time: "06:00", note: "Significant rain is expected. Suggested schedule is 2 days from now to allow rainfall to contribute first." };
  }
  if (forecastRainMm != null && forecastRainMm >= 5) {
    return { date: addDays(now, 1), time: "06:00", note: "Some rain is forecast. Suggested schedule is tomorrow morning after checking actual rainfall." };
  }
  // Early morning preferred
  return { date: addDays(now, 0), time: "06:00", note: "Irrigate early morning to reduce evaporation losses." };
}

// ─── Main Handler ─────────────────────────────────────────────────────────────

export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const url = new URL(req.url);
    const farmRecordIdRaw = url.searchParams.get("farmRecordId");
    const manualMoisture = url.searchParams.get("soilMoisture");

    const farmId = farmer.farmerId;

    // ── Load farm profile ────────────────────────────────────────────────────
    const farm = await queryOne<FarmProfile>(
      "SELECT id, farm_name, farm_location, village, district, state, latitude, longitude, farm_area, area_unit FROM farms WHERE id=$1",
      [farmId]
    );
    if (!farm) return NextResponse.json({ ok: false, error: "No farm found." }, { status: 404 });

    // ── Resolve farm record ──────────────────────────────────────────────────
    let record: FarmRecord | null = null;
    if (farmRecordIdRaw && farmRecordIdRaw !== "") {
      const rid = parseInt(farmRecordIdRaw, 10);
      if (Number.isFinite(rid) && rid > 0) {
        record = await queryOne<FarmRecord>(
          `SELECT id, farm_id, farm_name, crop_name, location, planting_date, growth_stage, soil_type, farm_area, area_unit,
                  soil_water_mm_per_m, root_depth_m, depletion_fraction, irrigation_efficiency
             FROM crop_history WHERE id=$1 AND farm_id=$2`,
          [rid, farmId]
        );
      }
    }
    if (!record) {
      // Fall back to first record for this farm
      record = await queryOne<FarmRecord>(
        `SELECT id, farm_id, farm_name, crop_name, location, planting_date, growth_stage, soil_type, farm_area, area_unit,
                soil_water_mm_per_m, root_depth_m, depletion_fraction, irrigation_efficiency
           FROM crop_history WHERE farm_id=$1 ORDER BY id DESC LIMIT 1`,
        [farmId]
      );
    }

    const farmRecordId = record?.id ?? null;
    const cropName = record?.crop_name ?? null;
    const growthStage = record?.growth_stage ?? null;
    const soilType = record?.soil_type ?? null;
    const farmArea = record?.farm_area ?? farm.farm_area ?? null;
    const areaUnit = record?.area_unit ?? farm.area_unit ?? null;
    const areaAcres = areaToAcres(farmArea, areaUnit);
    const recordLocation = record?.location ?? null;

    // ── Load sensor readings (last 5 valid readings for trend) ───────────────
    const sensorScope = farmRecordId != null
      ? "farm_id=$1 AND farm_record_id=$2"
      : "farm_id=$1 AND farm_record_id IS NULL";
    const sensorParams = farmRecordId != null ? [farmId, farmRecordId] : [farmId];

    const recentReadings = await query<SensorReading>(
      `SELECT moisture, soil_temperature, air_temperature, humidity, rainfall, NULL::double precision AS ec, NULL::double precision AS ph, recorded_at
         FROM sensor_readings
        WHERE ${sensorScope} AND status='valid'
        ORDER BY recorded_at DESC LIMIT 5`,
      sensorParams
    ).catch(() => [] as SensorReading[]);

    const latestReading = recentReadings[0] ?? null;
    const trend = moistureTrend(recentReadings);
    const readingAgeMin = minutesAgo(latestReading?.recorded_at ?? null);

    // Manual soil moisture overrides sensor if provided
    let soilMoistureVal: number | null = null;
    let soilMoistureSource = "not available";
    if (manualMoisture !== null && manualMoisture !== "") {
      const mv = parseFloat(manualMoisture);
      if (Number.isFinite(mv) && mv >= 0 && mv <= 100) {
        soilMoistureVal = mv;
        soilMoistureSource = "manual entry by farmer";
      }
    } else if (latestReading?.moisture != null) {
      soilMoistureVal = Number(latestReading.moisture);
      soilMoistureSource = readingAgeMin != null
        ? `sensor_readings (${readingAgeMin} min ago)`
        : "sensor_readings (latest valid)";
    }

    // ── Load weather from DB ─────────────────────────────────────────────────
    const weatherScope = farmRecordId != null
      ? "farm_id=$1 AND farm_record_id=$2 AND city IS NOT NULL"
      : "farm_id=$1 AND farm_record_id IS NULL AND city IS NOT NULL";
    const dbWeather = await queryOne<WeatherRow>(
      `SELECT temperature, humidity, pressure, wind_speed, rainfall_mm, recorded_at, city
         FROM weather_records WHERE ${weatherScope}
         ORDER BY recorded_at DESC LIMIT 1`,
      sensorParams
    ).catch(() => null);

    // ── Fetch live weather (if configured) ───────────────────────────────────
    let liveWeather: Awaited<ReturnType<typeof getCurrentWeather>> | null = null;
    let liveWeatherForecast: Awaited<ReturnType<typeof getWeatherForecast>> | null = null;
    if (isWeatherConfigured()) {
      const coords = await resolveCoords(farm, recordLocation);
      if (coords) {
        [liveWeather, liveWeatherForecast] = await Promise.allSettled([
          getCurrentWeather(coords.lat, coords.lon),
          getWeatherForecast(coords.lat, coords.lon),
        ]).then(([a, b]) => [
          a.status === "fulfilled" ? a.value : null,
          b.status === "fulfilled" ? b.value : null,
        ]);
      }
    }

    // ── Fetch Open-Meteo ET₀ ─────────────────────────────────────────────────
    let openMeteoData: { et0_mm: number | null; today_rain_mm: number | null; forecast_rain_mm: number | null; forecast_temperature: number | null } | null = null;
    const coords2 = await resolveCoords(farm, recordLocation);
    if (coords2) {
      openMeteoData = await fetchOpenMeteoEt0(coords2.lat, coords2.lon);
    }

    // Build resolved weather values (priority: live > db > open-meteo)
    const weather = {
      temperature: liveWeather?.temperature ?? (Number(dbWeather?.temperature ?? null) || null),
      humidity: liveWeather?.humidity ?? (Number(dbWeather?.humidity ?? null) || null),
      wind_speed: liveWeather?.windSpeed ?? (Number(dbWeather?.wind_speed ?? null) || null),
      current_rain_mm: liveWeather?.rainMm ?? (Number(dbWeather?.rainfall_mm ?? null) || (openMeteoData?.today_rain_mm ?? null)),
      et0_mm: openMeteoData?.et0_mm ?? null,
      forecast_rain_mm: null as number | null,
      forecast_temperature: null as number | null,
      source: liveWeather ? "OpenWeatherMap live" : dbWeather ? "weather_records (cached)" : "unavailable",
      recorded_at: dbWeather?.recorded_at ?? null,
    };

    // Forecast from OWM forecast or Open-Meteo
    if (liveWeatherForecast) {
      const next24 = (liveWeatherForecast.list ?? []).slice(0, 8);
      weather.forecast_rain_mm = next24.reduce((sum, item) => sum + (item.rainMm ?? 0), 0);
      weather.forecast_temperature = next24[0]?.temp ?? null;
    }
    if (weather.forecast_rain_mm == null) weather.forecast_rain_mm = openMeteoData?.forecast_rain_mm ?? null;
    if (weather.forecast_temperature == null) weather.forecast_temperature = openMeteoData?.forecast_temperature ?? null;

    // ── Load irrigation schedule history ─────────────────────────────────────
    const schedules = await query<ScheduleRow>(
      `SELECT id, status, scheduled_date, suggested_at, crop_name, soil_moisture_at_prediction, irrigation_amount_mm, completed_at, created_at
         FROM irrigation_schedules WHERE farmer_id=$1 ORDER BY created_at DESC LIMIT 10`,
      [farmer.farmerId]
    ).catch(() => [] as ScheduleRow[]);

    const pendingSchedule = schedules.find((s) => ["suggested", "scheduled", "confirmed"].includes(s.status));
    const lastCompleted = schedules.find((s) => s.status === "completed");
    const daysSinceIrrigation = daysAgo(lastCompleted?.completed_at ?? null);

    // ── Call LightGBM + Extra Trees ML service ───────────────────────────────
    type MlResult = { ok: boolean; irrigation_required?: boolean; irrigation_probability?: number; irrigation_probability_pct?: number; irrigation_amount_mm?: number; water_litres?: number; threshold?: number; warnings?: string[]; error?: string };
    let mlResult: MlResult = { ok: false, error: "ML service not called (missing required inputs)" };

    // ML requires soil_moisture — use manual or sensor value
    if (soilMoistureVal != null && cropName && growthStage && soilType && areaAcres) {
      const soilTemp = latestReading?.soil_temperature ?? latestReading?.air_temperature ?? weather.temperature ?? 25;
      const airTemp = weather.temperature ?? latestReading?.air_temperature ?? 25;
      const humidity = weather.humidity ?? latestReading?.humidity ?? 60;
      const rainfall = weather.current_rain_mm ?? 0;
      const forecastRain = weather.forecast_rain_mm ?? 0;
      const windSpeed = weather.wind_speed ?? 2;
      const forecastTemp = weather.forecast_temperature ?? airTemp;
      const et0 = weather.et0_mm ?? 4;

      const mlPayload = {
        crop_type: cropName,
        growth_stage: growthStage,
        soil_type: soilType,
        field_area_acres: areaAcres,
        soil_moisture: soilMoistureVal,
        soil_temperature: soilTemp,
        air_temperature: airTemp,
        air_humidity: humidity,
        rainfall_mm: rainfall,
        forecast_rainfall_mm: forecastRain,
        wind_speed: windSpeed,
        forecast_temperature: forecastTemp,
        et0_mm: et0,
      };

      try {
        const r = await fetchMlService("/predict-irrigation", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(mlPayload),
        }, 10000);
        const j = (await r.json().catch(() => ({}))) as MlResult;
        mlResult = r.ok && j.ok ? j : { ok: false, error: (j as { detail?: string }).detail ?? j.error ?? "ML prediction failed" };
      } catch (e) {
        mlResult = { ok: false, error: e instanceof Error && e.name === "AbortError" ? "ML service timed out" : "ML service unavailable" };
      }
    } else {
      const missing = [];
      if (soilMoistureVal == null) missing.push("soil moisture");
      if (!cropName) missing.push("crop type");
      if (!growthStage) missing.push("growth stage");
      if (!soilType) missing.push("soil type");
      if (!areaAcres) missing.push("field area");
      mlResult.error = `ML prediction requires: ${missing.join(", ")}`;
    }

    // ── FAO-56 ETc calculation ────────────────────────────────────────────────
    type FaoResult = { available: boolean; et0_mm: number | null; kc: number | null; etc_mm: number | null; effective_rain_mm: number | null; net_irrigation_mm: number | null; gross_irrigation_mm: number | null; gross_litres: number | null; provisional: boolean; notes: string[]; error: string | null };
    let fao: FaoResult = { available: false, et0_mm: null, kc: null, etc_mm: null, effective_rain_mm: null, net_irrigation_mm: null, gross_irrigation_mm: null, gross_litres: null, provisional: true, notes: [], error: null };

    if (weather.et0_mm != null && cropName && growthStage) {
      const kcLookup = findKc(cropName, growthStage);
      if (kcLookup) {
        const etc = weather.et0_mm * kcLookup.entry.kc.value;
        const pe = effectiveRainfall(weather.current_rain_mm ?? 0);
        const net = Math.max(0, etc - pe);
        const eff = record?.irrigation_efficiency ?? 0.85;
        const gross = net / eff;
        const areaConv = areaAcres != null ? convertAreaToSqm(farmArea ?? "1", areaUnit ?? "acres") : null;
        const sqm = areaConv?.sqm ?? (areaAcres != null ? areaAcres * ACRE_TO_SQM : null);
        const litres = sqm != null ? gross * sqm : null;
        fao = {
          available: true,
          et0_mm: weather.et0_mm,
          kc: kcLookup.entry.kc.value,
          etc_mm: parseFloat(etc.toFixed(2)),
          effective_rain_mm: parseFloat(pe.toFixed(2)),
          net_irrigation_mm: parseFloat(net.toFixed(2)),
          gross_irrigation_mm: parseFloat(gross.toFixed(2)),
          gross_litres: litres != null ? parseFloat(litres.toFixed(0)) : null,
          provisional: true,
          notes: [`Kc=${kcLookup.entry.kc.value} (${kcLookup.entry.kc.source}, ${kcLookup.entry.kc.validationStatus})`, `ET₀=${weather.et0_mm.toFixed(2)} mm/day from Open-Meteo`, `ETc = ET₀ × Kc = ${etc.toFixed(2)} mm/day`, `Effective rainfall = ${pe.toFixed(2)} mm`, `Net irrigation needed = ETc − Pe = ${net.toFixed(2)} mm/day`],
          error: null,
        };
      } else {
        fao.error = `No Kc value configured for crop="${cropName}", stage="${growthStage}"`;
      }
    } else {
      fao.error = weather.et0_mm == null ? "ET₀ unavailable (no farm location or Open-Meteo unreachable)" : "Crop or growth stage missing";
    }

    // ── Build decision + reasons ──────────────────────────────────────────────
    const reasons: ReasonCard[] = [];

    // Soil moisture card
    if (soilMoistureVal != null) {
      const low = soilMoistureVal < 30;
      const high = soilMoistureVal > 65;
      reasons.push({
        key: "soil_moisture",
        title: "Soil Moisture",
        value: soilMoistureVal.toFixed(1),
        unit: "%",
        relevance: low ? "Soil is dry — crops may need water soon." : high ? "Soil has adequate moisture — no immediate irrigation needed." : "Soil moisture is moderate — monitor closely.",
        source: soilMoistureSource,
        color: low ? "red" : high ? "green" : "amber",
      });
    } else {
      reasons.push({ key: "soil_moisture", title: "Soil Moisture", value: null, unit: "%", relevance: "No soil moisture reading available. Please enter or measure the soil moisture to get a reliable recommendation.", source: "unavailable", color: "gray" });
    }

    // Moisture trend card
    if (trend && recentReadings.length >= 2) {
      reasons.push({
        key: "moisture_trend",
        title: "Moisture Trend",
        value: trend === "drying" ? "Drying ↓" : trend === "wetting" ? "Increasing ↑" : "Stable →",
        unit: null,
        relevance: trend === "drying" ? `Soil moisture has been decreasing (${recentReadings.length} readings). The field is becoming drier.` : trend === "wetting" ? "Recent readings show soil moisture is increasing, possibly from rain." : "Soil moisture is relatively stable.",
        source: `${recentReadings.length} sensor readings`,
        color: trend === "drying" ? "red" : trend === "wetting" ? "green" : "amber",
      });
    }

    // Weather card
    if (weather.temperature != null) {
      const hot = weather.temperature > 35;
      reasons.push({
        key: "air_temperature",
        title: "Air Temperature",
        value: weather.temperature.toFixed(1),
        unit: "°C",
        relevance: hot ? "High temperature increases water loss from the soil and crop. Irrigation may be needed sooner." : "Temperature is moderate — lower water demand.",
        source: weather.source ?? "weather",
        color: hot ? "red" : "green",
      });
    }

    // ET₀ card
    if (weather.et0_mm != null) {
      const highEt0 = weather.et0_mm > 5;
      reasons.push({
        key: "et0",
        title: "Water Loss (ET₀)",
        value: weather.et0_mm.toFixed(2),
        unit: "mm/day",
        relevance: highEt0 ? "High evapotranspiration today — the atmosphere is demanding a lot of water from the field." : "Lower evapotranspiration today — soil will stay moist longer.",
        source: "Open-Meteo (FAO-56 ET₀)",
        color: highEt0 ? "red" : "green",
      });
    }

    // Current rainfall card
    if (weather.current_rain_mm != null && weather.current_rain_mm > 0) {
      reasons.push({
        key: "current_rain",
        title: "Recent Rainfall",
        value: weather.current_rain_mm.toFixed(1),
        unit: "mm",
        relevance: `${weather.current_rain_mm >= 5 ? "Significant" : "Some"} recent rainfall — this may have added moisture to the soil.`,
        source: weather.source ?? "weather",
        color: "green",
      });
    }

    // Forecast rainfall card
    if (weather.forecast_rain_mm != null) {
      const heavy = weather.forecast_rain_mm >= 10;
      const moderate = weather.forecast_rain_mm >= 5;
      reasons.push({
        key: "forecast_rain",
        title: "Rain Forecast (24h)",
        value: weather.forecast_rain_mm.toFixed(1),
        unit: "mm",
        relevance: heavy ? "Heavy rain is expected in the next 24 hours. Consider waiting for natural rainfall before irrigating." : moderate ? "Some rain is expected — this may partially meet the crop's water need." : weather.forecast_rain_mm < 1 ? "No significant rain expected — crop will depend on stored soil moisture or irrigation." : "Light rain is forecast.",
        source: "weather forecast",
        color: heavy || moderate ? "green" : "amber",
      });
    }

    // Previous irrigation card
    if (lastCompleted) {
      reasons.push({
        key: "previous_irrigation",
        title: "Previous Irrigation",
        value: daysSinceIrrigation != null ? `${daysSinceIrrigation} days ago` : fmtDate(lastCompleted.completed_at),
        unit: null,
        relevance: daysSinceIrrigation != null && daysSinceIrrigation <= 1 ? "Irrigation was completed very recently — the soil may still have adequate moisture." : "Previous irrigation is on record.",
        source: "irrigation_schedules",
        color: daysSinceIrrigation != null && daysSinceIrrigation <= 1 ? "green" : "gray",
      });
    }

    // Pending schedule card
    if (pendingSchedule) {
      reasons.push({
        key: "pending_schedule",
        title: "Pending Irrigation",
        value: pendingSchedule.scheduled_date ?? "Not scheduled",
        unit: null,
        relevance: "An irrigation event is already scheduled. Mark it complete or cancel before creating a new one.",
        source: "irrigation_schedules",
        color: "amber",
      });
    }

    // FAO ETc card
    if (fao.available && fao.etc_mm != null) {
      reasons.push({
        key: "etc",
        title: "Estimated Crop Water Need (ETc)",
        value: fao.etc_mm.toFixed(2),
        unit: "mm/day",
        relevance: `Your ${cropName || "crop"} (${growthStage || "current stage"}) is estimated to need ${fao.etc_mm.toFixed(1)} mm of water today (ETc = ET₀ × Kc). This is an indicative estimate.`,
        source: `FAO-56 indicative Kc=${fao.kc?.toFixed(2) ?? "?"} (reference_unvalidated)`,
        color: "gray",
      });
    }

    // ── Final decision logic ──────────────────────────────────────────────────
    // Priority: ML result → FAO signal → soil moisture threshold → insufficient
    type Decision = "irrigate" | "monitor" | "no_action" | "insufficient_data";
    let decision: Decision = "insufficient_data";
    let headline = "Unable to Make a Reliable Recommendation";
    let summary = "Some key information is missing. Please provide soil moisture to get a recommendation.";

    const mlSays = mlResult.ok ? (mlResult.irrigation_required === true ? "irrigate" : "no_action") : null;
    const mlProb = mlResult.irrigation_probability ?? null;
    const heavyForecast = (weather.forecast_rain_mm ?? 0) >= 10;
    const someForecast = (weather.forecast_rain_mm ?? 0) >= 5;
    const lowMoisture = soilMoistureVal != null && soilMoistureVal < 30;
    const highMoisture = soilMoistureVal != null && soilMoistureVal > 65;
    const recentRain = (weather.current_rain_mm ?? 0) >= 5;
    const faoSaysIrrigate = fao.available && (fao.net_irrigation_mm ?? 0) > 1;

    if (soilMoistureVal == null && !mlResult.ok) {
      decision = "insufficient_data";
      headline = "Soil Moisture Needed";
      summary = "Please enter today's soil moisture reading to check whether irrigation is needed. Without this key measurement, a reliable recommendation cannot be made.";
    } else if (mlSays === "irrigate") {
      if (heavyForecast) {
        // ML says irrigate but heavy rain coming — recommend monitor
        decision = "monitor";
        headline = "Monitor Field — Rain Expected";
        summary = `The model suggests irrigation may be needed, but heavy rain is forecast (${weather.forecast_rain_mm?.toFixed(0)} mm). Wait for the rain and recheck soil moisture.`;
      } else {
        decision = "irrigate";
        headline = "Irrigation Recommended";
        summary = buildIrrigateSummary(soilMoistureVal, weather, daysSinceIrrigation, cropName);
      }
    } else if (mlSays === "no_action") {
      if (lowMoisture && faoSaysIrrigate && !recentRain && !someForecast) {
        // ML says no but soil very dry and FAO says irrigate — recommend monitor
        decision = "monitor";
        headline = "Monitor Field — Conditions Are Mixed";
        summary = "The prediction model indicates irrigation may not be immediately required, but the soil is quite dry and the estimated crop water demand is not being met. Check the field carefully.";
      } else {
        decision = "no_action";
        headline = "No Irrigation Needed Right Now";
        summary = buildNoActionSummary(soilMoistureVal, weather, daysSinceIrrigation, lastCompleted != null, cropName);
      }
    } else if (mlProb != null && mlProb >= 0.3 && mlProb < 0.5) {
      decision = "monitor";
      headline = "Monitor Your Field";
      summary = "Conditions are uncertain. The soil moisture and weather data do not give a clear result. Check the field manually before deciding.";
    } else if (soilMoistureVal != null && !mlResult.ok) {
      // ML unavailable — use simple thresholds as fallback, clearly labeled
      if (lowMoisture && !heavyForecast) {
        decision = "irrigate";
        headline = "Irrigation Likely Needed (Estimate)";
        summary = `Soil moisture is low (${soilMoistureVal.toFixed(0)}%) and the ML prediction service is unavailable. This estimate is based on soil moisture only. Start the prediction service for a more accurate result.`;
      } else if (highMoisture || recentRain || heavyForecast) {
        decision = "no_action";
        headline = "Irrigation Likely Not Needed";
        summary = "Soil moisture appears adequate or rainfall is expected. The ML prediction service is unavailable — this is an estimate only.";
      } else {
        decision = "monitor";
        headline = "Monitor Field (ML Unavailable)";
        summary = "The prediction service is unavailable. Based on available data, check the field manually.";
      }
    }

    // ── Frequency and scheduling ──────────────────────────────────────────────
    const { days: freqDays, note: freqNote } = irrigationFrequencyNote(cropName, growthStage, soilType, weather.et0_mm);
    const nextCheckDays = decision === "irrigate" ? 1 : freqDays ? Math.max(1, Math.floor(freqDays / 2)) : 2;
    const nextCheck = addDays(new Date(), nextCheckDays);
    const schedSugg = decision === "irrigate" ? suggestSchedule(weather.forecast_rain_mm, weather.et0_mm) : null;

    const result: IrrigationRecommendation = {
      ok: true,
      decision,
      headline,
      summary,
      reasons,
      ml: {
        available: mlResult.ok,
        irrigation_required: mlResult.ok ? (mlResult.irrigation_required ?? null) : null,
        irrigation_probability: mlResult.ok ? (mlResult.irrigation_probability ?? null) : null,
        irrigation_probability_pct: mlResult.ok ? (mlResult.irrigation_probability_pct ?? null) : null,
        irrigation_amount_mm: mlResult.ok ? (mlResult.irrigation_amount_mm ?? null) : null,
        water_litres: mlResult.ok ? (mlResult.water_litres ?? null) : null,
        threshold: mlResult.ok ? (mlResult.threshold ?? null) : null,
        warnings: mlResult.ok ? (mlResult.warnings ?? []) : [],
        error: mlResult.ok ? null : (mlResult.error ?? null),
      },
      fao,
      sensors: {
        moisture: soilMoistureVal,
        moisture_source: soilMoistureSource,
        moisture_age_min: readingAgeMin,
        soil_temperature: latestReading?.soil_temperature ?? null,
        air_temperature: latestReading?.air_temperature ?? null,
        humidity: latestReading?.humidity ?? null,
        rainfall: latestReading?.rainfall ?? null,
        ec: latestReading?.ec ?? null,
        ph: latestReading?.ph ?? null,
        trend,
        trend_readings: recentReadings.length,
        last_updated: latestReading?.recorded_at ?? null,
      },
      weather,
      farm: {
        name: record?.farm_name ?? farm.farm_name,
        crop: cropName,
        growth_stage: growthStage,
        soil_type: soilType,
        area_acres: areaAcres,
        location: recordLocation ?? ([farm.farm_location, farm.village, farm.district, farm.state].filter(Boolean).join(", ") || null),
      },
      schedule: {
        pending_id: pendingSchedule?.id ?? null,
        last_completed_at: lastCompleted?.completed_at ?? null,
        days_since_last_irrigation: daysSinceIrrigation,
        suggested_date: schedSugg?.date ?? null,
        suggested_time: schedSugg?.time ?? null,
        frequency_note: freqNote,
        next_check: nextCheck,
      },
      inputs_summary: {
        soil_moisture: { value: soilMoistureVal, source: soilMoistureSource, unit: "%" },
        soil_temperature: { value: latestReading?.soil_temperature ?? null, source: latestReading ? "sensor_readings" : "unavailable", unit: "°C" },
        air_temperature: { value: weather.temperature, source: weather.source ?? "unavailable", unit: "°C" },
        humidity: { value: weather.humidity, source: weather.source ?? "unavailable", unit: "%" },
        et0_mm: { value: weather.et0_mm, source: "Open-Meteo", unit: "mm/day" },
        current_rain_mm: { value: weather.current_rain_mm, source: weather.source ?? "unavailable", unit: "mm" },
        forecast_rain_mm: { value: weather.forecast_rain_mm, source: "weather forecast", unit: "mm" },
        wind_speed: { value: weather.wind_speed, source: weather.source ?? "unavailable", unit: "m/s" },
        crop_type: { value: cropName, source: "crop_history", unit: null },
        growth_stage: { value: growthStage, source: "crop_history", unit: null },
        soil_type: { value: soilType, source: "crop_history", unit: null },
        field_area_acres: { value: areaAcres, source: farmArea ? "farm record" : "unavailable", unit: "acres" },
      },
      computed_at: new Date().toISOString(),
      error: null,
    };

    return NextResponse.json(result);
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01" || code === "42703") {
      return NextResponse.json({ ok: false, error: "Database needs migrations. Run: npm run migrate", decision: "insufficient_data" }, { status: 503 });
    }
    console.error("[irrigation-recommend]", err);
    return NextResponse.json({ ok: false, error: "Failed to compute recommendation.", decision: "insufficient_data" }, { status: 500 });
  }
}

function fmtDate(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function buildIrrigateSummary(moisture: number | null, weather: { temperature: number | null; et0_mm: number | null; forecast_rain_mm: number | null; current_rain_mm: number | null }, daysSince: number | null, crop: string | null): string {
  const parts: string[] = [];
  if (moisture != null && moisture < 30) parts.push(`the soil moisture is low (${moisture.toFixed(0)}%)`);
  if (weather.temperature != null && weather.temperature > 32) parts.push(`the weather is warm (${weather.temperature.toFixed(0)}°C)`);
  if (weather.et0_mm != null && weather.et0_mm > 4) parts.push(`water is evaporating quickly (ET₀ ${weather.et0_mm.toFixed(1)} mm/day)`);
  if ((weather.forecast_rain_mm ?? 0) < 2) parts.push("no significant rain is expected");
  if (daysSince != null && daysSince > 5) parts.push(`the last irrigation was ${daysSince} days ago`);
  const baseReason = parts.length > 0 ? `because ${parts.slice(0, 3).join(", ")}` : "";
  return `Irrigation is recommended ${baseReason}${crop ? ` for your ${crop}` : ""}. The prediction model and field conditions both support this recommendation.`.trim().replace(/\s+/g, " ");
}

function buildNoActionSummary(moisture: number | null, weather: { current_rain_mm: number | null; forecast_rain_mm: number | null; temperature: number | null }, daysSince: number | null, hasHistory: boolean, crop: string | null): string {
  const parts: string[] = [];
  if (moisture != null && moisture > 50) parts.push(`the soil moisture is adequate (${moisture.toFixed(0)}%)`);
  if ((weather.current_rain_mm ?? 0) >= 5) parts.push(`it rained recently (${weather.current_rain_mm?.toFixed(0)} mm)`);
  if ((weather.forecast_rain_mm ?? 0) >= 5) parts.push(`rain is forecast (${weather.forecast_rain_mm?.toFixed(0)} mm in 24h)`);
  if (daysSince != null && daysSince <= 1) parts.push("irrigation was completed very recently");
  if (weather.temperature != null && weather.temperature < 25) parts.push("the weather is cool");
  const baseReason = parts.length > 0 ? `because ${parts.slice(0, 3).join(", ")}` : "";
  return `No irrigation is currently needed ${baseReason}${crop ? ` for your ${crop}` : ""}. Check the soil moisture again in the next day or two.`.trim().replace(/\s+/g, " ");
}
