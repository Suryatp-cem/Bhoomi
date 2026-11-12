export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { queryOne, query } from "@/lib/db";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const farmerId = searchParams.get("farmerId");
  if (!farmerId) return NextResponse.json({ ok: false }, { status: 400 });
  const farmer = await queryOne(
    "SELECT id, farmer_name as name, mobile, village, district, state, preferred_language FROM farms WHERE id=$1",
    [farmerId]
  );
  const farm = await queryOne("SELECT * FROM farms WHERE id=$1", [farmerId]);
  const sensors = await query("SELECT * FROM sensors WHERE farm_id=$1 ORDER BY id ASC", [farmerId]);
  return NextResponse.json({ ok: true, farmer, farm: farm || null, sensors });
}
