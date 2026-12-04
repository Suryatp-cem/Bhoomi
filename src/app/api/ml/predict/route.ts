export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { backfillLegacyRows, ensureFarmRecord } from "@/lib/farmRecord";
import { fetchMlService } from "@/lib/mlClient";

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
  farm_area?: string | null;
  area_unit?: string | null;
};

type MlServiceResult = {
  ok: true;
  prediction: number | string;
  irrigation_needed: boolean;
  prediction_label: string;
  confidence: number | null;
  probabilities: Record<string, number> | null;
  missing_features?: string[];
  features_used?: Record<string, unknown>;
  provisional?: boolean;
  note?: string;
};

const ML_SERVICE_URL = (process.env.ML_SERVICE_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
const PROVISIONAL_NOTE =
  "This is a PROVISIONAL estimate (not scientifically validated). The classifier’s training labels may have been generated using a soil-moisture threshold. Use as decision support only.";

const V2_MODEL_FEATURES = [
  "zone_id",
  "soil_moisture",
  "soil_temperature_0-7cm",
  "soil_temperature_7-18cm",
  "ec",
  "ph",
  "weather_temp",
  "weather_humidity",
  "weather_rain",
  "weather_pressure",
  "weather_wind_speed",
  "weather_radiation",
] as const;

function scope(farmId: number, farmRecordId: number | null) {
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
  moisture: number | null,
  airTemp: number | null,
  humidity: number | null,
  rainfall: number | null,
  weather: WeatherRow | null,
) {
  return {
    zone_id: "Zone 1",
    soil_moisture: moisture,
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
  } as Record<string, string | number | null>;
}

function featureSources(ctx: {
  soilTemp: number | null;
  moisture: number | null;
  airTemp: number | null;
  humidity: number | null;
  rainfall: number | null;
  weather: WeatherRow | null;
}) {
  const w = ctx.weather;
  const hasW = (k: keyof WeatherRow) => w != null && w[k] != null;
  const s = (label: string) => ({ source: label, auto: true });
  const manual = (label: string) => ({ source: label, auto: true });
  return {
    zone_id: s("default zone (Zone 1)"),
    soil_moisture: ctx.moisture != null ? s("sensor_readings.moisture (latest valid)") : manual("not available"),
    "soil_temperature_0-7cm": ctx.soilTemp != null ? s("sensor_readings.soil_temperature (latest valid)") : manual("not available"),
    "soil_temperature_7-18cm": manual("not available"),
    ec: manual("not available"),
    ph: manual("not available"),
    weather_temp: hasW("temperature") ? s("weather_records.temperature (latest)") : ctx.airTemp != null ? s("sensor_readings.air_temperature (fallback)") : manual("not available"),
    weather_humidity: hasW("humidity") ? s("weather_records.humidity (latest)") : ctx.humidity != null ? s("sensor_readings.humidity (fallback)") : manual("not available"),
    weather_rain: hasW("rainfall_mm") ? s("weather_records.rainfall_mm (latest)") : ctx.rainfall != null ? s("sensor_readings.rainfall (fallback)") : manual("not available"),
    weather_pressure: hasW("pressure") ? s("weather_records.pressure (latest)") : manual("not available"),
    weather_wind_speed: hasW("wind_speed") ? s("weather_records.wind_speed (latest)") : manual("not available"),
    weather_radiation: manual("not available"),
  } as Record<string, { source: string; auto: boolean }>;
}

async function callMl(features: Record<string, string | number | null>): Promise<{ ok: true; data: MlServiceResult } | { ok: false; error: string; code: string }> {
  try {
    const mlRes = await fetchMlService("/predict-v2", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(features),
    }, 10000);
    const mlJson = await mlRes.json().catch(() => ({} as Record<string, unknown>));
    if (!mlRes.ok || !mlJson?.ok) {
      const detail =
        typeof mlJson?.detail === "string"
          ? mlJson.detail
          : typeof mlJson?.error === "string"
            ? mlJson.error
            : "Prediction request failed.";
      return { ok: false, error: detail, code: "ml_error" };
    }
    return { ok: true, data: mlJson as MlServiceResult };
  } catch (e) {
    const msg =
      e instanceof Error && e.name === "AbortError"
        ? "Prediction service timed out."
        : "Could not reach prediction service. Ensure the prediction service is running and configured correctly.";
    return { ok: false, error: msg, code: "ml_unavailable" };
  }
}

