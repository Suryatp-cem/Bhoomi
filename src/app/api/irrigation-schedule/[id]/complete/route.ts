export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { syncCompletedIrrigationWater } from "@/lib/irrigationWaterSync";

type Params = { params: Promise<{ id: string }> };

const CANNOT_IRRIGATE_REASONS = ["water_unavailable", "equipment_problem", "weather", "no_time", "other"] as const;

export async function POST(req: Request, { params }: Params) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const { id: idStr } = await params;
    const id = parseInt(idStr, 10);
    if (!Number.isFinite(id) || id <= 0) return NextResponse.json({ ok: false, error: "Invalid id." }, { status: 422 });

    const existing = await queryOne<{
      id: number;
      status: string;
      farm_id: number | null;
      farm_record_id: number | null;
      water_litres: number | null;
      actual_water_litres: number | null;
      irrigation_amount_mm: number | null;
      duration_minutes: number | null;
      irrigation_method_used: string | null;
      irrigation_method: string | null;
    }>(
      `SELECT id, status, farm_id, farm_record_id, water_litres, actual_water_litres,
              irrigation_amount_mm, duration_minutes, irrigation_method_used, irrigation_method
         FROM irrigation_schedules WHERE id=$1 AND farmer_id=$2`,
      [id, farmer.farmerId],
    );
    if (!existing) return NextResponse.json({ ok: false, error: "Schedule not found." }, { status: 404 });

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : null; // "completed" | "not_yet" | "cannot"
    const cannotReason = typeof body.cannot_reason === "string" ? body.cannot_reason : null;
    const rescheduledDate = typeof body.rescheduled_date === "string" && body.rescheduled_date ? body.rescheduled_date : null;
    const rescheduledTime = typeof body.rescheduled_time === "string" && body.rescheduled_time ? body.rescheduled_time : null;
    const notes = typeof body.notes === "string" ? body.notes.slice(0, 500) : null;
    const completedAt = typeof body.completed_at === "string" && body.completed_at ? body.completed_at : new Date().toISOString();

    if (action === "completed") {
      const actualLitres =
        typeof body.actual_water_litres === "number" && Number.isFinite(body.actual_water_litres)
          ? body.actual_water_litres
          : existing.actual_water_litres ?? existing.water_litres ?? null;

      await queryOne(
        `UPDATE irrigation_schedules
            SET status='completed',
                completed_at=$2,
                actual_water_litres=COALESCE($4, actual_water_litres, water_litres),
                notes=COALESCE($3, notes),
                updated_at=NOW()
          WHERE id=$1`,
        [id, completedAt, notes, actualLitres],
      );

      let waterUpdated = false;
      if (existing.status !== "completed") {
        waterUpdated = await syncCompletedIrrigationWater({
          scheduleId: id,
          farmId: Number(existing.farm_id ?? farmer.farmerId),
          farmRecordId: existing.farm_record_id != null ? Number(existing.farm_record_id) : null,
          usedLitres: actualLitres,
          amountMm: existing.irrigation_amount_mm != null ? Number(existing.irrigation_amount_mm) : null,
          durationMinutes: existing.duration_minutes != null ? Number(existing.duration_minutes) : null,
          method: existing.irrigation_method_used ?? existing.irrigation_method ?? null,
          completedAtIso: completedAt,
        });
      }

      return NextResponse.json({
        ok: true,
        status: "completed",
        water_updated: waterUpdated,
        message: "Irrigation marked as completed. Well done!",
      });
    }

    if (action === "not_yet") {
      const setDate = rescheduledDate ? `, scheduled_date=$3, scheduled_time=$4` : "";
      const vals: (string | number | null)[] = [id, notes];
      if (rescheduledDate) { vals.push(rescheduledDate); vals.push(rescheduledTime ?? "06:00"); }
      await queryOne(
        `UPDATE irrigation_schedules
            SET status='scheduled', notes=COALESCE($2, notes)${setDate}, updated_at=NOW()
          WHERE id=$1`,
        vals,
      );
      return NextResponse.json({ ok: true, status: "scheduled", message: rescheduledDate ? `Irrigation rescheduled to ${rescheduledDate}.` : "Irrigation kept as pending. Please complete it when possible." });
    }

    if (action === "cannot") {
      const reason = cannotReason && CANNOT_IRRIGATE_REASONS.includes(cannotReason as (typeof CANNOT_IRRIGATE_REASONS)[number]) ? cannotReason : "other";
      const guidance = cannotIrrigateGuidance(reason);
      await queryOne(
        `UPDATE irrigation_schedules
            SET status='skipped', notes=COALESCE($2, notes), updated_at=NOW()
          WHERE id=$1`,
        [id, [notes, `Cannot irrigate: ${reason}`].filter(Boolean).join(" | ")],
      );
      return NextResponse.json({ ok: true, status: "skipped", cannot_reason: reason, guidance, message: "Recorded that irrigation could not be completed." });
    }

    return NextResponse.json({ ok: false, error: "action must be one of: completed, not_yet, cannot" }, { status: 422 });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01") return NextResponse.json({ ok: false, error: "Run: npm run migrate", code: "needs_migration" }, { status: 503 });
    return NextResponse.json({ ok: false, error: "Failed to update schedule." }, { status: 500 });
  }
}

function cannotIrrigateGuidance(reason: string): { title: string; steps: string[] } {
  switch (reason) {
    case "water_unavailable":
      return { title: "Water Is Unavailable", steps: ["Check if the water source (well, bore, canal) has water.", "Contact your local irrigation department or agricultural extension officer.", "Check whether neighbouring farms have water access.", "If rain is expected soon, wait and recheck moisture after rainfall."] };
    case "equipment_problem":
      return { title: "Equipment Issue", steps: ["Inspect the pump, pipe and drip/sprinkler connections for blockages or leaks.", "If the pump will not start, check the power connection and fuse.", "Contact an equipment repair service if needed.", "In the meantime, consider alternative manual watering for critical areas."] };
    case "weather":
      return { title: "Unfavourable Weather", steps: ["Check the weather forecast before rescheduling.", "If rain is expected, wait for rainfall and recheck moisture after.", "If flooding or waterlogging is a risk, improve drainage first."] };
    case "no_time":
      return { title: "Not Enough Time", steps: ["Reschedule for the next available time, preferably early morning.", "Prioritise the most critical sections of the field.", "Consider whether a neighbour or family member can help."] };
    default:
      return { title: "What to Do Next", steps: ["Reassess the field conditions before rescheduling.", "Check soil moisture after any rainfall.", "Contact your local agricultural extension officer for advice specific to your crop and location."] };
  }
}
