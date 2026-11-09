export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import db from "@/lib/db";

export async function POST(req: Request) {
  try {
    const { farmerId, sensors } = await req.json();
    if (!farmerId || !Array.isArray(sensors)) return NextResponse.json({ ok: false }, { status: 400 });
    const del = db.prepare("DELETE FROM sensors WHERE farmer_id=?");
    const ins = db.prepare(`INSERT INTO sensors (farmer_id,sensor_name,sensor_id,sensor_type,associated_farm,sensor_location,installation_date,status) VALUES (?,?,?,?,?,?,?,?)`);
    const tx = db.transaction(() => {
      del.run(farmerId);
      for (const s of sensors) ins.run(farmerId,s.sensorName,s.sensorId,s.sensorType,s.associatedFarm,s.sensorLocation,s.installationDate,s.status);
    });
    tx();
    return NextResponse.json({ ok: true });
  } catch { return NextResponse.json({ ok: false, error: "server" }, { status: 500 }); }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const farmerId = searchParams.get("farmerId");
  if (!farmerId) return NextResponse.json({ ok: false }, { status: 400 });
  const sensors = db.prepare("SELECT * FROM sensors WHERE farmer_id=? ORDER BY id ASC").all(farmerId);
  return NextResponse.json({ ok: true, sensors });
}
