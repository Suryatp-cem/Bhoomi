export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { queryOne, execute } from "@/lib/db";
import { getSessionFarmer } from "@/lib/auth";

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const b = await req.json();
    if (!b.farmName) return NextResponse.json({ ok: false, error: "farmName required" }, { status: 400 });
    await execute(
      `UPDATE farms SET farm_name=$1, farm_location=$2, village=$3, district=$4,
        farm_area=$5, area_unit=$6, soil_type=$7, crop_name=$8, planting_date=$9, growth_stage=$10
       WHERE id=$11`,
      [
        b.farmName, b.farmLocation, b.village, b.district,
        b.farmArea, b.areaUnit, b.soilType, b.cropName, b.plantingDate, b.growthStage,
        farmer.farmerId,
      ]
    );
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const farm = await queryOne(
      "SELECT * FROM farms WHERE id=$1",
      [farmer.farmerId]
    );
    return NextResponse.json({ ok: true, farm: farm || null });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
