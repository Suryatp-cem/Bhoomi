export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { queryOne, query } from "@/lib/db";
import { getSessionFarmer } from "@/lib/auth";

export async function GET() {
  const farmer = await getSessionFarmer();
  if (!farmer) {
    const res = NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });
    res.cookies.delete("bhoomi_session");
    return res;
  }

  const farmerId = farmer.farmerId;
  const f = await queryOne<{
    id: number;
    name: string;
    mobile: string;
    village: string;
    district: string;
    state: string;
    preferred_language: string;
    mobile_verified: boolean;
    mobile_verified_at: string | null;
    sms_opt_in: boolean;
    sms_opt_in_at: string | null;
  }>(
    `SELECT id, farmer_name as name, mobile, village, district, state, preferred_language,
            mobile_verified, mobile_verified_at::text, sms_opt_in, sms_opt_in_at::text
       FROM farms WHERE id=$1`,
    [farmerId]
  );
  const farm = await queryOne(
    `SELECT id, farmer_name, mobile, village, district, state, farm_name, farm_location,
            farm_area, area_unit, soil_type, crop_name, planting_date, growth_stage,
            preferred_language, latitude, longitude, mobile_verified, sms_opt_in
       FROM farms WHERE id=$1`,
    [farmerId]
  );
  const sensors = await query("SELECT * FROM sensors WHERE farm_id=$1 ORDER BY id ASC", [farmerId]);
  return NextResponse.json({
    ok: true,
    farmer: f ? { ...farmer, ...f } : farmer,
    farm: farm || null,
    sensors,
  });
}
