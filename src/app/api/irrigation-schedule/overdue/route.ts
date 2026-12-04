/**
 * /api/irrigation-schedule/overdue
 *
 * Detects irrigation schedules whose scheduled time has passed without
 * a completion update. Marks them as 'overdue' if they are still in
 * 'scheduled', 'confirmed', or 'suggested' status.
 *
 * Returns a list of overdue schedules with guidance for the farmer.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { query } from "@/lib/db";
import { localDateYmd } from "@/lib/irrigationWaterSync";

export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const url = new URL(req.url);
    const farmRecordIdParam = url.searchParams.get("farmRecordId");
    const farmRecordId = farmRecordIdParam ? Number(farmRecordIdParam) : null;

    const now = new Date();
    const today = localDateYmd(now);
    const currentTime = now.toTimeString().slice(0, 5); // HH:MM

    const farmFilterSql = farmRecordId && Number.isFinite(farmRecordId) ? " AND farm_record_id=$4" : "";
    const overdueParams: (string | number)[] = [farmer.farmerId, today, currentTime];
    if (farmRecordId && Number.isFinite(farmRecordId)) overdueParams.push(farmRecordId);

    // Find schedules that are past due (past their end_time) but not yet completed/skipped
    const duePending = await query<Record<string, unknown>>(
      `SELECT id, farm_record_id, crop_name, growth_stage, status,
              TO_CHAR(scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
              scheduled_time::text AS scheduled_time,
              water_litres, irrigation_amount_mm, priority, reason, missed_reason
         FROM irrigation_schedules
        WHERE farmer_id=$1
          ${farmFilterSql}
          AND status IN ('pending', 'scheduled', 'confirmed', 'suggested')
          AND (
            scheduled_date < $2::date
            OR (scheduled_date = $2::date AND COALESCE(end_time, scheduled_time) < $3::time)
          )
        ORDER BY scheduled_date ASC, scheduled_time ASC`,
      overdueParams
    );

    // Auto-mark due pending sessions as overdue in the database (idempotent)
    if (duePending.length > 0) {
      const ids = duePending.map((r) => Number(r.id));
      await query(
        `UPDATE irrigation_schedules
           SET status='overdue', missed_at=COALESCE(missed_at, NOW()), updated_at=NOW()
         WHERE id = ANY($1::int[])
           AND status IN ('pending', 'scheduled', 'confirmed', 'suggested')`,
        [ids]
      );
    }

    // Load all active missed / overdue sessions for display (not yet completed or rescheduled)
    const missedParams: (string | number)[] = [farmer.farmerId];
    let missedWhere = "WHERE s.farmer_id=$1 AND s.status IN ('overdue', 'not_done', 'missed')";
    if (farmRecordId && Number.isFinite(farmRecordId)) {
      missedParams.push(farmRecordId);
      missedWhere += ` AND s.farm_record_id=$${missedParams.length}`;
    }
    const missedRows = await query<Record<string, unknown>>(
      `SELECT s.id, s.farm_record_id, c.farm_name, COALESCE(s.crop_name, c.crop_name) AS crop_name,
              s.growth_stage, s.status,
              TO_CHAR(s.scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
              s.scheduled_time::text AS scheduled_time,
              s.water_litres, s.irrigation_amount_mm, s.priority, s.reason, s.missed_reason
         FROM irrigation_schedules s
         LEFT JOIN crop_history c ON c.id = s.farm_record_id
        ${missedWhere}
        ORDER BY s.scheduled_date DESC, s.scheduled_time DESC
        LIMIT 15`,
      missedParams
    );

    const guidanceList = missedRows.map((r) => ({
      id: r.id,
      farm_record_id: r.farm_record_id,
      farm_name: r.farm_name ?? null,
      crop_name: r.crop_name,
      growth_stage: r.growth_stage,
      status: r.status,
      scheduled_date: r.scheduled_date,
      scheduled_time: r.scheduled_time,
      priority: r.priority ?? "medium",
      reason: r.reason ?? "Scheduled irrigation session.",
      missed_reason: r.missed_reason ?? null,
      water_litres: r.water_litres ?? 0,
      next_action:
        r.missed_reason === "water_unavailable"
          ? "Check tank/well supply and reschedule a reduced session when water is available."
          : r.missed_reason === "rainfall" || r.missed_reason === "weather"
            ? "Check actual field moisture before rescheduling."
            : "Mark completed if already watered, or reschedule to the next cool morning/evening window.",
      actions: [
        { label: "Mark Completed", value: "completed" },
        { label: "Mark Missed", value: "missed" },
        { label: "Reschedule", value: "rescheduled" },
      ],
    }));

    return NextResponse.json({
      ok: true,
      overdue_count: guidanceList.length,
      overdue: guidanceList,
      message: guidanceList.length > 0
        ? `${guidanceList.length} irrigation session(s) are overdue. Please update their status.`
        : "No overdue irrigation schedules.",
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01") {
      return NextResponse.json({ ok: false, error: "Database needs migrations. Run: npm run migrate", code: "needs_migration" }, { status: 503 });
    }
    console.error("[irrigation-schedule/overdue]", err);
    return NextResponse.json({ ok: false, error: "Failed to detect overdue schedules." }, { status: 500 });
  }
}
