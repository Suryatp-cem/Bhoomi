export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { execute, query, queryOne } from "@/lib/db";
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
  features_used?: Record<string, number | null>;
  label_rule?: string;
  note?: string;
};

const ML_SERVICE_URL = (process.env.ML_SERVICE_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
const PROVISIONAL_NOTE =
  "Prediction uses a model trained with a provisional label (not scientifically validated). Use as decision support only.";

export const MODEL_FEATURES = [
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
  "water_vol_past_4h",
  "hour",
  "month",
  "day_of_year",
  "zone_id_Zone 1",
  "zone_id_Zone 2",
  "zone_id_Zone 4",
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

function timeParts(now = new Date()) {
  const startOfYear = new Date(Date.UTC(now.getUTCFullYear(), 0, 0));
  const dayOfYear = Math.floor((now.getTime() - startOfYear.getTime()) / 86400000);
  return { hour: now.getHours(), month: now.getMonth() + 1, day_of_year: dayOfYear };
}

function buildFeatures(
  soilTemp: number | null,
  airTemp: number | null,
  humidity: number | null,
  rainfall: number | null,
  weather: WeatherRow | null,
) {
  const t = timeParts();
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
    hour: t.hour,
    month: t.month,
    day_of_year: t.day_of_year,
    "zone_id_Zone 1": 1,
    "zone_id_Zone 2": 0,
    "zone_id_Zone 4": 0,
  } as Record<string, number | null>;
}

function featureSources(ctx: {
  soilTemp: number | null;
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
    "soil_temperature_0-7cm": ctx.soilTemp != null ? s("sensor_readings.soil_temperature (latest valid)") : manual("not available (model may impute)"),
    "soil_temperature_7-18cm": manual("not available (no sensor/API source; model may impute)"),
    ec: manual("not available (no sensor/API source; model may impute)"),
    ph: manual("not available (no sensor/API source; model may impute)"),
    weather_temp: hasW("temperature") ? s("weather_records.temperature (latest)") : ctx.airTemp != null ? s("sensor_readings.air_temperature (fallback)") : manual("not available (model may impute)"),
    weather_humidity: hasW("humidity") ? s("weather_records.humidity (latest)") : ctx.humidity != null ? s("sensor_readings.humidity (fallback)") : manual("not available (model may impute)"),
    weather_rain: hasW("rainfall_mm") ? s("weather_records.rainfall_mm (latest)") : ctx.rainfall != null ? s("sensor_readings.rainfall (fallback)") : manual("not available (model may impute)"),
    weather_pressure: hasW("pressure") ? s("weather_records.pressure (latest)") : manual("not available (model may impute)"),
    weather_wind_speed: hasW("wind_speed") ? s("weather_records.wind_speed (latest)") : manual("not available (model may impute)"),
    weather_radiation: manual("not available (no sensor/API source; model may impute)"),
    water_vol_past_4h: manual("not available (no sensor/API source; model may impute)"),
    hour: s("current system time"),
    month: s("current system date"),
    day_of_year: s("current system date"),
    "zone_id_Zone 1": s("default zone encoding"),
    "zone_id_Zone 2": s("default zone encoding"),
    "zone_id_Zone 4": s("default zone encoding"),
  } as Record<string, { source: string; auto: boolean }>;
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

function normalizeIncomingFeatures(input: unknown): Record<string, number | null> {
  const src = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out: Record<string, number | null> = {};
  for (const f of MODEL_FEATURES) {
    const v = src[f];
    if (v === null || v === undefined || v === "") {
      out[f] = null;
      continue;
    }
    const n = typeof v === "number" ? v : Number(v);
    out[f] = Number.isFinite(n) ? n : null;
  }
  // normalize time/zone types roughly (ints/binary) without fabricating
  for (const k of ["hour", "month", "day_of_year", "zone_id_Zone 1", "zone_id_Zone 2", "zone_id_Zone 4"] as const) {
    if (out[k] != null) out[k] = Math.round(out[k] as number);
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
}) {
  try {
    await execute(
      `INSERT INTO ml_prediction_history
        (farm_id, farm_record_id, crop_type, input_features, prediction_value, irrigation_needed, prediction_label, confidence, probabilities, missing_features, provisional_label, label_rule, note, source, scenario_name)
       VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12,$13,$14,$15)`,
      [
        row.farmId,
        row.farmRecordId,
        row.cropType,
        JSON.stringify(row.inputFeatures),
        row.ml.prediction == null ? null : Number(row.ml.prediction),
        row.ml.irrigation_needed,
        row.ml.prediction_label ?? null,
        row.ml.confidence ?? null,
        row.ml.probabilities ? JSON.stringify(row.ml.probabilities) : null,
        row.ml.missing_features ? JSON.stringify(row.ml.missing_features) : null,
        true,
        row.ml.label_rule ?? "soil_moisture <= 30",
        row.ml.note ?? PROVISIONAL_NOTE,
        row.source,
        row.scenarioName,
      ],
    );
  } catch {
    // history storage failure must not break prediction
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
  const modelFeatures = buildFeatures(soilTemp, airTemp, humidity, rainfall, weather);
  const sourcesMap = featureSources({ soilTemp, airTemp, humidity, rainfall, weather });
  const featurePrefill: Record<string, { value: number | null; source: string; auto: boolean }> = {};
  for (const f of MODEL_FEATURES) {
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
    provisional_label: true as const,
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
    availableInputs: {
      soil_temperature_0_7cm: soilTemp,
      weather_temp: modelFeatures.weather_temp,
      weather_humidity: modelFeatures.weather_humidity,
      weather_rain: modelFeatures.weather_rain,
      weather_pressure: modelFeatures.weather_pressure,
      weather_wind_speed: modelFeatures.weather_wind_speed,
      hour: modelFeatures.hour,
      month: modelFeatures.month,
      day_of_year: modelFeatures.day_of_year,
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
      const { dataAvailable, modelFeatures, base } = ctx;

      if (!dataAvailable) {
        return {
          ...base,
          status: "unavailable" as const,
          dataAvailable: false,
          prediction: null,
          confidence: null,
          missingFeatures: Object.keys(modelFeatures),
          error: "Data unavailable: no stored sensor or weather data for this farm record. Select this farm when registering sensors/submitting readings and ensure weather is fetched for it.",
          code: "no_data",
        };
      }
      const ml = await callMl(modelFeatures);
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
        featuresUsed: ml.data.features_used ?? modelFeatures,
        error: null,
      };
    }));

    const first = farms[0];
    const compatOk = first?.status === "ok";
    return NextResponse.json({
      ok: compatOk,
      farms,
      modelFeatureOrder: MODEL_FEATURES,
      provisional_label: true,
      label_rule: "soil_moisture <= 30",
      note: PROVISIONAL_NOTE,
      prediction: compatOk && first && "prediction" in first ? first.prediction : null,
      inputs: first ? { features_sent: (first as Record<string, unknown>).featuresUsed ?? (first as Record<string, unknown>).modelFeatures ?? null, missing_features: (first as { missingFeatures?: string[] }).missingFeatures ?? [], sources: (first as { sources?: unknown }).sources } : null,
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

    // require at least one provided feature (ML service also enforces, but give clear message)
    const anyProvided = MODEL_FEATURES.some((f) => features[f] != null);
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
    const saveHistoryFlag = body?.saveHistory !== false; // default true for manual runs
    const inputFeaturesForHistory = {
      ...features,
      ...(body?.soilMoisture != null && Number.isFinite(Number(body.soilMoisture)) ? { soil_moisture_context: Number(body.soilMoisture) } : {}),
    };
    if (saveHistoryFlag) {
      await saveHistory({
        farmId,
        farmRecordId: resolvedRecordId,
        cropType,
        inputFeatures: inputFeaturesForHistory,
        ml: ml.data,
        source,
        scenarioName,
      });
    }

    return NextResponse.json({
      ok: true,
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
        label_rule: ml.data.label_rule ?? "soil_moisture <= 30",
      },
      confidence: ml.data.confidence,
      missingFeatures: ml.data.missing_features ?? [],
      featuresUsed: ml.data.features_used ?? features,
      provisional_label: true,
      note: ml.data.note ?? PROVISIONAL_NOTE,
      saved: saveHistoryFlag,
      predictedAt: new Date().toISOString(),
      modelFeatureOrder: MODEL_FEATURES,
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42703" || code === "42P01") {
      return NextResponse.json({ ok: false, error: "Database needs the latest migrations. Run: npm run migrate", code: "needs_migration" }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "Unexpected error while generating prediction." }, { status: 500 });
  }
}
