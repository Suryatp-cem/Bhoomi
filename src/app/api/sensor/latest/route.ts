export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { queryOne } from "@/lib/db";
import { getSessionFarmer } from "@/lib/auth";

export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const farmRecordId = searchParams.get("farmRecordId");
    if (!farmRecordId) {
      return NextResponse.json({ ok: false, error: "farmRecordId is required" }, { status: 422 });
    }

    const id = Number(farmRecordId);
    if (!Number.isFinite(id) || id <= 0) {
      return NextResponse.json({ ok: false, error: "Invalid farmRecordId" }, { status: 422 });
    }

    // Verify farm record belongs to this farmer
    const rec = await queryOne<{ id: number; farm_id: number }>(
      "SELECT id, farm_id FROM crop_history WHERE id=$1 AND farm_id=$2",
      [id, farmer.farmerId]
    );
    if (!rec) {
      return NextResponse.json({ ok: false, error: "Farm record not found." }, { status: 404 });
    }

    // Get the latest valid soil sensor reading for this farm record
    const reading = await queryOne<{
      id: number;
      moisture: number | null;
      temperature: number | null;
      humidity: number | null;
      soil_temperature: number | null;
      air_temperature: number | null;
      rainfall: number | null;
      recorded_at: string;
      source: string | null;
      status: string | null;
    }>(
      `SELECT id, moisture, temperature, humidity, soil_temperature, air_temperature,
              rainfall, recorded_at, source, status
       FROM sensor_readings
       WHERE farm_record_id=$1 AND status='valid' AND moisture IS NOT NULL
       ORDER BY recorded_at DESC
       LIMIT 1`,
      [id]
    );

    if (!reading) {
      return NextResponse.json({ ok: true, reading: null });
    }

    return NextResponse.json({ ok: true, reading });
  } catch (err) {
    console.error("[sensor/latest]", err);
    return NextResponse.json({ ok: false, error: "Failed to load sensor data." }, { status: 500 });
  }
}
