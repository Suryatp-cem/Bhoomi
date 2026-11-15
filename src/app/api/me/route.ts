export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { queryOne, query } from "@/lib/db";
import { getSessionFarmer } from "@/lib/auth";

export async function GET(req: Request) {
  const farmer = await getSessionFarmer();
  if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

  const farmerId = farmer.farmerId;
  const f = await queryOne(
    "SELECT id, farmer_name as name, mobile, village, district, state, preferred_language FROM farms WHERE id=$1",
    [farmerId]
  );
  const farm = await queryOne("SELECT * FROM farms WHERE id=$1", [farmerId]);
  const sensors = await query("SELECT * FROM sensors WHERE farm_id=$1 ORDER BY id ASC", [farmerId]);
  return NextResponse.json({ ok: true, farmer, farm: farm || null, sensors });
}
