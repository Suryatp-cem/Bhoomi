export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import db from "@/lib/db";
import { validateAndNormalizeReading, type ValidatedReading } from "@/lib/sensorValidation";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { farmerId, readings } = body;

    if (!farmerId || !Array.isArray(readings) || readings.length === 0) {
      return NextResponse.json({ ok: false, error: "farmerId and readings array are required" }, { status: 400 });
    }

    const validInsert = db.prepare(
      `INSERT INTO sensor_readings (farmer_id, sensor_id, sensor_type, value, unit, status, recorded_at)
       VALUES (?, ?, ?, ?, ?, 'valid', ?)`,
    );
    const invalidInsert = db.prepare(
      `INSERT INTO sensor_readings (farmer_id, sensor_id, sensor_type, value, unit, status, recorded_at)
       VALUES (?, ?, ?, ?, ?, 'invalid', ?)`,
    );

    const now = new Date().toISOString();
    const tx = db.transaction(() => {
      for (const r of readings) {
        const reading: ValidatedReading = validateAndNormalizeReading(r.sensorType, r.value);
        const insert = reading.status === "valid" ? validInsert : invalidInsert;
        const valueToStore = reading.value ?? 0;
        insert.run(farmerId, r.sensorId, reading.sensorType, valueToStore, reading.unit, now);
      }
    });
    tx();

    const summary = readings.map((r) => {
      const reading = validateAndNormalizeReading(r.sensorType, r.value);
      return { sensorId: r.sensorId, status: reading.status, value: reading.value, unit: reading.unit, error: reading.error };
    });

    const validCount = summary.filter((s) => s.status === "valid").length;
    const invalidCount = summary.filter((s) => s.status !== "valid").length;

    return NextResponse.json({
      ok: true,
      saved: validCount,
      rejected: invalidCount,
      readings: summary,
    });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const farmerId = searchParams.get("farmerId");
  const sensorId = searchParams.get("sensorId");
  const sensorType = searchParams.get("sensorType");
  const limit = Number(searchParams.get("limit") ?? "50");

  if (!farmerId) return NextResponse.json({ ok: false, error: "farmerId is required" }, { status: 400 });

  let query = `SELECT * FROM sensor_readings WHERE farmer_id=?`;
  const params: Array<string | number> = [farmerId];

  if (sensorId) {
    query += ` AND sensor_id=?`;
    params.push(sensorId);
  }
  if (sensorType) {
    query += ` AND sensor_type=?`;
    params.push(sensorType);
  }
  query += ` ORDER BY recorded_at DESC LIMIT ?`;
  params.push(limit);

  const rows = db.prepare(query).all(...params);
  return NextResponse.json({ ok: true, readings: rows, count: rows.length });
}
