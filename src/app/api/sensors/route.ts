export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { execute, query } from "@/lib/db";
import { getSessionFarmer } from "@/lib/auth";

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const { sensors } = await req.json();
    if (!Array.isArray(sensors)) return NextResponse.json({ ok: false, error: "sensors array required" }, { status: 400 });
    await execute("DELETE FROM sensors WHERE farm_id=$1", [farmer.farmerId]);
    for (const s of sensors) {
      await execute(
        `INSERT INTO sensors (farm_id, sensor_name, sensor_id, sensor_type, associated_farm, sensor_location, installation_date, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [farmer.farmerId, s.sensorName, s.sensorId, s.sensorType, s.associatedFarm, s.sensorLocation, s.installationDate, s.status]
      );
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const sensors = await query("SELECT * FROM sensors WHERE farm_id=$1 ORDER BY id ASC", [farmer.farmerId]);
    return NextResponse.json({ ok: true, sensors });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
