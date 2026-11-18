export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { backfillLegacyRows, ensureFarmRecord } from "@/lib/farmRecord";

type LatestRow = { v: number | null };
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

function scope(farmId: number, farmRecordId: number | null) {
  // Strictly per farm record. `null` scopes to legacy profile-level rows only
  // (farm_record_id IS NULL), used when the account has no crop_history record at all.
  return farmRecordId == null
    ? { sql: "farm_id=$1 AND farm_record_id IS NULL", params: [farmId] as (number)[] }
    : { sql: "farm_id=$1 AND farm_record_id=$2", params: [farmId, farmRecordId] as (number)[] };
}

async function latestMetric(farmId: number, farmRecordId: number | null, expr: string): Promise<number | null> {
  const s = scope(farmId, farmRecordId);
  const row = await queryOne<LatestRow>(
    `SELECT ${expr} AS v
       FROM sensor_readings
      WHERE ${s.sql} AND status='valid' AND ${expr} IS NOT NULL
      ORDER BY recorded_at DESC
      LIMIT 1`,
    s.params,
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

async function callMl(features: Record<string, number | null>): Promise<{ ok: true; data: MlServiceResult } | { ok: false; error: string; code: string }> {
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
      return { ok: false, error: detail, code: "ml_error" };
    }
    return { ok: true, data: mlJson as MlServiceResult };
  } catch (e) {
    const msg =
      e instanceof Error && e.name === "AbortError"
        ? "ML service timed out."
        : "Could not reach ML service. Ensure the FastAPI service is running (ml-service) and ML_SERVICE_URL is correct.";
    return { ok: false, error: msg, code: "ml_unavailable" };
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

    const farm = await queryOne<{ id: number; farm_name: string | null }>(
      "SELECT id, farm_name FROM farms WHERE id=$1",
      [farmId]
    );
    if (!farm) {
      return NextResponse.json({ ok: true, farms: [], provisional_label: true, note: PROVISIONAL_NOTE, error: "No farm registered." });
    }

    const selectRecords = () =>
      query<FarmRecord>(
        `SELECT id, farm_id, farm_name, crop_name, location, planting_date, growth_stage, soil_type
           FROM crop_history WHERE farm_id=$1
          ORDER BY COALESCE(NULLIF(planting_date,''), NULL) DESC NULLS LAST, created_at DESC, id DESC`,
        [farmId],
      ).catch((e: unknown) => {
        const code = (e as { code?: string } | null)?.code;
        if (code === "42P01") return [] as FarmRecord[];
        throw e;
      });

    let records = await selectRecords();
    if (records.length === 0) {
      // Mirror /api/crop-history: create the initial record from the farm profile so
      // legacy sensor/weather rows (farm_record_id NULL) can be assigned unambiguously.
      await ensureFarmRecord(farmId);
      records = await selectRecords();
    }
    if (records.length === 1) {
      // Assign legacy rows for accounts whose single record appeared after migration 005.
      await backfillLegacyRows(farmId, records[0].id);
    }
    // Fallback when the account has no farm profile data either: scope to legacy (NULL) rows only.
    let recordsScoped: Array<FarmRecord & { legacy?: boolean }> = records;
    if (records.length === 0) {
      const f = await queryOne<{ farm_name: string | null; crop_name: string | null; farm_location: string | null; village: string | null; district: string | null; state: string | null; planting_date: string | null; growth_stage: string | null; soil_type: string | null }>(
        "SELECT farm_name,crop_name,farm_location,village,district,state,planting_date,growth_stage,soil_type FROM farms WHERE id=$1",
        [farmId]
      );
      const loc = [f?.farm_location, f?.village, f?.district, f?.state].map((p) => (p || "").trim()).filter(Boolean).join(", ");
      recordsScoped = [{ id: farm.id, farm_id: farm.id, farm_name: f?.farm_name || farm.farm_name, crop_name: f?.crop_name || null, location: loc || null, planting_date: f?.planting_date || null, growth_stage: f?.growth_stage || null, soil_type: f?.soil_type || null, legacy: true }];
    }

    const farms = await Promise.all(recordsScoped.map(async (r) => {
      const s = scope(farmId, r.legacy ? null : r.id);
      const [weather, soilTemp, airTemp, humidity, rainfall, moisture, sensorCountRow] = await Promise.all([
        queryOne<WeatherRow>(
          `SELECT temperature, humidity, pressure, wind_speed, rainfall_mm, recorded_at, city
             FROM weather_records
            WHERE ${s.sql} AND city IS NOT NULL
            ORDER BY recorded_at DESC
            LIMIT 1`,
          s.params,
        ).catch(() => null),
        latestMetric(farmId, r.id, "soil_temperature"),
        latestMetric(farmId, r.id, "COALESCE(air_temperature, temperature)"),
        latestMetric(farmId, r.id, "humidity"),
        latestMetric(farmId, r.id, "rainfall"),
        latestMetric(farmId, r.id, "moisture"),
        queryOne<{ c: string }>(`SELECT COUNT(*)::text AS c FROM sensor_readings WHERE ${s.sql} AND status='valid'`, s.params),
      ]);

      const sensorCount = Number(sensorCountRow?.c ?? 0);
      const hasRealInputs =
        soilTemp != null || airTemp != null || humidity != null || rainfall != null || moisture != null || weather != null;
      const dataAvailable = hasRealInputs && sensorCount > 0;
      const features = buildFeatures(soilTemp, airTemp, humidity, rainfall, weather);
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
      const sources = {
        soil_temperature: soilTemp != null ? "sensor_readings.soil_temperature (latest valid, this farm record)" : null,
        air_temperature: airTemp != null ? "sensor_readings.air_temperature/temperature (latest valid, this farm record)" : null,
        sensor_humidity: humidity != null ? "sensor_readings.humidity (latest valid, this farm record)" : null,
        sensor_rainfall: rainfall != null ? "sensor_readings.rainfall (latest valid, this farm record)" : null,
        moisture_reference: moisture,
        weather_record: weather ? { recorded_at: weather.recorded_at, city: weather.city } : null,
        sensor_readings_count: sensorCount,
      };
      const base = {
        farmId,
        farmRecordId: r.id,
        farmName: r.farm_name || farm.farm_name || `Farm ${r.id}`,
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
          error: "Data unavailable: no stored sensor or weather data for this farm record. Select this farm when registering sensors/submitting readings and ensure weather is fetched for it.",
          code: "no_data",
        };
      }
      const ml = await callMl(features);
      if (!ml.ok) {
        return {
          ...base,
          status: "error" as const,
          dataAvailable: true,
          prediction: null,
          confidence: null,
          missingFeatures: [] as string[],
          error: ml.error,
          code: ml.code,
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
    }));

    const first = farms[0];
    const compatOk = first?.status === "ok";
    return NextResponse.json({
      ok: compatOk,
      farms,
      provisional_label: true,
      note: PROVISIONAL_NOTE,
      prediction: compatOk && first && "prediction" in first ? first.prediction : null,
      inputs: first ? { features_sent: null, missing_features: (first as { missingFeatures?: string[] }).missingFeatures ?? [], sources: (first as { sources?: unknown }).sources } : null,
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
