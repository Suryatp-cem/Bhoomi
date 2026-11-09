export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import db from "@/lib/db";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const farmerId = searchParams.get("farmerId");
  if (!farmerId) return NextResponse.json({ ok: false }, { status: 400 });
  const farmer = db.prepare("SELECT id,name,mobile,village,district,state,preferred_language FROM farmers WHERE id=?").get(farmerId);
  const farm = db.prepare("SELECT * FROM farms WHERE farmer_id=? ORDER BY id DESC LIMIT 1").get(farmerId);
  const sensors = db.prepare("SELECT * FROM sensors WHERE farmer_id=? ORDER BY id ASC").all(farmerId);
  return NextResponse.json({ ok: true, farmer, farm: farm || null, sensors });
}
