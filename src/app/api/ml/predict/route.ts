export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

type LatestRow = { v: number | null; at: string | null };
type WeatherRow = {
  temperature: number | null;
  humidity: number | null;
  pressure: number | null;
  wind_speed: number | null;
  rainfall_mm: number | null;
  recorded_at: string | null;
  city: string | null;
};
type FarmRecord = {
  id: number;
  farm_id: number;
  farm_name: string | null;
  crop_name: string | null;
  location: string | null;
  planting_date: string | null;
  growth_stage: string | null;
  soil_type: string | null;
};

type MlServiceResult = {
  ok: true;
  prediction: number | string;
  irrigation_needed: boolean;
  prediction_label: string;
  confidence: number | null;
  probabilities: Record<string, number> | null;
  missing_features?: string[];
  label_rule?: string;
  note?: string;
};

const ML_SERVICE_URL = (process.env.ML_SERVICE_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
const PROVISIONAL_NOTE =
  "Prediction uses a model trained with a provisional label (not scientifically validated). Use as decision support only.";

async function latestMetric(farmId: number, expr: string): Promise<number | null> {
  const row = await queryOne<LatestRow>(
    `SELECT ${expr} AS v, recorded_at AS at
       FROM sensor_readings
      WHERE farm_id=$1 AND status='valid' AND ${expr} IS NOT NULL
      ORDER BY recorded_at DESC
      LIMIT 1`,
    [farmId],
  );
  return row?.v == null ? null : Number(row.v);
}

function buildFeatures(
  soilTemp: number | null,
  airTemp: number | null,
  humidity: number | null,
  rainfall: number | null,
  weather: WeatherRow | null,
) {
  const now = new Date();
  const startOfYear = new Date(Date.UTC(now.getUTCFullYear(), 0, 0));
  const dayOfYear = Math.floor((now.getTime() - startOfYear.getTime()) / 86400000);
  return {
    "soil_temperature_0-7cm": soilTemp,
    "soil_temperature_7-18cm": null as number | null,
    ec: null as number | null,
    ph: null as number | null,
    weather_temp: weather?.temperature != null ? Number(weather.temperature) : airTemp,
    weather_humidity: weather?.humidity != null ? Number(weather.humidity) : humidity,
    weather_rain: weather?.rainfall_mm != null ? Number(weather.rainfall_mm) : rainfall,
    weather_pressure: weather?.pressure != null ? Number(weather.pressure) : null,
    weather_wind_speed: weather?.wind_speed != null ? Number(weather.wind_speed) : null,
    weather_radiation: null as number | null,
    water_vol_past_4h: null as number | null,
    hour: now.getHours(),
    month: now.getMonth() + 1,
    day_of_year: dayOfYear,
    "zone_id_Zone 1": 1,
    "zone_id_Zone 2": 0,
    "zone_id_Zone 4": 0,
  } as Record<string, number | null>;
}

async function callMl(features: Record<string, number | null>): Promise<{ ok: true; data: MlServiceResult } | { ok: false; error: string; code: string; status: number }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const mlRes = await fetch(`${ML_SERVICE_URL}/predict`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(features),
      cache: "no-store",
      signal: controller.signal,
    });
    const mlJson = await mlRes.json().catch(() => ({} as Record<string, unknown>));
    if (!mlRes.ok || !mlJson?.ok) {
      const detail =
        typeof mlJson?.detail === "string"
          ? mlJson.detail
          : typeof mlJson?.error === "string"
            ? mlJson.error
            : "ML prediction failed.";
      return { ok: false, error: detail, code: "ml_error", status: mlRes.ok ? 502 : mlRes.status };
    }
    return { ok: true, data: mlJson as MlServiceResult };
  } catch (e) {
    const msg =
      e instanceof Error && e.name === "AbortError"
        ? "ML service timed out."
        : "Could not reach ML service. Ensure the FastAPI service is running (ml-service) and ML_SERVICE_URL is correct.";
    return { ok: false, error: msg, code: "ml_unavailable", status: 503 };
  } finally {
    clearTimeout(timeout);
  }
}

