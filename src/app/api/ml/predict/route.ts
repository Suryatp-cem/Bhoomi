export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { queryOne } from "@/lib/db";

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

const ML_SERVICE_URL = (process.env.ML_SERVICE_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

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

export async function GET() {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) {
      return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });
    }
    const farmId = farmer.farmerId;

    const [farm, weather, soilTemp, airTemp, humidity, rainfall, moisture] = await Promise.all([
      queryOne<{ id: number; farm_name: string | null }>("SELECT id, farm_name FROM farms WHERE id=$1", [farmId]),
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
    ]);

    if (!farm) {
      return NextResponse.json({ ok: false, error: "Farm not found. Register a farm first." }, { status: 404 });
    }

    const hasSensorData = await queryOne<{ c: string }>(
      "SELECT COUNT(*)::text AS c FROM sensor_readings WHERE farm_id=$1 AND status='valid'",
      [farmId],
    );
    const sensorCount = Number(hasSensorData?.c ?? 0);
    const hasRealInputs =
      soilTemp != null ||
      airTemp != null ||
      humidity != null ||
      rainfall != null ||
      moisture != null ||
      weather != null;
    if (!hasRealInputs || sensorCount === 0) {
      return NextResponse.json(
        {
          ok: false,
          error: "No stored sensor or weather data available for prediction. Submit sensor readings and ensure weather data is available, then try again.",
          code: "no_data",
        },
        { status: 422 },
      );
    }

    const now = new Date();
    const startOfYear = new Date(Date.UTC(now.getUTCFullYear(), 0, 0));
    const dayOfYear = Math.floor((now.getTime() - startOfYear.getTime()) / 86400000);

    // Feature mapping uses only available real/stored data. Missing features are sent as null
    // and may be imputed by the model pipeline; response reports them explicitly. No fake sensor data.
    const features = {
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
    };

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    let mlRes: Response;
    try {
      mlRes = await fetch(`${ML_SERVICE_URL}/predict`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(features),
        cache: "no-store",
        signal: controller.signal,
      });
    } catch (e) {
      const msg = e instanceof Error && e.name === "AbortError"
        ? "ML service timed out."
        : "Could not reach ML service. Ensure the FastAPI service is running (ml-service) and ML_SERVICE_URL is correct.";
      return NextResponse.json({ ok: false, error: msg, code: "ml_unavailable" }, { status: 503 });
    } finally {
      clearTimeout(timeout);
    }

    const mlJson = await mlRes.json().catch(() => ({} as Record<string, unknown>));
    if (!mlRes.ok || !mlJson?.ok) {
      const detail = typeof mlJson?.detail === "string" ? mlJson.detail : (typeof mlJson?.error === "string" ? mlJson.error : "ML prediction failed.");
      return NextResponse.json({ ok: false, error: detail, code: "ml_error", mlStatus: mlRes.status }, { status: mlRes.ok ? 502 : mlRes.status });
    }

    return NextResponse.json({
      ok: true,
      prediction: {
        value: mlJson.prediction,
        irrigation_needed: mlJson.irrigation_needed,
        label: mlJson.prediction_label,
        confidence: mlJson.confidence,
        probabilities: mlJson.probabilities,
        provisional_label: true,
        label_rule: mlJson.label_rule ?? "soil_moisture <= 30",
        note: mlJson.note ?? "Prediction uses a model trained with a provisional label (not scientifically validated).",
      },
      inputs: {
        features_sent: features,
        missing_features: mlJson.missing_features ?? [],
        sources: {
          soil_temperature: soilTemp != null ? "sensor_readings.soil_temperature (latest valid)" : null,
          air_temperature: airTemp != null ? "sensor_readings.air_temperature/temperature (latest valid)" : null,
          sensor_humidity: humidity != null ? "sensor_readings.humidity (latest valid)" : null,
          sensor_rainfall: rainfall != null ? "sensor_readings.rainfall (latest valid)" : null,
          moisture_reference: moisture,
          weather_record: weather ? { recorded_at: weather.recorded_at, city: weather.city } : null,
        },
      },
      farm: { name: farm.farm_name },
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42703" || code === "42P01") {
      return NextResponse.json({ ok: false, error: "Database needs the latest migrations. Run: npm run migrate", code: "needs_migration" }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "Unexpected error while generating prediction." }, { status: 500 });
  }
}
