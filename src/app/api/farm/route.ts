export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import db from "@/lib/db";

export async function POST(req: Request) {
  try {
    const b = await req.json();
    if (!b.farmerId || !b.farmName) return NextResponse.json({ ok: false }, { status: 400 });
    db.prepare("DELETE FROM farms WHERE farmer_id=?").run(b.farmerId);
    db.prepare(`INSERT INTO farms (farmer_id,farm_name,farm_location,village,district,farm_area,area_unit,soil_type,crop_name,planting_date,growth_stage)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(b.farmerId,b.farmName,b.farmLocation,b.village,b.district,b.farmArea,b.areaUnit,b.soilType,b.cropName,b.plantingDate,b.growthStage);
    return NextResponse.json({ ok: true });
  } catch { return NextResponse.json({ ok: false, error: "server" }, { status: 500 }); }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const farmerId = searchParams.get("farmerId");
  if (!farmerId) return NextResponse.json({ ok: false }, { status: 400 });
  const farm = db.prepare("SELECT * FROM farms WHERE farmer_id=? ORDER BY id DESC LIMIT 1").get(farmerId);
  return NextResponse.json({ ok: true, farm: farm || null });
}
