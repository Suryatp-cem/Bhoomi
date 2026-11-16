export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { hashPassword, queryOne } from "@/lib/db";
import { createSession } from "@/lib/auth";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { name, mobile, password, village, district, state, preferredLanguage } = body;
    if (![name, mobile, password, village, district, state].every(Boolean)) {
      return NextResponse.json({ ok: false, error: "missing" }, { status: 400 });
    }
    if (!/^[6-9]\d{9}$/.test(String(mobile))) {
      return NextResponse.json({ ok: false, error: "mobile" }, { status: 400 });
    }
    if (String(password).length < 8) {
      return NextResponse.json({ ok: false, error: "password" }, { status: 400 });
    }
    const existing = await queryOne<{ id: number }>("SELECT id FROM farms WHERE mobile=$1", [mobile]);
    if (existing) return NextResponse.json({ ok: false, error: "exists" }, { status: 409 });
    const { hash, salt } = hashPassword(String(password));
    const row = await queryOne<{ id: number }>(
      `INSERT INTO farms (
        farmer_name, mobile, password_hash, salt, farm_name, farm_location,
        village, district, state, farm_area, area_unit, soil_type, crop_name,
        planting_date, growth_stage, preferred_language
      ) VALUES ($1,$2,$3,$4,'','',$5,$6,$7,'','acres','','','', '', $8)
      RETURNING id`,
      [name, mobile, hash, salt, village, district, state, preferredLanguage || "en"]
    );
    const farmerId = row?.id as number;
    await createSession({ farmerId, name, mobile });
    return NextResponse.json({ ok: true, farmerId, name, mobile });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
