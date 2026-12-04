/**
 * /api/notifications/resolve
 *
 * Manually resolve (close) an active field alert for the authenticated
 * farmer's owned farm record. Auto-resolution already occurs when the
 * underlying condition clears during evaluation; this endpoint lets a
 * farmer close an alert explicitly once the issue has been addressed.
 *
 * Ownership is enforced via the authenticated farmer's id.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { queryOne, execute } from "@/lib/db";
import { logDelivery } from "@/lib/notifications";

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) {
      return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const farmRecordId = Number(body.farmRecordId);
    const alertCode = typeof body.alertCode === "string" ? body.alertCode.trim() : "";

    if (!Number.isFinite(farmRecordId) || farmRecordId <= 0) {
      return NextResponse.json({ ok: false, error: "farmRecordId is required." }, { status: 400 });
    }
    if (!alertCode) {
      return NextResponse.json({ ok: false, error: "alertCode is required." }, { status: 400 });
    }

    // Verify ownership of the farm record.
    const owned = await queryOne<{ id: number }>(
      `SELECT id FROM crop_history WHERE id = $1 AND farm_id = $2`,
      [farmRecordId, farmer.farmerId]
    );
    if (!owned) {
      return NextResponse.json({ ok: false, error: "Farm record not found." }, { status: 404 });
    }

    const result = await queryOne<{ id: number; alert_code: string; resolved_at: string | null }>(
      `UPDATE active_field_alerts
          SET resolved_at = NOW()
        WHERE farmer_id = $1 AND farm_record_id = $2
          AND alert_code = $3
          AND resolved_at IS NULL
        RETURNING id, alert_code, resolved_at::text`,
      [farmer.farmerId, farmRecordId, alertCode]
    );

    if (!result) {
      return NextResponse.json(
        { ok: false, error: "No active alert found to resolve." },
        { status: 404 }
      );
    }

    await logDelivery(
      farmer.farmerId,
      farmRecordId,
      "push",
      alertCode,
      "info",
      null,
      `Alert ${alertCode} resolved by farmer.`,
      "sent",
      null,
      "Manually resolved via /api/notifications/resolve"
    ).catch(() => undefined);

    return NextResponse.json({
      ok: true,
      message: `Alert "${alertCode}" resolved.`,
      alert: result,
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01") {
      return NextResponse.json({ ok: false, error: "Run: npm run migrate" }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "Failed to resolve alert." }, { status: 500 });
  }
}
