/**
 * /api/irrigation-schedule/[id]/reschedule
 *
 * Reschedule a missed / overdue irrigation session to a new date & time.
 * Creates a NEW irrigation_schedules row that links back to the original
 * via rescheduled_from_id, marks the original as 'rescheduled', and copies
 * the planned water requirement so the new session keeps the same target.
 *
 * Ownership is enforced via the authenticated farmer's id.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { getWeatherForecast, geocodeLocation, isWeatherConfigured } from "@/lib/weather";
import { localDateYmd } from "@/lib/irrigationWaterSync";

type SourceRow = {
  id: number;
  farmer_id: number;
  farm_id: number | null;
  farm_record_id: number | null;
  crop_name: string | null;
  growth_stage: string | null;
  water_litres: number | null;
  irrigation_amount_mm: number | null;
  end_time: string | null;
  duration_minutes: number | null;
  flow_rate_lpm: number | null;
  irrigation_method: string | null;
  priority: string | null;
  reason: string | null;
  weather_consideration: string | null;
  status: string;
};

function computeEndTime(startTime: string, durationMin: number | null): string {
  const m = startTime.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return startTime;
  const startTotal = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  const dur = durationMin != null && durationMin > 0 ? durationMin : 30;
  const endTotal = Math.min(1440, startTotal + dur);
  if (endTotal >= 1440) return "24:00";
  return `${String(Math.floor(endTotal / 60)).padStart(2, "0")}:${String(endTotal % 60).padStart(2, "0")}`;
}

function isDateString(v: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(v);
}
function isTimeString(v: string): boolean {
  return /^\d{2}:\d{2}(:\d{2})?$/.test(v);
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const sourceId = Number((await params).id);
    if (!Number.isFinite(sourceId) || sourceId <= 0) {
      return NextResponse.json({ ok: false, error: "Invalid schedule id." }, { status: 400 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const scheduledDate = typeof body.scheduled_date === "string" ? body.scheduled_date.trim() : "";
    const scheduledTime = typeof body.scheduled_time === "string" ? body.scheduled_time.trim() : "";
    if (!scheduledDate || !isDateString(scheduledDate)) {
      return NextResponse.json({ ok: false, error: "A valid scheduled_date (YYYY-MM-DD) is required." }, { status: 422 });
    }
    if (!scheduledTime || !isTimeString(scheduledTime)) {
      return NextResponse.json({ ok: false, error: "A valid scheduled_time (HH:MM) is required." }, { status: 422 });
    }

    const source = await queryOne<SourceRow>(
      `SELECT id, farmer_id, farm_id, farm_record_id, crop_name, growth_stage,
              water_litres, irrigation_amount_mm, end_time::text AS end_time,
              duration_minutes, flow_rate_lpm, irrigation_method, priority,
              reason, weather_consideration, status
         FROM irrigation_schedules
        WHERE id=$1 AND farmer_id=$2`,
      [sourceId, farmer.farmerId],
    );

    if (!source) {
      return NextResponse.json({ ok: false, error: "Schedule not found." }, { status: 404 });
    }
    if (source.status === "completed") {
      return NextResponse.json({ ok: false, error: "A completed session cannot be rescheduled." }, { status: 400 });
    }
    if (source.status === "rescheduled") {
      return NextResponse.json({ ok: false, error: "This session has already been rescheduled." }, { status: 400 });
    }

    // Reject scheduling in the past relative to today (local YYYY-MM-DD).
    const today = localDateYmd(new Date());
    if (scheduledDate < today) {
      return NextResponse.json({ ok: false, error: "New scheduled date cannot be in the past." }, { status: 422 });
    }

    const now = new Date().toISOString();

    // Mark the original as rescheduled (record the reschedule time).
    await query(
      `UPDATE irrigation_schedules
          SET status='rescheduled', missed_at = COALESCE(missed_at, $2), updated_at=$2
        WHERE id=$1 AND farmer_id=$3`,
      [sourceId, now, farmer.farmerId],
    );

    const targetEndTime = computeEndTime(scheduledTime, source.duration_minutes);
    let weatherNote: string | null = source.weather_consideration ?? null;
    if (isWeatherConfigured() && source.farm_record_id) {
      try {
        const locRow = await queryOne<{ location: string | null }>(
          `SELECT location FROM crop_history WHERE id=$1 AND farm_id=$2`,
          [source.farm_record_id, farmer.farmerId],
        );
        if (locRow?.location) {
          const g = await geocodeLocation(locRow.location);
          if (g) {
            const fc = await getWeatherForecast(g.lat, g.lon);
            let dateRain = 0;
            for (const item of fc.list ?? []) {
              if (localDateYmd(new Date(item.dtTxt)) === scheduledDate) {
                dateRain += item.rainMm ?? 0;
              }
            }
            if (dateRain >= 10) {
              weatherNote = `Forecast rain ${dateRain.toFixed(1)} mm on ${scheduledDate} — verify actual rain before irrigating.`;
            } else if (dateRain >= 3) {
              weatherNote = `Light rain (${dateRain.toFixed(1)} mm) forecast on ${scheduledDate} — monitor soil moisture.`;
            }
          }
        }
      } catch {
        /* ignore weather check error */
      }
    }

    // Create the new linked session, preserving duration, flow rate, method, and water target.
    const newRow = await queryOne(
      `INSERT INTO irrigation_schedules
         (farmer_id, farm_id, farm_record_id, crop_name, growth_stage,
          status, scheduled_date, scheduled_time, end_time, duration_minutes,
          flow_rate_lpm, irrigation_method, priority, reason, weather_consideration,
          suggested_at, water_litres, irrigation_amount_mm, rescheduled_from_id, notes, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,'scheduled',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$15,$15)
       RETURNING id, status, TO_CHAR(scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
                 scheduled_time::text AS scheduled_time, end_time::text AS end_time,
                 duration_minutes, flow_rate_lpm, irrigation_method, priority,
                 reason, weather_consideration, water_litres,
                 irrigation_amount_mm, rescheduled_from_id, suggested_at`,
      [
        source.farmer_id,
        source.farm_id,
        source.farm_record_id,
        source.crop_name,
        source.growth_stage,
        scheduledDate,
        scheduledTime,
        targetEndTime,
        source.duration_minutes,
        source.flow_rate_lpm,
        source.irrigation_method,
        source.priority,
        source.reason || `Rescheduled from session #${source.id}`,
        weatherNote,
        now,
        source.water_litres,
        source.irrigation_amount_mm,
        source.id,
        typeof body.notes === "string"
          ? body.notes.slice(0, 500)
          : `end_time=${targetEndTime};duration_min=${source.duration_minutes ?? ""};method=${source.irrigation_method ?? ""}`,
      ],
    );

    return NextResponse.json({
      ok: true,
      message: weatherNote ? `Irrigation session rescheduled. Note: ${weatherNote}` : "Irrigation session rescheduled.",
      weather_note: weatherNote,
      rescheduled_from: source.id,
      schedule: newRow,
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01") {
      return NextResponse.json({ ok: false, error: "Database needs migrations. Run: npm run migrate", code: "needs_migration" }, { status: 503 });
    }
    console.error("[irrigation-schedule/reschedule]", err);
    return NextResponse.json({ ok: false, error: "Failed to reschedule irrigation session." }, { status: 500 });
  }
}