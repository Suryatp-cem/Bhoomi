export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { execute, query, queryOne } from "@/lib/db";
import {
  READING_SOURCES,
  validateReadingRecord,
  type ReadingSource,
} from "@/lib/sensorValidation";
import { getSessionFarmer } from "@/lib/auth";
import { isInvalidFarmRecord, resolveFarmRecordId } from "@/lib/farmRecord";
import { writeSensorPointToInflux } from "@/lib/timeseries";
import { evaluateAndDispatchAlertsForField } from "@/lib/notifications";

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = v instanceof Date ? v.toISOString() : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ ok: false, error: "JSON body required" }, { status: 400 });
    }
    const sensorId = typeof body.sensor_id === "string" ? body.sensor_id.trim() : "";
    if (!sensorId) {
      return NextResponse.json({ ok: false, error: "sensor_id is required" }, { status: 400 });
    }
    const rawFr = (body as { farmRecordId?: unknown }).farmRecordId ?? new URL(req.url).searchParams.get("farmRecordId");
    const farmRecordId = await resolveFarmRecordId(farmer.farmerId, rawFr);
    if (isInvalidFarmRecord(farmRecordId)) return NextResponse.json({ ok: false, error: "Invalid farm record." }, { status: 400 });
    if (farmRecordId == null) {
      const n = await queryOne<{ c: string }>("SELECT COUNT(*)::text AS c FROM crop_history WHERE farm_id=$1", [farmer.farmerId]);
      if (Number(n?.c ?? 0) > 1) return NextResponse.json({ ok: false, error: "Select a farm record before submitting readings." }, { status: 400 });
    }

    const source: ReadingSource = body.source ?? "iot_gateway_rest";
    if (!READING_SOURCES.includes(source)) {
      return NextResponse.json(
        { ok: false, error: `source must be one of: ${READING_SOURCES.join(", ")}` },
        { status: 400 },
      );
    }

    const scopeSql = farmRecordId == null ? "farm_id=$1 AND farm_record_id IS NULL" : "farm_id=$1 AND farm_record_id=$2";
    const scopeParams = farmRecordId == null ? [farmer.farmerId] : [farmer.farmerId, farmRecordId];
    const prev = await queryOne<{ moisture: number | null; recorded_at: string }>(
      `SELECT moisture, recorded_at FROM sensor_readings
        WHERE ${scopeSql} AND sensor_id=$${scopeParams.length + 1} AND status='valid' AND moisture IS NOT NULL
        ORDER BY recorded_at DESC LIMIT 1`,
      [...scopeParams, sensorId],
    );

    const v = validateReadingRecord(body, {
      previous: prev ? { moisture: prev.moisture, recordedAt: new Date(prev.recorded_at) } : null,
    });

    if (!v.recordedAt) {
      return NextResponse.json({ ok: false, status: "invalid", errors: v.errors, warnings: v.warnings }, { status: 422 });
    }

    const dup = await queryOne(
      `SELECT id FROM sensor_readings WHERE ${scopeSql} AND sensor_id=$${scopeParams.length + 1} AND recorded_at=$${scopeParams.length + 2} LIMIT 1`,
      [...scopeParams, sensorId, v.recordedAt],
    );
    if (dup) {
      return NextResponse.json(
        { ok: false, error: "A reading for this sensor and time already exists.", code: "duplicate" },
        { status: 409 },
      );
    }

    const n = v.normalized;
    const primary =
      n.moisture !== null
        ? { type: "soil", value: n.moisture, unit: "%" }
        : n.air_temperature !== null
          ? { type: "temp", value: n.air_temperature, unit: "°C" }
          : n.humidity !== null
            ? { type: "humidity", value: n.humidity, unit: "%" }
            : { type: "combined", value: null as number | null, unit: "" };

    await execute(
      `INSERT INTO sensor_readings
        (farm_id, farm_record_id, sensor_id, sensor_type, moisture, temperature, humidity, value, unit, status,
         soil_temperature, air_temperature, water_level, rainfall, source, quality_flag, warnings, raw_payload, recorded_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18::jsonb,$19)`,
      [
        farmer.farmerId,
        farmRecordId,
        sensorId,
        primary.type,
        n.moisture,
        n.air_temperature,
        n.humidity,
        primary.value,
        primary.unit,
        v.status,
        n.soil_temperature,
        n.air_temperature,
        n.water_level,
        n.rainfall,
        source,
        v.qualityFlag,
        JSON.stringify(v.warnings),
        JSON.stringify(body),
        v.recordedAt,
      ],
    );

    void writeSensorPointToInflux({
      farmId: farmer.farmerId,
      farmRecordId,
      sensorId,
      source,
      qualityFlag: v.qualityFlag,
      recordedAtIso: v.recordedAt,
      moisture: n.moisture,
      soilTemperature: n.soil_temperature,
      airTemperature: n.air_temperature,
      humidity: n.humidity,
      waterLevel: n.water_level,
      rainfall: n.rainfall,
    });

    if (v.status === "valid" && farmRecordId != null) {
      void (async () => {
        const rec = await queryOne<{ farm_name: string | null; crop_name: string | null }>(
          `SELECT farm_name, crop_name FROM crop_history WHERE id=$1 AND farm_id=$2`,
          [farmRecordId, farmer.farmerId]
        );
        if (!rec) return;
        const [latestPred, latestWeather, latestForecast] = await Promise.all([
          queryOne<{
            irrigation_needed: boolean | null;
            irrigation_probability: number | null;
            irrigation_amount_mm: number | null;
            water_litres: number | null;
          }>(
            `SELECT irrigation_needed, irrigation_probability, irrigation_amount_mm, water_litres
               FROM ml_prediction_history
              WHERE farm_id=$1 AND farm_record_id=$2
              ORDER BY created_at DESC LIMIT 1`,
            [farmer.farmerId, farmRecordId]
          ).catch(() => null),
          queryOne<{ temperature: number | null; rainfall_mm: number | null }>(
            `SELECT temperature, rainfall_mm
               FROM weather_records
              WHERE farm_id=$1 AND farm_record_id=$2
              ORDER BY recorded_at DESC LIMIT 1`,
            [farmer.farmerId, farmRecordId]
          ).catch(() => null),
          queryOne<{ payload: Record<string, unknown> }>(
            `SELECT payload
               FROM weather_forecast_cache
              WHERE farm_id=$1 AND farm_record_id=$2
              ORDER BY fetched_at DESC LIMIT 1`,
            [farmer.farmerId, farmRecordId]
          ).catch(() => null),
        ]);
        const fc = (latestForecast?.payload ?? {}) as Record<string, unknown>;
        await evaluateAndDispatchAlertsForField(farmer.farmerId, {
          farmRecordId,
          farmName: rec.farm_name || `Farm #${farmRecordId}`,
          cropName: rec.crop_name,
          soilMoisture: n.moisture ?? null,
          airTemperature:
            n.air_temperature ??
            (typeof fc.air_temperature === "number" ? fc.air_temperature : null) ??
            latestWeather?.temperature ??
            null,
          forecastRainMm:
            typeof fc.forecast_rainfall_24h === "number"
              ? fc.forecast_rainfall_24h
              : latestWeather?.rainfall_mm ?? null,
          mlIrrigationRequired: latestPred?.irrigation_needed ?? null,
          mlConfidence: latestPred?.irrigation_probability ?? null,
          recommendedLitres: latestPred?.water_litres ?? null,
          recommendedMm: latestPred?.irrigation_amount_mm ?? null,
        });
      })().catch(() => undefined);
    }

    return NextResponse.json(
      {
        ok: v.status === "valid",
        farm_id: farmer.farmerId,
        farm_record_id: farmRecordId,
        sensor_id: sensorId,
        status: v.status,
        quality_flag: v.qualityFlag,
        recorded_at: v.recordedAt,
        normalized: n,
        readings: v.metrics,
        errors: v.errors,
        warnings: v.warnings,
      },
      { status: v.status === "valid" ? 201 : 422 },
    );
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

    const conditions = ["farm_id=$1"];
    const params: Array<string | number> = [farmer.farmerId];
    if (farmRecordId != null) {
      params.push(farmRecordId);
      conditions.push(`farm_record_id=$${params.length}`);
    } else {
      // no specific record: if multiple exist, caller should specify; but for legacy/single include all account rows
      const n = await queryOne<{ c: string }>("SELECT COUNT(*)::text AS c FROM crop_history WHERE farm_id=$1", [farmer.farmerId]);
      if (Number(n?.c ?? 0) <= 1) {
        conditions.push("(farm_record_id IS NULL OR farm_record_id IS NOT NULL)");
      } else {
        // multiple records: prefer showing legacy-unassigned only? safer to require selection - but keep existing behavior by returning all
        conditions.push("(farm_record_id IS NULL OR farm_record_id IS NOT NULL)");
      }
    }
    const add = (sql: string, value: string | number) => {
      params.push(value);
      conditions.push(sql.replace("?", `$${params.length}`));
    };

    const sensorId = searchParams.get("sensorId");
    if (sensorId) add("sensor_id=?", sensorId);

    for (const [name, col] of [["status", "status"], ["quality", "quality_flag"], ["source", "source"]] as const) {
      const val = searchParams.get(name);
      if (val) add(`${col}=?`, val);
    }
    for (const [name, op] of [["from", ">="], ["to", "<="]] as const) {
      const val = searchParams.get(name);
      if (val) {
        const d = new Date(val);
        if (Number.isNaN(d.getTime())) {
          return NextResponse.json({ ok: false, error: `'${name}' is not a valid date` }, { status: 400 });
        }
        add(`recorded_at ${op} ?`, d.toISOString());
      }
    }

    const isCsv = searchParams.get("format") === "csv";
    const limit = Math.min(Math.max(Number(searchParams.get("limit") ?? (isCsv ? "5000" : "50")) || 50, 1), isCsv ? 5000 : 500);
    const offset = Math.max(Number(searchParams.get("offset") ?? "0") || 0, 0);
    const where = conditions.join(" AND ");

    const rows = await query(
      `SELECT * FROM sensor_readings WHERE ${where} ORDER BY recorded_at DESC LIMIT ${limit} OFFSET ${offset}`,
      params,
    );

    if (isCsv) {
      const cols = [
        "recorded_at", "sensor_id", "farm_record_id", "moisture", "soil_temperature", "air_temperature", "humidity",
        "water_level", "rainfall", "status", "quality_flag", "source",
      ];
      const csv = [cols.join(",")]
        .concat(rows.map((r) => cols.map((c) => csvCell((r as Record<string, unknown>)[c])).join(",")))
        .join("\n");
      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="bhoomi-sensor-history.csv"',
        },
      });
    }

    const totalRow = await queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM sensor_readings WHERE ${where}`,
      params,
    );
    return NextResponse.json({
      ok: true,
      readings: rows,
      count: rows.length,
      total: Number(totalRow?.count ?? 0),
      limit,
      offset,
      farmRecordId,
    });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
