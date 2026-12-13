export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { execute, query, queryOne } from "@/lib/db";
import { validateAndNormalizeReading, type ValidatedReading } from "@/lib/sensorValidation";
import { getSessionFarmer } from "@/lib/auth";
import { isInvalidFarmRecord, resolveFarmRecordId } from "@/lib/farmRecord";
import { evaluateAndDispatchAlertsForField } from "@/lib/notifications";

function valueColumns(sensorType: string, value: number | null) {
  const t = sensorType.toLowerCase();
  return {
    moisture: t === "soil" ? value : null,
    temperature: t === "temp" || t === "air_temp" ? value : null,
    humidity: t === "humidity" ? value : null,
    soil_temperature: t === "soil_temp" ? value : null,
    air_temperature: t === "temp" || t === "air_temp" ? value : null,
    water_level: t === "water_level" ? value : null,
    rainfall: t === "rainfall" ? value : null,
  };
}

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const body = await req.json();
    const { readings } = body;

    if (!Array.isArray(readings) || readings.length === 0) {
      return NextResponse.json({ ok: false, error: "readings array are required" }, { status: 400 });
    }
    const rawFr = body.farmRecordId ?? new URL(req.url).searchParams.get("farmRecordId");
    const farmRecordId = await resolveFarmRecordId(farmer.farmerId, rawFr);
    if (isInvalidFarmRecord(farmRecordId)) return NextResponse.json({ ok: false, error: "Invalid farm record." }, { status: 400 });
    if (farmRecordId == null) {
      const { queryOne } = await import("@/lib/db");
      const n = await queryOne<{ c: string }>("SELECT COUNT(*)::text AS c FROM crop_history WHERE farm_id=$1", [farmer.farmerId]);
      if (Number(n?.c ?? 0) > 1) return NextResponse.json({ ok: false, error: "Select a farm record before submitting readings." }, { status: 400 });
    }

    const now = new Date().toISOString();
    const summary: Array<{ sensorId: string; status: string; value: number | null; unit: string; error?: string }> = [];

    for (const r of readings) {
      const reading: ValidatedReading = validateAndNormalizeReading(r.sensorType, r.value, r.unit);
      const cols = valueColumns(reading.sensorType, reading.value);
      await execute(
        `INSERT INTO sensor_readings
          (farm_id, farm_record_id, sensor_id, sensor_type, moisture, temperature, humidity, value, unit, status, recorded_at,
           soil_temperature, air_temperature, water_level, rainfall, source, quality_flag, raw_payload)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'manual',$16,$17::jsonb)`,
        [
          farmer.farmerId,
          farmRecordId,
          r.sensorId,
          reading.sensorType,
          cols.moisture,
          cols.temperature,
          cols.humidity,
          reading.value,
          reading.unit,
          reading.status,
          now,
          cols.soil_temperature,
          cols.air_temperature,
          cols.water_level,
          cols.rainfall,
          reading.status === "valid" ? "ok" : "invalid",
          JSON.stringify({ sensorId: r.sensorId, sensorType: r.sensorType, value: r.value }),
        ]
      );
      summary.push({ sensorId: r.sensorId, status: reading.status, value: reading.value, unit: reading.unit, error: reading.error });
    }

    const validCount = summary.filter((s) => s.status === "valid").length;
    const invalidCount = summary.filter((s) => s.status !== "valid").length;

    if (farmRecordId != null && validCount > 0) {
      void (async () => {
        const rec = await queryOne<{ farm_name: string | null; crop_name: string | null }>(
          `SELECT farm_name, crop_name FROM crop_history WHERE id=$1 AND farm_id=$2`,
          [farmRecordId, farmer.farmerId]
        );
        if (!rec) return;
        let soilMoisture: number | null = null;
        let airTemperature: number | null = null;
        for (let i = readings.length - 1; i >= 0; i--) {
          const r = readings[i] as { sensorType?: unknown; value?: unknown };
          const t = String(r?.sensorType ?? "").toLowerCase();
          const v = typeof r?.value === "number" ? r.value : Number(r?.value);
          if (!Number.isFinite(v)) continue;
          if (soilMoisture == null && t === "soil") soilMoisture = v;
          if (airTemperature == null && (t === "temp" || t === "air_temp")) airTemperature = v;
          if (soilMoisture != null && airTemperature != null) break;
        }
        const [latestPred, latestWeather, latestForecast] = await Promise.all([
          queryOne<{ irrigation_needed: boolean | null; irrigation_probability: number | null; irrigation_amount_mm: number | null; water_litres: number | null }>(
            `SELECT irrigation_needed, irrigation_probability, irrigation_amount_mm, water_litres
               FROM ml_prediction_history WHERE farm_id=$1 AND farm_record_id=$2 ORDER BY created_at DESC LIMIT 1`,
            [farmer.farmerId, farmRecordId]
          ).catch(() => null),
          queryOne<{ temperature: number | null; rainfall_mm: number | null }>(
            `SELECT temperature, rainfall_mm FROM weather_records WHERE farm_id=$1 AND farm_record_id=$2 ORDER BY recorded_at DESC LIMIT 1`,
            [farmer.farmerId, farmRecordId]
          ).catch(() => null),
          queryOne<{ payload: Record<string, unknown> }>(
            `SELECT payload FROM weather_forecast_cache WHERE farm_id=$1 AND farm_record_id=$2 ORDER BY fetched_at DESC LIMIT 1`,
            [farmer.farmerId, farmRecordId]
          ).catch(() => null),
        ]);
        const fc = (latestForecast?.payload ?? {}) as Record<string, unknown>;
        await evaluateAndDispatchAlertsForField(farmer.farmerId, {
          farmRecordId,
          farmName: rec.farm_name || `Farm #${farmRecordId}`,
          cropName: rec.crop_name,
          soilMoisture,
          airTemperature: airTemperature ?? (typeof fc.air_temperature === "number" ? fc.air_temperature : null) ?? latestWeather?.temperature ?? null,
          forecastRainMm: typeof fc.forecast_rainfall_24h === "number" ? fc.forecast_rainfall_24h : latestWeather?.rainfall_mm ?? null,
          mlIrrigationRequired: latestPred?.irrigation_needed ?? null,
          mlConfidence: latestPred?.irrigation_probability ?? null,
          recommendedLitres: latestPred?.water_litres ?? null,
          recommendedMm: latestPred?.irrigation_amount_mm ?? null,
        });
      })().catch(() => undefined);
    }

    return NextResponse.json({
      ok: true,
      saved: readings.length,
      valid: validCount,
      rejected: invalidCount,
      readings: summary,
      farmRecordId,
    });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const farmRecordId = await resolveFarmRecordId(farmer.farmerId, searchParams.get("farmRecordId") ?? undefined);
    if (isInvalidFarmRecord(farmRecordId)) return NextResponse.json({ ok: false, error: "Invalid farm record." }, { status: 400 });

    const sensorId = searchParams.get("sensorId");
    const sensorType = searchParams.get("sensorType");
    const limit = Number(searchParams.get("limit") ?? "50");

    const conditions = ["farm_id=$1"];
    const params: Array<string | number> = [farmer.farmerId];
    let idx = 2;
    if (farmRecordId != null) {
      conditions.push(`farm_record_id=$${idx++}`);
      params.push(farmRecordId);
    }
    // no farmRecordId filter: return all readings for this account (legacy/compat) so existing views keep working

    if (sensorId) {
      conditions.push(`sensor_id=$${idx++}`);
      params.push(sensorId);
    }
    if (sensorType) {
      conditions.push(`sensor_type=$${idx++}`);
      params.push(sensorType);
    }
    params.push(limit);

    const rows = await query(
      `SELECT * FROM sensor_readings WHERE ${conditions.join(" AND ")} ORDER BY recorded_at DESC LIMIT $${idx}`,
      params
    );
    return NextResponse.json({ ok: true, readings: rows, count: rows.length, farmRecordId });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