export async function GET() {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) {
      return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });
    }
    const farmId = farmer.farmerId;

    const farm = await queryOne<{
      id: number; farm_name: string | null; crop_name: string | null; farm_location: string | null;
      village: string | null; district: string | null; state: string | null; planting_date: string | null; growth_stage: string | null; soil_type: string | null;
    }>("SELECT id, farm_name, crop_name, farm_location, village, district, state, planting_date, growth_stage, soil_type FROM farms WHERE id=$1", [farmId]);

    if (!farm) {
      return NextResponse.json({ ok: true, farms: [], provisional_label: true, note: PROVISIONAL_NOTE, error: "No farm registered." });
    }

    // All registered farm records for this authenticated farmer (each shown separately in UI)
    let records = await query<FarmRecord>(
      `SELECT id, farm_id, farm_name, crop_name, location, planting_date, growth_stage, soil_type
         FROM crop_history WHERE farm_id=$1
        ORDER BY COALESCE(NULLIF(planting_date,''), NULL) DESC NULLS LAST, created_at DESC, id DESC`,
      [farmId],
    ).catch(async (e: unknown) => {
      const code = (e as { code?: string } | null)?.code;
      if (code === "42P01") return [] as FarmRecord[];
      throw e;
    });

    // Ensure at least current farm profile is represented
    if (records.length === 0) {
      const loc = [farm.farm_location, farm.village, farm.district, farm.state].map((p) => (p || "").trim()).filter(Boolean).join(", ");
      records = [{
        id: farm.id, farm_id: farm.id, farm_name: farm.farm_name, crop_name: farm.crop_name,
        location: loc || null, planting_date: farm.planting_date, growth_stage: farm.growth_stage, soil_type: farm.soil_type,
      }];
    }

    // Inputs are scoped to this farmer's farm_id only (never other farmers/accounts).
    const [weather, soilTemp, airTemp, humidity, rainfall, moisture, sensorCountRow] = await Promise.all([
      queryOne<WeatherRow>(
        `SELECT temperature, humidity, pressure, wind_speed, rainfall_mm, recorded_at, city
           FROM weather_records
          WHERE farm_id=$1 AND city IS NOT NULL
          ORDER BY recorded_at DESC
          LIMIT 1`,
        [farmId],
      ).catch(() => null),
      latestMetric(farmId, "soil_temperature"),
      latestMetric(farmId, "COALESCE(air_temperature, temperature)"),
      latestMetric(farmId, "humidity"),
      latestMetric(farmId, "rainfall"),
      latestMetric(farmId, "moisture"),
      queryOne<{ c: string }>("SELECT COUNT(*)::text AS c FROM sensor_readings WHERE farm_id=$1 AND status='valid'", [farmId]),
    ]);

    const sensorCount = Number(sensorCountRow?.c ?? 0);
    const hasRealInputs =
      soilTemp != null || airTemp != null || humidity != null || rainfall != null || moisture != null || weather != null;
    const dataAvailable = hasRealInputs && sensorCount > 0;

    const features = buildFeatures(soilTemp, airTemp, humidity, rainfall, weather);
    const sources = {
      soil_temperature: soilTemp != null ? "sensor_readings.soil_temperature (latest valid, this farm)" : null,
      air_temperature: airTemp != null ? "sensor_readings.air_temperature/temperature (latest valid, this farm)" : null,
      sensor_humidity: humidity != null ? "sensor_readings.humidity (latest valid, this farm)" : null,
      sensor_rainfall: rainfall != null ? "sensor_readings.rainfall (latest valid, this farm)" : null,
      moisture_reference: moisture,
      weather_record: weather ? { recorded_at: weather.recorded_at, city: weather.city } : null,
      sensor_readings_count: sensorCount,
    };
    const availableInputs = {
      soil_temperature_0_7cm: soilTemp,
      weather_temp: features.weather_temp,
      weather_humidity: features.weather_humidity,
      weather_rain: features.weather_rain,
      weather_pressure: features.weather_pressure,
      weather_wind_speed: features.weather_wind_speed,
      hour: features.hour,
      month: features.month,
      day_of_year: features.day_of_year,
    };

    let ml: Awaited<ReturnType<typeof callMl>> | null = null;
    if (dataAvailable) {
      ml = await callMl(features);
    }

    const farms = records.map((r) => {
      const farmLabel = r.farm_name || farm.farm_name || `Farm ${r.id}`;
      const base = {
        farmId: r.farm_id,
        farmRecordId: r.id,
        farmName: farmLabel,
        cropName: r.crop_name || null,
        location: r.location || null,
        provisional_label: true as const,
        note: PROVISIONAL_NOTE,
        availableInputs,
        sources,
      };

      if (!dataAvailable) {
        return {
          ...base,
          status: "unavailable" as const,
          dataAvailable: false,
          prediction: null,
          confidence: null,
          missingFeatures: Object.keys(features),
          error: "Data unavailable: no stored sensor or weather data for this farm. Submit sensor readings and ensure weather data is available.",
          code: "no_data",
        };
      }
      if (!ml || !ml.ok) {
        return {
          ...base,
          status: "error" as const,
          dataAvailable: true,
          prediction: null,
          confidence: null,
          missingFeatures: (ml && !ml.ok ? [] : []) as string[],
          error: ml && !ml.ok ? ml.error : "Prediction unavailable.",
          code: ml && !ml.ok ? ml.code : "ml_error",
        };
      }
      return {
        ...base,
        status: "ok" as const,
        dataAvailable: true,
        prediction: {
          value: ml.data.prediction,
          irrigation_needed: ml.data.irrigation_needed,
          label: ml.data.prediction_label,
          probabilities: ml.data.probabilities,
          label_rule: ml.data.label_rule ?? "soil_moisture <= 30",
        },
        confidence: ml.data.confidence,
        missingFeatures: ml.data.missing_features ?? [],
        error: null,
      };
    });

    // Backward-compatible top-level fields for existing consumers (first farm)
    const first = farms[0];
    const compatOk = first?.status === "ok";
    return NextResponse.json({
      ok: compatOk,
      farms,
      provisional_label: true,
      note: PROVISIONAL_NOTE,
      // compat (deprecated shape)
      prediction: compatOk && first && "prediction" in first ? first.prediction : null,
      inputs: { features_sent: features, missing_features: compatOk && first && "missingFeatures" in first ? first.missingFeatures : [], sources },
      farm: { name: farm.farm_name },
      error: !compatOk && first ? (first as { error?: string }).error : undefined,
      code: !compatOk && first ? (first as { code?: string }).code : undefined,
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42703" || code === "42P01") {
      return NextResponse.json({ ok: false, error: "Database needs the latest migrations. Run: npm run migrate", code: "needs_migration", farms: [] }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "Unexpected error while generating predictions.", farms: [] }, { status: 500 });
  }
}
