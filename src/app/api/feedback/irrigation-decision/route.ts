export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) {
      return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });
    }
    const farmId = farmer.farmerId;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const farmRecordIdRaw = body?.farmRecordId;
    let farmRecordId: number | null = null;
    if (farmRecordIdRaw != null && farmRecordIdRaw !== "") {
      const id = Number(farmRecordIdRaw);
      if (!Number.isFinite(id) || id <= 0) {
        return NextResponse.json({ ok: false, error: "Invalid farm record." }, { status: 400 });
      }
      const owned = await queryOne<{ id: number }>(
        "SELECT id FROM crop_history WHERE id=$1 AND farm_id=$2",
        [id, farmId]
      );
      if (!owned) {
        return NextResponse.json({ ok: false, error: "Invalid farm record or not owned." }, { status: 400 });
      }
      farmRecordId = id;
    }

    const decisionId = typeof body?.decisionId === "string" ? body.decisionId.slice(0, 100) : null;
    const decisionType = typeof body?.decisionType === "string" ? body.decisionType : null;
    if (!decisionType || !["ml_v1", "ml_v2", "agronomic"].includes(decisionType)) {
      return NextResponse.json({ ok: false, error: "decisionType must be 'ml_v1', 'ml_v2', or 'agronomic'." }, { status: 400 });
    }

    const irrigationNecessary = body?.irrigation_necessary;
    if (typeof irrigationNecessary !== "boolean") {
      return NextResponse.json({ ok: false, error: "irrigation_necessary must be a boolean." }, { status: 400 });
    }

    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    if (!reason) {
      return NextResponse.json({ ok: false, error: "reason is required." }, { status: 400 });
    }

    const verifiedBy = typeof body?.verified_by === "string" ? body.verified_by.trim() : "";
    if (!verifiedBy) {
      return NextResponse.json({ ok: false, error: "verified_by is required." }, { status: 400 });
    }

    const irrigationPerformed = body?.irrigation_performed;
    if (typeof irrigationPerformed !== "boolean") {
      return NextResponse.json({ ok: false, error: "irrigation_performed must be a boolean." }, { status: 400 });
    }

    let actualWaterQuantityMm: number | null = null;
    if (body?.actual_water_quantity_mm != null && body?.actual_water_quantity_mm !== "") {
      const v = Number(body.actual_water_quantity_mm);
      if (!Number.isFinite(v) || v < 0) {
        return NextResponse.json({ ok: false, error: "actual_water_quantity_mm must be a non-negative number." }, { status: 400 });
      }
      actualWaterQuantityMm = v;
    }

    const notes = typeof body?.notes === "string" ? body.notes.trim() : null;

    await execute(
      `INSERT INTO irrigation_decision_feedback
        (farm_id, farm_record_id, decision_id, decision_type, irrigation_necessary, reason, verified_by,
         irrigation_performed, actual_water_quantity_mm, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [farmId, farmRecordId, decisionId, decisionType, irrigationNecessary, reason, verifiedBy, irrigationPerformed, actualWaterQuantityMm, notes]
    );

    return NextResponse.json({
      ok: true,
      message: "Verified decision feedback recorded.",
      farmId,
      farmRecordId,
      decisionType,
      irrigationNecessary,
      irrigationPerformed,
      actualWaterQuantityMm,
      recordedAt: new Date().toISOString(),
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01" || code === "42703") {
      return NextResponse.json({ ok: false, error: "Database needs the latest migrations. Run: npm run migrate", code: "needs_migration" }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "Unexpected error while recording feedback." }, { status: 500 });
  }
}
