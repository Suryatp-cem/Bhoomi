export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { query, execute } from "@/lib/db";
import { getSessionFarmer } from "@/lib/auth";

export async function GET() {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    let rows = await query(
      `SELECT id, farm_id, farm_name, crop_name, planting_date, harvest_date, growth_stage, soil_type, farm_area, area_unit, location, notes, created_at
         FROM crop_history WHERE farm_id=$1 ORDER BY COALESCE(NULLIF(planting_date,''), NULL) DESC NULLS LAST, created_at DESC`,
      [farmer.farmerId]
    ).catch(async (e: unknown) => {
      const code = (e as { code?: string } | null)?.code;
      if (code === "42P01") return null;
      throw e;
    });

    if (rows && rows.length === 0) {
      await execute(
        `INSERT INTO crop_history (farm_id, farm_name, crop_name, planting_date, growth_stage, soil_type, farm_area, area_unit, location)
         SELECT id, farm_name, crop_name, NULLIF(planting_date,''), growth_stage, soil_type, NULLIF(farm_area,''), COALESCE(NULLIF(area_unit,''), 'acres'),
                NULLIF(TRIM(BOTH ', ' FROM CONCAT_WS(', ', NULLIF(farm_location,''), NULLIF(village,''), NULLIF(district,''))), '')
           FROM farms WHERE id=$1 AND (COALESCE(crop_name,'') <> '' OR COALESCE(farm_name,'') <> '')`,
        [farmer.farmerId]
      ).catch(() => null);
      rows = await query(
        `SELECT id, farm_id, farm_name, crop_name, planting_date, harvest_date, growth_stage, soil_type, location, notes, created_at
           FROM crop_history WHERE farm_id=$1 ORDER BY COALESCE(NULLIF(planting_date,''), NULL) DESC NULLS LAST, created_at DESC`,
        [farmer.farmerId]
      ).catch(() => []);
    }

    if (rows === null) {
      return NextResponse.json({ ok: false, error: "Database needs the latest migrations. Run: npm run migrate", code: "needs_migration" }, { status: 503 });
    }
    return NextResponse.json({ ok: true, crops: rows });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
