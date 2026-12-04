export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { execute, query, queryOne } from "@/lib/db";
import { getSessionFarmer } from "@/lib/auth";

type HistoryPayload = {
  id?: number | null;
  farm_record_id?: number;
  last_irrigation_date?: string | null;
  last_irrigation_start_time?: string | null;
  duration_min?: number | null;
  water_volume_mm?: number | null;
  water_quantity_l?: number | null;
  irrigation_method?: string | null;
  irrigation_type?: string | null;
  status?: string | null;
  notes?: string | null;
  not_irrigated_yet?: boolean;
  mode?: "create" | "update";
};

function num(v: unknown): number | null {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function toIsoDate(date: string | null | undefined): string | null {
  if (!date) return null;
  const m = String(date).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

function toStartedAt(date: string | null, time: string | null): Date | null {
  const d = toIsoDate(date);
  if (!d) return null;
  const t = (time || "06:00").match(/^(\d{1,2}):(\d{2})/);
  const hh = t ? String(Math.min(23, Math.max(0, Number(t[1])))).padStart(2, "0") : "06";
  const mm = t ? String(Math.min(59, Math.max(0, Number(t[2])))).padStart(2, "0") : "00";
  const dt = new Date(`${d}T${hh}:${mm}:00`);
  return Number.isFinite(dt.getTime()) ? dt : null;
}

function formatLocalDate(dt: Date | null): string | null {
  if (!dt || !Number.isFinite(dt.getTime())) return null;
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatLocalTime(dt: Date | null): string | null {
  if (!dt || !Number.isFinite(dt.getTime())) return null;
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function areaSqmFromRecord(farmArea: string | null, areaUnit: string | null): number | null {
  const areaNum = farmArea ? parseFloat(farmArea) : NaN;
  if (!Number.isFinite(areaNum) || areaNum <= 0) return null;
  const unit = (areaUnit || "acres").toLowerCase();
  if (unit.includes("cent")) return areaNum * 40.4686;
  if (unit.includes("hect")) return areaNum * 10000;
  if (unit.includes("sqm") || unit.includes("m2")) return areaNum;
  return areaNum * 4046.86;
}

async function getFarmRecord(farmRecordId: number, farmerId: number) {
  return queryOne<{ id: number; farm_id: number; farm_area: string | null; area_unit: string | null }>(
    "SELECT id, farm_id, farm_area, area_unit FROM crop_history WHERE id=$1 AND farm_id=$2",
    [farmRecordId, farmerId]
  );
}

export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const farmRecordId = Number(searchParams.get("farmRecordId"));
    if (!Number.isFinite(farmRecordId) || farmRecordId <= 0) {
      return NextResponse.json({ ok: false, error: "farmRecordId is required" }, { status: 422 });
    }

    const rec = await getFarmRecord(farmRecordId, farmer.farmerId);
    if (!rec) return NextResponse.json({ ok: false, error: "Farm record not found." }, { status: 404 });

    // Fetch strictly scoped events for THIS farm_record_id
    const eventRows = await query<Record<string, unknown>>(
      `SELECT id, farm_record_id, started_at, duration_min, water_volume_mm, water_quantity_litres,
              method, notes, source, irrigation_type, status, not_irrigated_yet, created_at
         FROM irrigation_events
        WHERE farm_id=$1 AND farm_record_id=$2
        ORDER BY started_at DESC NULLS LAST, created_at DESC
        LIMIT 25`,
      [rec.farm_id, rec.id]
    );

    // Fetch system-generated / scheduled sessions for timeline differentiation
    const schedRows = await query<Record<string, unknown>>(
      `SELECT id, farm_record_id, status, scheduled_date, scheduled_time, end_time,
              duration_minutes, irrigation_amount_mm, water_litres, irrigation_method,
              completed_at, missed_reason, reason, notes, created_at
         FROM irrigation_schedules
        WHERE farmer_id=$1 AND farm_record_id=$2
        ORDER BY scheduled_date DESC NULLS LAST, scheduled_time DESC NULLS LAST, created_at DESC
        LIMIT 25`,
      [farmer.farmerId, rec.id]
    ).catch(() => [] as Record<string, unknown>[]);

    const sqm = areaSqmFromRecord(rec.farm_area, rec.area_unit);

    // Build combined, clearly labeled timeline (planned sessions NEVER treated as completed)
    const timeline: Array<Record<string, unknown>> = [];

    for (const ev of eventRows) {
      const startedAt = ev.started_at ? new Date(String(ev.started_at)) : null;
      const status = String(ev.status ?? "completed");
      const source = String(ev.source ?? "system_generated");
      const irrigationType = String(ev.irrigation_type ?? "");
      const isNotIrrigated = Boolean(ev.not_irrigated_yet) || irrigationType === "not_irrigated";
      const mm = num(ev.water_volume_mm);
      const litres = num(ev.water_quantity_litres) ?? (mm != null && sqm != null ? Math.round(mm * sqm) : null);

      let category = "completed_irrigation";
      let categoryLabel = "Completed Irrigation";
      if (irrigationType === "scheduled_completed" || source === "scheduled_completed") {
        category = "completed_schedule";
        categoryLabel = "Completed Scheduled Session";
      } else if (source === "system_generated") {
        category = status === "skipped" ? "skipped_irrigation" : "demo_data";
        categoryLabel = status === "skipped" ? "Skipped Irrigation" : "Demo Data";
      } else if (isNotIrrigated) {
        category = "not_irrigated";
        categoryLabel = "Not Irrigated Yet";
      } else if (status === "skipped") {
        category = "farmer_skipped";
        categoryLabel = "Farmer-Entered (Skipped)";
      } else {
        category = "farmer_actual";
        categoryLabel = "Farmer-Entered Actual";
      }

      timeline.push({
        uid: `ev-${ev.id}`,
        id: num(ev.id),
        origin: "event",
        date: isNotIrrigated ? null : formatLocalDate(startedAt),
        time: isNotIrrigated ? null : formatLocalTime(startedAt),
        duration_min: num(ev.duration_min),
        water_volume_mm: mm,
        water_quantity_litres: litres,
        method: (ev.method as string | null) ?? null,
        irrigation_type: (ev.irrigation_type as string | null) ?? null,
        status,
        source,
        category,
        category_label: categoryLabel,
        notes: (ev.notes as string | null) ?? null,
        not_irrigated_yet: isNotIrrigated,
        created_at: ev.created_at,
      });
    }

    for (const s of schedRows) {
      const st = String(s.status ?? "scheduled");
      const isCompleted = st === "completed" || st === "partially_completed";
      const isSkipped = ["skipped", "cancelled", "not_done", "overdue"].includes(st);
      const category = isCompleted
        ? "completed_schedule"
        : isSkipped
          ? "skipped_schedule"
          : "system_planned";
      const categoryLabel = isCompleted
        ? "Completed Planned Session"
        : isSkipped
          ? `Skipped / ${st.replace("_", " ")}`
          : "System-Generated Planned";

      timeline.push({
        uid: `sch-${s.id}`,
        id: num(s.id),
        origin: "schedule",
        date: s.scheduled_date ? String(s.scheduled_date).slice(0, 10) : null,
        time: s.scheduled_time ? String(s.scheduled_time).slice(0, 5) : null,
        duration_min: num(s.duration_minutes),
        water_volume_mm: num(s.irrigation_amount_mm),
        water_quantity_litres: num(s.water_litres),
        method: (s.irrigation_method as string | null) ?? null,
        irrigation_type: "scheduled_session",
        status: st,
        source: "system_generated",
        category,
        category_label: categoryLabel,
        notes: (s.notes as string | null) ?? (s.reason as string | null) ?? (s.missed_reason as string | null) ?? null,
        not_irrigated_yet: false,
        completed_at: s.completed_at ?? null,
        created_at: s.created_at,
      });
    }

    const actualCompletedEvents = eventRows.filter(
      (ev) => !ev.not_irrigated_yet && ev.irrigation_type !== "not_irrigated" && String(ev.status ?? "completed") === "completed",
    );
    const completedSchedules = schedRows.filter(
      (s) => s.status === "completed" || s.status === "partially_completed",
    );
    const hasCompletedAny = actualCompletedEvents.length > 0 || completedSchedules.length > 0;

    // Never return stale "not_irrigated_yet" rows in timeline or latest history if farm has completed irrigation
    const filteredTimeline = hasCompletedAny
      ? timeline.filter((t) => !t.not_irrigated_yet && t.category !== "not_irrigated")
      : timeline;

    const latestEvent = actualCompletedEvents[0] ?? (hasCompletedAny ? null : (eventRows[0] ?? null));
    if (!latestEvent && completedSchedules.length > 0) {
      const s = completedSchedules[0];
      const completedDt = s.completed_at ? new Date(String(s.completed_at)) : null;
      const dateStr = s.scheduled_date ? String(s.scheduled_date).slice(0, 10) : formatLocalDate(completedDt);
      const timeStr = s.scheduled_time ? String(s.scheduled_time).slice(0, 5) : formatLocalTime(completedDt);
      const refDt = completedDt && Number.isFinite(completedDt.getTime()) ? completedDt : toStartedAt(dateStr, timeStr);
      const elapsedHours = refDt && Number.isFinite(refDt.getTime()) ? Math.max(0, (Date.now() - refDt.getTime()) / 36e5) : null;
      const mm = num(s.irrigation_amount_mm);
      const litres = num(s.water_litres) ?? (mm != null && sqm != null ? Math.round(mm * sqm) : null);
      return NextResponse.json({
        ok: true,
        exists: true,
        history: {
          id: null,
          farm_record_id: rec.id,
          last_irrigation_date: dateStr,
          last_irrigation_time: timeStr,
          started_at: refDt ? refDt.toISOString() : null,
          last_irrigation_quantity_mm: mm,
          last_irrigation_quantity_l: litres,
          last_irrigation_duration_min: num(s.duration_minutes),
          irrigation_method: (s.irrigation_method as string | null) ?? null,
          irrigation_type: "scheduled_completed",
          status: "completed",
          source: "scheduled_completed",
          notes: (s.notes as string | null) ?? null,
          not_irrigated_yet: false,
          elapsed_hours_since_last_irrigation: elapsedHours,
          elapsed_days_since_last_irrigation: elapsedHours != null ? elapsedHours / 24 : null,
        },
        events: filteredTimeline,
      });
    }

    if (!latestEvent) {
      return NextResponse.json({
        ok: true,
        exists: false,
        history: null,
        events: filteredTimeline,
        message: "No last irrigation details saved for this farm.",
      });
    }

    const startedAt = latestEvent.started_at ? new Date(String(latestEvent.started_at)) : null;
    const status = String(latestEvent.status ?? "completed");
    const irrigationType = String(latestEvent.irrigation_type ?? "");
    const notIrrigatedYet =
      Boolean(latestEvent.not_irrigated_yet) ||
      (status === "skipped" && (irrigationType === "not_irrigated" || /not irrigated/i.test(String(latestEvent.notes ?? ""))));
    const elapsedHours =
      !notIrrigatedYet && startedAt && Number.isFinite(startedAt.getTime())
        ? Math.max(0, (Date.now() - startedAt.getTime()) / 36e5)
        : null;
    const elapsedDays = elapsedHours != null ? elapsedHours / 24 : null;
    const latestMm = num(latestEvent.water_volume_mm);
    const latestLitres = num(latestEvent.water_quantity_litres) ?? (latestMm != null && sqm != null ? Math.round(latestMm * sqm) : null);

    return NextResponse.json({
      ok: true,
      exists: true,
      history: {
        id: num(latestEvent.id),
        farm_record_id: rec.id,
        last_irrigation_date: notIrrigatedYet ? null : formatLocalDate(startedAt),
        last_irrigation_time: notIrrigatedYet ? null : formatLocalTime(startedAt),
        started_at: notIrrigatedYet || !startedAt ? null : startedAt.toISOString(),
        last_irrigation_quantity_mm: latestMm,
        last_irrigation_quantity_l: latestLitres,
        last_irrigation_duration_min: num(latestEvent.duration_min),
        irrigation_method: (latestEvent.method as string | null) ?? null,
        irrigation_type: notIrrigatedYet ? null : ((latestEvent.irrigation_type as string | null) ?? null),
        status,
        source: (latestEvent.source as string | null) ?? "system_generated",
        notes: (latestEvent.notes as string | null) ?? null,
        not_irrigated_yet: notIrrigatedYet,
        elapsed_hours_since_last_irrigation: elapsedHours,
        elapsed_days_since_last_irrigation: elapsedDays,
      },
      events: filteredTimeline,
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01" || code === "42703") {
      return NextResponse.json(
        { ok: false, error: "Database needs migrations. Run: npm run migrate", code: "needs_migration" },
        { status: 503 }
      );
    }
    console.error("[irrigation-history GET]", err);
    return NextResponse.json({ ok: false, error: "Failed to load irrigation history." }, { status: 500 });
  }
}

async function saveHistory(req: Request, forceUpdate = false) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const body = (await req.json().catch(() => ({}))) as HistoryPayload;
    const farmRecordId = Number(body.farm_record_id);
    if (!Number.isFinite(farmRecordId) || farmRecordId <= 0) {
      return NextResponse.json({ ok: false, error: "farm_record_id is required" }, { status: 422 });
    }

    const rec = await getFarmRecord(farmRecordId, farmer.farmerId);
    if (!rec) return NextResponse.json({ ok: false, error: "Farm record not found." }, { status: 404 });

    const notIrrigatedYet = body.not_irrigated_yet === true;
    const status = notIrrigatedYet ? "skipped" : (body.status?.trim() || "completed");
    if (!["completed", "skipped"].includes(status)) {
      return NextResponse.json({ ok: false, error: "status must be completed or skipped." }, { status: 422 });
    }

    if (notIrrigatedYet) {
      await execute(
        `DELETE FROM irrigation_events
          WHERE farm_id=$1 AND farm_record_id=$2 AND (not_irrigated_yet=TRUE OR irrigation_type='not_irrigated')`,
        [rec.farm_id, rec.id]
      );
      await execute(
        `INSERT INTO irrigation_events (
           farm_id, farm_record_id, started_at, duration_min, water_volume_mm, water_quantity_litres,
           method, notes, source, irrigation_type, status, not_irrigated_yet, created_at, updated_at
         ) VALUES ($1,$2,NOW(),NULL,NULL,NULL,NULL,$3,'farmer_entered','not_irrigated','skipped',TRUE,NOW(),NOW())`,
        [rec.farm_id, rec.id, body.notes?.trim() || "Farmer indicated this farm has not been irrigated yet."]
      );
      return NextResponse.json({ ok: true, message: "Saved: no previous irrigation assumed for this farm." });
    }

    const startedAt = toStartedAt(body.last_irrigation_date ?? null, body.last_irrigation_start_time ?? null);
    if (!startedAt) {
      return NextResponse.json({ ok: false, error: "A valid last irrigation date is required." }, { status: 422 });
    }

    const durationMin = num(body.duration_min);
    const waterMm = num(body.water_volume_mm);
    const waterL = num(body.water_quantity_l);
    const errors = [
      durationMin != null && (durationMin < 0 || durationMin > 24 * 60) ? "Duration must be between 0 and 1440 minutes." : null,
      waterMm != null && (waterMm < 0 || waterMm > 1000) ? "Water quantity (mm) must be between 0 and 1000." : null,
      waterL != null && (waterL < 0 || waterL > 10_000_000) ? "Water quantity (L) must be between 0 and 10,000,000." : null,
    ].filter((e): e is string => Boolean(e));
    if (errors.length) return NextResponse.json({ ok: false, error: errors.join(" ") }, { status: 422 });

    const sqm = areaSqmFromRecord(rec.farm_area, rec.area_unit);
    let finalMm = waterMm;
    let finalLitres = waterL;
    if (finalMm == null && finalLitres != null && sqm && sqm > 0) {
      finalMm = parseFloat((finalLitres / sqm).toFixed(2));
    }
    if (finalLitres == null && finalMm != null && sqm && sqm > 0) {
      finalLitres = Math.round(finalMm * sqm);
    }

    const method = body.irrigation_method?.trim() || null;
    const irrigationType = body.irrigation_type?.trim() || null;
    const notes = body.notes?.trim() || null;

    // Remove stale "not irrigated yet" marker for this farm_record_id once actual irrigation is entered.
    await execute(
      `DELETE FROM irrigation_events
        WHERE farm_id=$1 AND farm_record_id=$2 AND (not_irrigated_yet=TRUE OR irrigation_type='not_irrigated')`,
      [rec.farm_id, rec.id]
    );

    const targetEventId = num(body.id);
    const isUpdate = forceUpdate || body.mode === "update";

    if (isUpdate && targetEventId) {
      const updated = await queryOne<{ id: number }>(
        `UPDATE irrigation_events SET
           started_at=$1, duration_min=$2, water_volume_mm=$3, water_quantity_litres=$4,
           method=$5, notes=$6, source='farmer_entered', irrigation_type=$7, status=$8,
           not_irrigated_yet=FALSE, updated_at=NOW()
          WHERE id=$9 AND farm_id=$10 AND farm_record_id=$11
          RETURNING id`,
        [startedAt.toISOString(), durationMin, finalMm, finalLitres, method, notes, irrigationType, status, targetEventId, rec.farm_id, rec.id]
      );
      if (updated) {
        return NextResponse.json({ ok: true, id: updated.id, updated: true, message: "Last irrigation details updated." });
      }
    }

    // Also prevent duplicate exact-timestamp farmer entries if user clicks Save repeatedly on the same event.
    const sameTs = await queryOne<{ id: number }>(
      `SELECT id FROM irrigation_events
        WHERE farm_id=$1 AND farm_record_id=$2 AND source='farmer_entered' AND started_at=$3
        LIMIT 1`,
      [rec.farm_id, rec.id, startedAt.toISOString()]
    );

    if (sameTs) {
      await execute(
        `UPDATE irrigation_events SET
           duration_min=$1, water_volume_mm=$2, water_quantity_litres=$3,
           method=$4, notes=$5, irrigation_type=$6, status=$7, not_irrigated_yet=FALSE, updated_at=NOW()
          WHERE id=$8`,
        [durationMin, finalMm, finalLitres, method, notes, irrigationType, status, sameTs.id]
      );
      return NextResponse.json({ ok: true, id: sameTs.id, updated: true, message: "Last irrigation details updated." });
    }

    const inserted = await queryOne<{ id: number }>(
      `INSERT INTO irrigation_events (
         farm_id, farm_record_id, started_at, duration_min, water_volume_mm, water_quantity_litres,
         method, notes, source, irrigation_type, status, not_irrigated_yet, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'farmer_entered',$9,$10,FALSE,NOW(),NOW())
       RETURNING id`,
      [rec.farm_id, rec.id, startedAt.toISOString(), durationMin, finalMm, finalLitres, method, notes, irrigationType, status]
    );

    return NextResponse.json({ ok: true, id: inserted?.id ?? null, updated: false, message: "Last irrigation details saved." });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01" || code === "42703") {
      return NextResponse.json(
        { ok: false, error: "Database needs migrations. Run: npm run migrate", code: "needs_migration" },
        { status: 503 }
      );
    }
    console.error("[irrigation-history SAVE]", err);
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: `Failed to save irrigation history: ${msg}` }, { status: 500 });
  }
}

export async function POST(req: Request) {
  return saveHistory(req, false);
}

export async function PUT(req: Request) {
  return saveHistory(req, true);
}
