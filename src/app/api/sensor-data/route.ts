export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { execute, query } from "@/lib/db";
import { validateAndNormalizeReading, type ValidatedReading } from "@/lib/sensorValidation";
import { getSessionFarmer } from "@/lib/auth";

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

    const now = new Date().toISOString();
    const summary: Array<{ sensorId: string; status: string; value: number | null; unit: string; error?: string }> = [];

    for (const r of readings) {
      const reading: ValidatedReading = validateAndNormalizeReading(r.sensorType, r.value, r.unit);
      const cols = valueColumns(reading.sensorType, reading.value);
      await execute(
        `INSERT INTO sensor_readings
          (farm_id, sensor_id, sensor_type, moisture, temperature, humidity, value, unit, status, recorded_at,
           soil_temperature, air_temperature, water_level, rainfall, source, quality_flag, raw_payload)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'manual',$15,$16::jsonb)`,
        [
          farmer.farmerId,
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

    return NextResponse.json({
      ok: true,
      saved: readings.length,
      valid: validCount,
      rejected: invalidCount,
      readings: summary,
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
    const sensorId = searchParams.get("sensorId");
    const sensorType = searchParams.get("sensorType");
    const limit = Number(searchParams.get("limit") ?? "50");

    const conditions = ["farm_id=$1"];
    const params: Array<string | number> = [farmer.farmerId];
    let idx = 2;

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
    return NextResponse.json({ ok: true, readings: rows, count: rows.length });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