function normalizeIncomingFeatures(input: unknown): Record<string, string | number | null> {
  const src = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out: Record<string, string | number | null> = {};
  for (const f of V2_MODEL_FEATURES) {
    const v = src[f];
    if (v === null || v === undefined || v === "") {
      out[f] = null;
      continue;
    }
    if (f === "zone_id") {
      out[f] = String(v);
      continue;
    }
    const n = typeof v === "number" ? v : Number(v);
    out[f] = Number.isFinite(n) ? n : null;
  }
  return out;
}

async function saveHistory(row: {
  farmId: number;
  farmRecordId: number | null;
  cropType: string | null;
  inputFeatures: Record<string, unknown>;
  ml: MlServiceResult;
  source: string;
  scenarioName: string | null;
}): Promise<string | null> {
  try {
    const saved = await queryOne<{ id: string | number }>(
      `INSERT INTO ml_prediction_history
        (farm_id, farm_record_id, crop_type, input_features, prediction_value, irrigation_needed, prediction_label, confidence, probabilities, missing_features, provisional_label, label_rule, note, source, scenario_name)
       VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12,$13,$14,$15)
       RETURNING id`,
      [
        row.farmId,
        row.farmRecordId,
        row.cropType,
        JSON.stringify({ ...row.inputFeatures, model_version: "v2" }),
        row.ml.prediction == null ? null : Number(row.ml.prediction),
        row.ml.irrigation_needed,
        row.ml.prediction_label ?? null,
        row.ml.confidence ?? null,
        row.ml.probabilities ? JSON.stringify(row.ml.probabilities) : null,
        row.ml.missing_features ? JSON.stringify(row.ml.missing_features) : null,
        true,
        "provisional_threshold_derived",
        row.ml.note ?? PROVISIONAL_NOTE,
        row.source,
        row.scenarioName,
      ],
    );
    return saved?.id != null ? String(saved.id) : null;
  } catch {
    // history storage failure must not break prediction
    return null;
  }
}

