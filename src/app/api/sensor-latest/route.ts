export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

type LatestRow = {
  moisture: number | null; soil_temperature: number | null; air_temperature: number | null;
  humidity: number | null; rainfall: number | null; ec: number | null; ph: number | null;
  recorded_at: string;
};

export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const url = new URL(req.url);
    const farmRecordIdRaw = url.searchParams.get("farmRecordId");
    const farmId = farmer.farmerId;

    const farmRecordId = farmRecordIdRaw && farmRecordIdRaw !== "" ? parseInt(farmRecordIdRaw, 10) : null;
    const sql = farmRecordId != null
      ? "farm_id=$1 AND farm_record_id=$2 AND status='valid'"
      : "farm_id=$1 AND farm_record_id IS NULL AND status='valid'";
    const params = farmRecordId != null ? [farmId, farmRecordId] : [farmId];

    const latest = await queryOne<LatestRow>(
      `SELECT moisture, soil_temperature, air_temperature, humidity, rainfall, ec, ph, recorded_at
         FROM sensor_readings WHERE ${sql} ORDER BY recorded_at DESC LIMIT 1`,
      params,
    );

    // Last 10 moisture readings for trend
    const trend = await query<{ moisture: number | null; recorded_at: string }>(
      `SELECT moisture, recorded_at FROM sensor_readings WHERE ${sql} AND moisture IS NOT NULL ORDER BY recorded_at DESC LIMIT 10`,
      params,
    );

    return NextResponse.json({
      ok: true,
      latest: latest ?? null,
      trend: trend.map((r) => ({ moisture: r.moisture, recorded_at: r.recorded_at })),
      has_readings: latest != null,
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01") return NextResponse.json({ ok: false, error: "Run: npm run migrate", code: "needs_migration", latest: null, trend: [] }, { status: 503 });
    return NextResponse.json({ ok: false, error: "Failed to load sensor data.", latest: null, trend: [] }, { status: 500 });
  }
}
