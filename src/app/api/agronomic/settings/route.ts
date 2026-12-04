export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";

type SettingsRow = {
  id: number;
  soil_water_mm_per_m: number | null;
  root_depth_m: number | null;
  depletion_fraction: number | null;
  irrigation_efficiency: number | null;
};

function numOrNull(v: unknown, min?: number, max?: number): number | null | "invalid" {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return "invalid";
  if (min != null && n < min) return "invalid";
  if (max != null && n > max) return "invalid";
  return n;
}

export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const url = new URL(req.url);
    const farmRecordId = Number(url.searchParams.get("farmRecordId"));
    if (!Number.isFinite(farmRecordId) || farmRecordId <= 0) {
      return NextResponse.json({ ok: false, error: "farmRecordId is required." }, { status: 400 });
    }

    const row = await queryOne<SettingsRow>(
      `SELECT id, soil_water_mm_per_m, root_depth_m, depletion_fraction, irrigation_efficiency
         FROM crop_history
        WHERE id=$1 AND farm_id=$2`,
      [farmRecordId, farmer.farmerId]
    );
    if (!row) return NextResponse.json({ ok: false, error: "Farm record not found." }, { status: 404 });

    return NextResponse.json({
      ok: true,
      farmRecordId: row.id,
      settings: {
        soil_water_mm_per_m: row.soil_water_mm_per_m,
        root_depth_m: row.root_depth_m,
        depletion_fraction: row.depletion_fraction,
        irrigation_efficiency: row.irrigation_efficiency,
      },
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42703" || code === "42P01") {
      return NextResponse.json({ ok: false, error: "Database needs the latest migrations. Run: npm run migrate", code: "needs_migration" }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "Failed to load agronomic settings." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const farmRecordId = Number(body?.farmRecordId);
    if (!Number.isFinite(farmRecordId) || farmRecordId <= 0) {
      return NextResponse.json({ ok: false, error: "Valid farmRecordId is required." }, { status: 400 });
    }

    const owned = await queryOne<{ id: number }>(
      "SELECT id FROM crop_history WHERE id=$1 AND farm_id=$2",
      [farmRecordId, farmer.farmerId]
    );
    if (!owned) return NextResponse.json({ ok: false, error: "Farm record not found." }, { status: 404 });

    const soilWater = numOrNull(body?.soil_water_mm_per_m, 0);
    const rootDepth = numOrNull(body?.root_depth_m, 0);
    const depletion = numOrNull(body?.depletion_fraction, 0, 1);
    const efficiency = numOrNull(body?.irrigation_efficiency, 0, 1);

    if (soilWater === "invalid" || rootDepth === "invalid" || depletion === "invalid" || efficiency === "invalid") {
      return NextResponse.json({
        ok: false,
        error: "Invalid values. soil_water_mm_per_m and root_depth_m must be >= 0; depletion_fraction and irrigation_efficiency must be between 0 and 1.",
      }, { status: 400 });
    }

    await execute(
      `UPDATE crop_history
          SET soil_water_mm_per_m=$1, root_depth_m=$2, depletion_fraction=$3, irrigation_efficiency=$4
        WHERE id=$5 AND farm_id=$6`,
      [soilWater, rootDepth, depletion, efficiency, farmRecordId, farmer.farmerId]
    );

    return NextResponse.json({
      ok: true,
      farmRecordId,
      settings: {
        soil_water_mm_per_m: soilWater,
        root_depth_m: rootDepth,
        depletion_fraction: depletion,
        irrigation_efficiency: efficiency,
      },
      message: "Agronomic settings saved for this farm record.",
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42703" || code === "42P01") {
      return NextResponse.json({ ok: false, error: "Database needs the latest migrations. Run: npm run migrate", code: "needs_migration" }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "Failed to save agronomic settings." }, { status: 500 });
  }
}
