/**
 * /api/irrigation-schedule/[id]
 *
 * Patch an irrigation schedule (status / date / time / notes) and record
 * completion responses:
 *   POST .../complete/[id]  body: { action: "completed"|"not_yet"|"cannot",
 *                                cannot_reason?: string,
 *                                rescheduled_date?: string,
 *                                rescheduled_time?: string }
 *
 * Ownership is enforced via the authenticated farmer's id.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { syncCompletedIrrigationWater } from "@/lib/irrigationWaterSync";

type ScheduleRow = {
  id: number;
  farmer_id: number;
  farm_id: number | null;
  farm_record_id: number | null;
  crop_name: string | null;
  growth_stage: string | null;
  status: string;
  suggested_at: string;
  scheduled_date: string | null;
  scheduled_time: string | null;
  completed_at: string | null;
  notes: string | null;
};

const VALID_STATUSES = ["pending", "suggested", "scheduled", "confirmed", "completed", "cancelled", "skipped", "missed", "not_done", "overdue", "partially_completed", "rescheduled"];

async function resolveSchedule(scheduleId: number, farmerId: number) {
    return queryOne<ScheduleRow & {
      completed_at: string | null;
      missed_reason: string | null;
      missed_at: string | null;
      water_litres: number | null;
      actual_water_litres: number | null;
      irrigation_amount_mm: number | null;
      duration_minutes: number | null;
      irrigation_method_used: string | null;
      irrigation_method: string | null;
    }>(
      `SELECT id, farmer_id, farm_id, farm_record_id, crop_name, growth_stage, status,
              TO_CHAR(scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
              scheduled_time::text AS scheduled_time, completed_at, notes,
              missed_reason, missed_at, rescheduled_from_id, actual_water_litres,
              water_litres, irrigation_amount_mm, duration_minutes,
              actual_start_time, actual_end_time, irrigation_method_used, irrigation_method, farmer_remarks
         FROM irrigation_schedules
       WHERE id=$1 AND farmer_id=$2`,
      [scheduleId, farmerId],
    );
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const scheduleId = Number((await params).id);
    if (!Number.isFinite(scheduleId) || scheduleId <= 0) {
      return NextResponse.json({ ok: false, error: "Invalid schedule id." }, { status: 400 });
    }

    const existing = await resolveSchedule(scheduleId, farmer.farmerId);
    if (!existing) {
      return NextResponse.json({ ok: false, error: "Schedule not found." }, { status: 404 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const updates: string[] = [];
    const bindParams: (string | number)[] = [];
    let idx = 1;

    const status = typeof body.status === "string" ? body.status : null;
    if (status && VALID_STATUSES.includes(status)) {
      bindParams.push(status);
      updates.push(`status=$${idx++}`);
      if (status === "completed" && !existing.completed_at) {
        bindParams.push(new Date().toISOString());
        updates.push(`completed_at=$${idx++}`);
      }
      if (status === "not_done" || status === "missed") {
        bindParams.push(new Date().toISOString());
        updates.push(`missed_at=$${idx++}`);
        const reason = typeof body.missed_reason === "string" ? body.missed_reason : "other";
        bindParams.push(reason);
        updates.push(`missed_reason=$${idx++}`);
      }
      if (status === "overdue") {
        bindParams.push(new Date().toISOString());
        updates.push(`missed_at=$${idx++}`);
      }
      if (status === "rescheduled") {
        const refId = typeof body.rescheduled_from_id === "number" ? body.rescheduled_from_id : null;
        if (refId) {
          bindParams.push(refId);
          updates.push(`rescheduled_from_id=$${idx++}`);
        }
      }
    }

    if (typeof body.scheduled_date === "string" && body.scheduled_date !== "") {
      bindParams.push(body.scheduled_date);
      updates.push(`scheduled_date=$${idx++}`);
    }
    if (typeof body.scheduled_time === "string" && body.scheduled_time !== "") {
      bindParams.push(body.scheduled_time);
      updates.push(`scheduled_time=$${idx++}`);
    }
    if (typeof body.notes === "string") {
      bindParams.push(body.notes.slice(0, 500));
      updates.push(`notes=$${idx++}`);
    }
    if (typeof body.actual_water_litres === "number") {
      bindParams.push(body.actual_water_litres);
      updates.push(`actual_water_litres=$${idx++}`);
    }
    if (typeof body.irrigation_method_used === "string") {
      bindParams.push(body.irrigation_method_used.slice(0, 100));
      updates.push(`irrigation_method_used=$${idx++}`);
    }
    if (typeof body.farmer_remarks === "string") {
      bindParams.push(body.farmer_remarks.slice(0, 500));
      updates.push(`farmer_remarks=$${idx++}`);
    }
    if (typeof body.next_soil_check_date === "string" && body.next_soil_check_date !== "") {
      bindParams.push(body.next_soil_check_date);
      updates.push(`next_soil_check_date=$${idx++}`);
    }

    if (updates.length === 0) {
      return NextResponse.json({ ok: false, error: "No updatable fields provided." }, { status: 400 });
    }

    bindParams.push(new Date().toISOString());
    updates.push(`updated_at=$${idx++}`);
    bindParams.push(scheduleId);
    const sql = `UPDATE irrigation_schedules SET ${updates.join(", ")} WHERE id=$${idx} RETURNING id, farmer_id, farm_id, farm_record_id, status, TO_CHAR(scheduled_date, 'YYYY-MM-DD') AS scheduled_date, scheduled_time::text AS scheduled_time, completed_at, missed_reason, missed_at, actual_water_litres, water_litres, irrigation_amount_mm, duration_minutes, irrigation_method_used, irrigation_method, farmer_remarks, notes`;
    const row = await queryOne<Record<string, unknown>>(sql, bindParams);

    let waterUpdated = false;
    // Update water availability & sync irrigation_events ONLY when transitioning to completed
    if (status === "completed" && existing.status !== "completed" && row) {
      const farmId = Number(row.farm_id ?? farmer.farmerId);
      const farmRecordId = row.farm_record_id != null ? Number(row.farm_record_id) : null;
      const usedLitres =
        row.actual_water_litres != null
          ? Number(row.actual_water_litres)
          : row.water_litres != null
            ? Number(row.water_litres)
            : null;
      if (row.actual_water_litres == null && usedLitres != null) {
        await queryOne(
          `UPDATE irrigation_schedules SET actual_water_litres=$1 WHERE id=$2 RETURNING id`,
          [usedLitres, scheduleId],
        ).catch(() => null);
        row.actual_water_litres = usedLitres;
      }
      waterUpdated = await syncCompletedIrrigationWater({
        scheduleId,
        farmId,
        farmRecordId,
        usedLitres,
        amountMm: row.irrigation_amount_mm != null ? Number(row.irrigation_amount_mm) : null,
        durationMinutes: row.duration_minutes != null ? Number(row.duration_minutes) : null,
        method: (row.irrigation_method_used as string | null) ?? (row.irrigation_method as string | null) ?? null,
        completedAtIso: (row.completed_at as string) || new Date().toISOString(),
      });
    }

    return NextResponse.json({ ok: true, schedule: row, water_updated: waterUpdated });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01") {
      return NextResponse.json({ ok: false, error: "Database needs migrations. Run: npm run migrate", code: "needs_migration" }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "Failed to update schedule." }, { status: 500 });
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const scheduleId = Number((await params).id);
    if (!Number.isFinite(scheduleId) || scheduleId <= 0) {
      return NextResponse.json({ ok: false, error: "Invalid schedule id." }, { status: 400 });
    }

    const existing = await resolveSchedule(scheduleId, farmer.farmerId);
    if (!existing) {
      return NextResponse.json({ ok: false, error: "Schedule not found." }, { status: 404 });
    }
    if (existing.status === "completed") {
      return NextResponse.json({ ok: false, error: "Schedule already marked completed." }, { status: 400 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = body.action === "completed" || body.action === "not_yet" || body.action === "cannot" ? body.action : null;
    if (!action) {
      return NextResponse.json({ ok: false, error: "action must be 'completed', 'not_yet' or 'cannot'." }, { status: 400 });
    }

    const updates: string[] = [];
    const bindParams: (string | number)[] = [];
    let idx = 1;
    let message = "";
    let guidance: { title: string; steps: string[] } | null = null;

    if (action === "completed") {
      bindParams.push("completed");
      updates.push(`status=$${idx++}`);
      bindParams.push(new Date().toISOString());
      updates.push(`completed_at=$${idx++}`);
      bindParams.push(new Date().toISOString());
      updates.push(`updated_at=$${idx++}`);
      message = "Irrigation marked as completed.";
      guidance = {
        title: "Next steps after irrigation",
        steps: [
          "Wait 24–48 hours, then check soil moisture again to confirm the field responded.",
          "If moisture is still low, the field may need more water or better infiltration.",
          "Record the actual amount of water used if you track it.",
        ],
      };
    } else if (action === "not_yet") {
      const rescheduledDate = typeof body.rescheduled_date === "string" && body.rescheduled_date ? body.rescheduled_date : null;
      const rescheduledTime = typeof body.rescheduled_time === "string" && body.rescheduled_time ? body.rescheduled_time : null;
      if (rescheduledDate) {
        bindParams.push(rescheduledDate);
        updates.push(`scheduled_date=$${idx++}`);
      }
      if (rescheduledTime) {
        bindParams.push(rescheduledTime);
        updates.push(`scheduled_time=$${idx++}`);
      }
      bindParams.push(new Date().toISOString());
      updates.push(`updated_at=$${idx++}`);
      message = "Schedule kept pending. Reassess field conditions before the new date.";
      guidance = {
        title: "If irrigation is delayed",
        steps: [
          "Recheck soil moisture before the new scheduled date.",
          "If it has rained, moisture may be adequate — skip irrigation.",
          "If soil is still dry, proceed with irrigation and mark it complete.",
        ],
      };
    } else if (action === "cannot") {
      const cannotReason = typeof body.cannot_reason === "string" ? body.cannot_reason.trim() : "";
      if (!cannotReason) {
        return NextResponse.json({ ok: false, error: "Please provide a reason you could not irrigate." }, { status: 400 });
      }
      bindParams.push("skipped");
      updates.push(`status=$${idx++}`);
      bindParams.push(`Could not irrigate: ${cannotReason}`);
      updates.push(`notes=$${idx++}`);
      bindParams.push(new Date().toISOString());
      updates.push(`updated_at=$${idx++}`);
      message = "Recorded why irrigation could not be done.";
      const baseSteps = ["Reassess field conditions before rescheduling.", "Note the reason so you can plan better next season."];
      const specificSteps: Record<string, string[]> = {
        water_unavailable: ["Check available water sources (well, tank, canal).", "Contact a local agricultural extension officer for water-supply options."],
        equipment_problem: ["Inspect the pump and irrigation equipment.", "Arrange repair or service before the next scheduled date."],
        weather: ["Wait for weather to improve.", "Check actual field moisture after rainfall before rescheduling."],
        no_time: ["Choose a shorter irrigation window or split watering over two sessions.", "Prioritize the driest part of the field."],
        other: baseSteps,
      };
      guidance = {
        title: "Practical next steps",
        steps: specificSteps[cannotReason] ?? baseSteps,
      };
    }

    bindParams.push(scheduleId);
    const sql = `UPDATE irrigation_schedules SET ${updates.join(", ")} WHERE id=$${idx} RETURNING id, farm_id, farm_record_id, status, TO_CHAR(scheduled_date, 'YYYY-MM-DD') AS scheduled_date, scheduled_time::text AS scheduled_time, completed_at, actual_water_litres, water_litres, irrigation_amount_mm, duration_minutes, irrigation_method_used, irrigation_method, notes`;
    const row = await queryOne<Record<string, unknown>>(sql, bindParams);

    let waterUpdated = false;
    if (action === "completed" && row) {
      const usedLitres =
        row.actual_water_litres != null
          ? Number(row.actual_water_litres)
          : row.water_litres != null
            ? Number(row.water_litres)
            : null;
      if (row.actual_water_litres == null && usedLitres != null) {
        await queryOne(
          `UPDATE irrigation_schedules SET actual_water_litres=$1 WHERE id=$2 RETURNING id`,
          [usedLitres, scheduleId],
        ).catch(() => null);
      }
      waterUpdated = await syncCompletedIrrigationWater({
        scheduleId,
        farmId: Number(row.farm_id ?? farmer.farmerId),
        farmRecordId: row.farm_record_id != null ? Number(row.farm_record_id) : null,
        usedLitres,
        amountMm: row.irrigation_amount_mm != null ? Number(row.irrigation_amount_mm) : null,
        durationMinutes: row.duration_minutes != null ? Number(row.duration_minutes) : null,
        method: (row.irrigation_method_used as string | null) ?? (row.irrigation_method as string | null) ?? null,
        completedAtIso: (row.completed_at as string) || new Date().toISOString(),
      });
    }

    return NextResponse.json({ ok: true, message, schedule: row, guidance, water_updated: waterUpdated });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01") {
      return NextResponse.json({ ok: false, error: "Database needs migrations. Run: npm run migrate", code: "needs_migration" }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "Failed to record completion response." }, { status: 500 });
  }
}