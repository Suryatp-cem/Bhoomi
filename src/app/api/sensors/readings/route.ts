export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { execute, query, queryOne } from "@/lib/db";
import { validateAndNormalizeReading } from "@/lib/sensorValidation";
import { getSessionFarmer } from "@/lib/auth";

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const body = await req.json();
    const { sensor_id, soil_moisture, temperature, humidity, recorded_at } = body ?? {};

    if (!sensor_id) {
      return NextResponse.json({ ok: false, error: "sensor_id is required" }, { status: 400 });
    }

    const ts = recorded_at ? new Date(recorded_at).toISOString() : new Date().toISOString();
    const results: Array<{ metric: string; status: string; value: number | null; unit: string; error?: string }> = [];

    const fields: Array<{ key: string; sensorType: string; raw: unknown; col: "moisture" | "temperature" | "humidity" }> = [
      { key: "soil_moisture", sensorType: "soil", raw: soil_moisture, col: "moisture" },
      { key: "temperature", sensorType: "temp", raw: temperature, col: "temperature" },
      { key: "humidity", sensorType: "humidity", raw: humidity, col: "humidity" },
    ];

    const present = fields.filter((f) => f.raw !== undefined);
    if (present.length === 0) {
      return NextResponse.json({ ok: false, error: "At least one of soil_moisture, temperature, humidity is required" }, { status: 400 });
    }

    let moisture: number | null = null;
    let temp: number | null = null;
    let hum: number | null = null;
    let overallStatus: "valid" | "invalid" = "valid";
    let primaryType = "combined";
    let primaryValue: number | null = null;
    let primaryUnit = "";

    for (const f of present) {
      const v = validateAndNormalizeReading(f.sensorType, f.raw);
      results.push({ metric: f.key, status: v.status, value: v.value, unit: v.unit, error: v.error });
      if (v.status !== "valid") overallStatus = "invalid";
      if (f.col === "moisture") moisture = v.value;
      if (f.col === "temperature") temp = v.value;
      if (f.col === "humidity") hum = v.value;
      if (primaryValue === null && v.value !== null) {
        primaryType = f.sensorType;
        primaryValue = v.value;
        primaryUnit = v.unit;
      }
    }

    await execute(
      `INSERT INTO sensor_readings
        (farm_id, sensor_id, sensor_type, moisture, temperature, humidity, value, unit, status, recorded_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [farmer.farmerId, sensor_id, primaryType, moisture, temp, hum, primaryValue, primaryUnit, overallStatus, ts]
    );

    return NextResponse.json({ ok: true, farm_id: farmer.farmerId, sensor_id, status: overallStatus, recorded_at: ts, readings: results }, { status: 201 });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const limit = Number(searchParams.get("limit") ?? "50");
    const rows = await query(
      "SELECT * FROM sensor_readings WHERE farm_id=$1 ORDER BY recorded_at DESC LIMIT $2",
      [farmer.farmerId, limit]
    );
    return NextResponse.json({ ok: true, readings: rows, count: rows.length });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