async function resolveFarmRecords(farmId: number): Promise<Array<FarmRecord & { legacy?: boolean }>> {
  const farm = await queryOne<{ id: number; farm_name: string | null }>(
    "SELECT id, farm_name FROM farms WHERE id=$1",
    [farmId]
  );
  if (!farm) return [];
  const selectRecords = () =>
    query<FarmRecord>(
      `SELECT id, farm_id, farm_name, crop_name, location, planting_date, growth_stage, soil_type, farm_area, area_unit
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
    await ensureFarmRecord(farmId);
    records = await selectRecords();
  }
  if (records.length === 1) {
    await backfillLegacyRows(farmId, records[0].id);
  }
  let recordsScoped: Array<FarmRecord & { legacy?: boolean }> = records;
  if (records.length === 0) {
    const f = await queryOne<{ farm_name: string | null; crop_name: string | null; farm_location: string | null; village: string | null; district: string | null; state: string | null; planting_date: string | null; growth_stage: string | null; soil_type: string | null }>(
      "SELECT farm_name,crop_name,farm_location,village,district,state,planting_date,growth_stage,soil_type FROM farms WHERE id=$1",
      [farmId]
    );
    const loc = [f?.farm_location, f?.village, f?.district, f?.state].map((p) => (p || "").trim()).filter(Boolean).join(", ");
    recordsScoped = [{ id: farm.id, farm_id: farm.id, farm_name: f?.farm_name || farm.farm_name, crop_name: f?.crop_name || null, location: loc || null, planting_date: f?.planting_date || null, growth_stage: f?.growth_stage || null, soil_type: f?.soil_type || null, legacy: true }];
  }
  return recordsScoped;
}

async function buildRecordContext(farmId: number, r: FarmRecord & { legacy?: boolean }) {
  const farm = await queryOne<{ farm_name: string | null }>("SELECT farm_name FROM farms WHERE id=$1", [farmId]);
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
    latestMetric(farmId, r.legacy ? null : r.id, "soil_temperature"),
    latestMetric(farmId, r.legacy ? null : r.id, "COALESCE(air_temperature, temperature)"),
    latestMetric(farmId, r.legacy ? null : r.id, "humidity"),
    latestMetric(farmId, r.legacy ? null : r.id, "rainfall"),
    latestMetric(farmId, r.legacy ? null : r.id, "moisture"),
    queryOne<{ c: string }>(`SELECT COUNT(*)::text AS c FROM sensor_readings WHERE ${s.sql} AND status='valid'`, s.params),
  ]);
  const sensorCount = Number(sensorCountRow?.c ?? 0);
  const hasRealInputs =
    soilTemp != null || airTemp != null || humidity != null || rainfall != null || moisture != null || weather != null;
  const dataAvailable = hasRealInputs && sensorCount > 0;
  const modelFeatures = buildFeatures(soilTemp, moisture, airTemp, humidity, rainfall, weather);
  const sourcesMap = featureSources({ soilTemp, moisture, airTemp, humidity, rainfall, weather });
  const featurePrefill: Record<string, { value: string | number | null; source: string; auto: boolean }> = {};
  for (const f of V2_MODEL_FEATURES) {
    featurePrefill[f] = { value: modelFeatures[f] ?? null, ...(sourcesMap[f] || { source: "not available", auto: true }) };
  }
  const base = {
    farmId,
    farmRecordId: r.id,
    farmName: r.farm_name || farm?.farm_name || `Farm ${r.id}`,
    cropName: r.crop_name || null,
    location: r.location || null,
    soilType: r.soil_type || null,
    growthStage: r.growth_stage || null,
    farmArea: r.farm_area || null,
    areaUnit: r.area_unit || null,
    provisional_label: true as const,
    model_version: "v2",
    note: PROVISIONAL_NOTE,
    modelFeatures,
    featurePrefill,
    soilMoisture: { value: moisture, source: moisture != null ? "sensor_readings.moisture (latest valid)" : "not available", auto: true },
    sources: {
      soil_temperature: soilTemp != null ? "sensor_readings.soil_temperature (latest valid, this farm record)" : null,
      air_temperature: airTemp != null ? "sensor_readings.air_temperature/temperature (latest valid, this farm record)" : null,
      sensor_humidity: humidity != null ? "sensor_readings.humidity (latest valid, this farm record)" : null,
      sensor_rainfall: rainfall != null ? "sensor_readings.rainfall (latest valid, this farm record)" : null,
      soil_moisture: moisture != null ? "sensor_readings.moisture (latest valid, this farm record)" : null,
      weather_record: weather ? { recorded_at: weather.recorded_at, city: weather.city } : null,
      sensor_readings_count: sensorCount,
    },
  };
  return { r, farm, dataAvailable, modelFeatures, sensorCount, moisture, base };
}

export async function GET(req: Request) {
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

    const url = new URL(req.url);
    const onlyRecord = url.searchParams.get("farmRecordId");

    let recordsScoped = await resolveFarmRecords(farmId);
    if (onlyRecord) {
      const id = Number(onlyRecord);
      if (Number.isFinite(id)) recordsScoped = recordsScoped.filter((x) => x.id === id);
    }

    const farms = await Promise.all(recordsScoped.map(async (r) => {
      const ctx = await buildRecordContext(farmId, r);
      const { base } = ctx;
      // Return context only; do not auto-run prediction on GET.
      return {
        ...base,
        status: "ready" as const,
        dataAvailable: true,
        prediction: null,
        confidence: null,
        missingFeatures: [] as string[],
        error: null,
      };
    }));

    return NextResponse.json({
      ok: true,
      farms,
      modelFeatureOrder: V2_MODEL_FEATURES,
      model_version: "v2",
      provisional_label: true,
      note: PROVISIONAL_NOTE,
      prediction: null,
      farm: { name: farm.farm_name },
      error: null,
      code: null,
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42703" || code === "42P01") {
      return NextResponse.json({ ok: false, error: "Database needs the latest migrations. Run: npm run migrate", code: "needs_migration", farms: [] }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "Unexpected error while loading prediction context.", farms: [] }, { status: 500 });
  }
}

export async function POST(req: Request) {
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
      return NextResponse.json({ ok: false, error: "No farm registered." }, { status: 400 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const rawFeatures = body?.features && typeof body.features === "object" ? body.features : body;
    const features = normalizeIncomingFeatures(rawFeatures);

    const anyProvided = V2_MODEL_FEATURES.some((f) => features[f] != null);
    if (!anyProvided) {
      return NextResponse.json({ ok: false, error: "Provide at least one model feature value to run prediction.", code: "no_features" }, { status: 422 });
    }

    const farmRecordIdRaw = body?.farmRecordId;
    let resolvedRecordId: number | null = null;
    let cropType: string | null = typeof body?.cropType === "string" ? body.cropType : null;
    if (farmRecordIdRaw != null && farmRecordIdRaw !== "") {
      const farmRecordId = Number(farmRecordIdRaw);
      if (Number.isFinite(farmRecordId) && farmRecordId > 0) {
        const rec = await queryOne<{ id: number; crop_name: string | null }>(
          "SELECT id, crop_name FROM crop_history WHERE id=$1 AND farm_id=$2",
          [farmRecordId, farmId]
        );
        if (!rec) return NextResponse.json({ ok: false, error: "Invalid farm record." }, { status: 400 });
        resolvedRecordId = rec.id;
        if (!cropType) cropType = rec.crop_name || null;
      } else {
        return NextResponse.json({ ok: false, error: "Invalid farm record." }, { status: 400 });
      }
    }

    const ml = await callMl(features);
    if (!ml.ok) {
      return NextResponse.json({ ok: false, error: ml.error, code: ml.code, features_sent: features }, { status: ml.code === "ml_unavailable" ? 503 : 422 });
    }

    const source = body?.source === "scenario" ? "scenario" : body?.source === "auto" ? "auto" : "manual";
    const scenarioName = typeof body?.scenarioName === "string" ? body.scenarioName.slice(0, 80) : null;
    const saveHistoryFlag = body?.saveHistory !== false;
    let predictionId: string | null = null;
    if (saveHistoryFlag) {
      predictionId = await saveHistory({
        farmId,
        farmRecordId: resolvedRecordId,
        cropType,
        inputFeatures: features,
        ml: ml.data,
        source,
        scenarioName,
      });
    }

    return NextResponse.json({
      ok: true,
      model_version: "v2",
      predictionId,
      source,
      scenarioName,
      farmRecordId: resolvedRecordId,
      cropType,
      features_sent: features,
      prediction: {
        value: ml.data.prediction,
        irrigation_needed: ml.data.irrigation_needed,
        label: ml.data.prediction_label,
        probabilities: ml.data.probabilities,
      },
      confidence: ml.data.confidence,
      missingFeatures: ml.data.missing_features ?? [],
      featuresUsed: ml.data.features_used ?? features,
      provisional_label: true,
      note: ml.data.note ?? PROVISIONAL_NOTE,
      saved: saveHistoryFlag && predictionId != null,
      predictedAt: new Date().toISOString(),
      modelFeatureOrder: V2_MODEL_FEATURES,
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42703" || code === "42P01") {
      return NextResponse.json({ ok: false, error: "Database needs the latest migrations. Run: npm run migrate", code: "needs_migration" }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "Unexpected error while generating prediction." }, { status: 500 });
  }
}
