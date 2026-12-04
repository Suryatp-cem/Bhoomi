export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

function parseMeta(notes: string | null) {
  const meta: Record<string, string> = {};
  for (const part of (notes ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) meta[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return meta;
}

export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const url = new URL(req.url);
    const statusFilter = url.searchParams.get("status");
    const farmRecordId = url.searchParams.get("farmRecordId");
    const fromDate = url.searchParams.get("from_date");
    const toDate = url.searchParams.get("to_date");
    const limit = Math.min(parseInt(url.searchParams.get("limit") || "50", 10), 200);

    let sql = `SELECT *, TO_CHAR(scheduled_date, 'YYYY-MM-DD') AS scheduled_date_str, scheduled_time::text AS scheduled_time_str, end_time::text AS end_time_str FROM irrigation_schedules WHERE farmer_id=$1`;
    const params: (string | number)[] = [farmer.farmerId];
    if (statusFilter) { params.push(statusFilter); sql += ` AND status=$${params.length}`; }
    if (farmRecordId) { params.push(Number(farmRecordId)); sql += ` AND farm_record_id=$${params.length}`; }
    if (fromDate) { params.push(fromDate); sql += ` AND scheduled_date >= $${params.length}::date`; }
    if (toDate) { params.push(toDate); sql += ` AND scheduled_date <= $${params.length}::date`; }
    params.push(limit);
    sql += ` ORDER BY scheduled_date ASC NULLS LAST, scheduled_time ASC NULLS LAST, id ASC LIMIT $${params.length}`;

    const rows = await query<Record<string, unknown>>(sql, params);
    const schedules = rows.map((r) => {
      const meta = parseMeta((r.notes as string | null) ?? null);
      const durationMin = r.duration_minutes != null ? Number(r.duration_minutes) : (meta.duration_min ? Number(meta.duration_min) : null);
      const endTime = (r.end_time_str as string | null) ?? (r.end_time as string | null) ?? meta.end_time ?? null;
      const flowRate = r.flow_rate_lpm != null ? Number(r.flow_rate_lpm) : (meta.flow_rate_lpm ? Number(meta.flow_rate_lpm) : null);
      const method = (r.irrigation_method as string | null) ?? meta.method ?? null;
      return {
        ...r,
        scheduled_date: (r.scheduled_date_str as string | null) ?? r.scheduled_date,
        scheduled_time: (r.scheduled_time_str as string | null) ?? r.scheduled_time,
        end_time: endTime,
        duration_minutes: durationMin != null && Number.isFinite(durationMin) ? durationMin : null,
        flow_rate_lpm: flowRate != null && Number.isFinite(flowRate) ? flowRate : null,
        irrigation_method: method,
      };
    });

    let latestRun: Record<string, unknown> | null = null;
    if (farmRecordId && Number.isFinite(Number(farmRecordId))) {
      latestRun = await queryOne<Record<string, unknown>>(
        `SELECT *, TO_CHAR(optimize_date, 'YYYY-MM-DD') AS optimize_date_str
           FROM irrigation_schedule_runs
          WHERE farmer_id=$1 AND farm_record_id=$2
          ORDER BY optimize_date DESC, updated_at DESC
          LIMIT 1`,
        [farmer.farmerId, Number(farmRecordId)],
      ).catch(() => null);
    }

    return NextResponse.json({ ok: true, schedules, latest_run: latestRun });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01") {
      return NextResponse.json({ ok: false, error: "Run: npm run migrate", code: "needs_migration", schedules: [] }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "Failed to load schedules.", schedules: [] }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const rid = Number(body.farm_record_id);
    if (!Number.isFinite(rid) || rid <= 0) return NextResponse.json({ ok: false, error: "farm_record_id is required." }, { status: 422 });
    const rec = await queryOne<{ id: number; farm_id: number }>(
      "SELECT id, farm_id FROM crop_history WHERE id=$1 AND farm_id=$2",
      [rid, farmer.farmerId]
    );
    if (!rec) return NextResponse.json({ ok: false, error: "Farm record not found." }, { status: 404 });
    const row = await queryOne<{ id: number }>(
      `INSERT INTO irrigation_schedules
         (farmer_id, farm_id, farm_record_id, crop_name, growth_stage, status, scheduled_date, scheduled_time,
          irrigation_amount_mm, water_litres, notes, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NOW(),NOW()) RETURNING id`,
      [
        farmer.farmerId, rec.farm_id, rec.id,
        typeof body.crop_name === "string" ? body.crop_name : null,
        typeof body.growth_stage === "string" ? body.growth_stage : null,
        typeof body.status === "string" ? body.status : "scheduled",
        typeof body.scheduled_date === "string" ? body.scheduled_date : null,
        typeof body.scheduled_time === "string" ? body.scheduled_time : null,
        typeof body.irrigation_amount_mm === "number" ? body.irrigation_amount_mm : null,
        typeof body.water_litres === "number" ? body.water_litres : null,
        typeof body.notes === "string" ? body.notes.slice(0, 500) : null,
      ]
    );
    return NextResponse.json({ ok: true, id: row?.id });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01") return NextResponse.json({ ok: false, error: "Run: npm run migrate", code: "needs_migration" }, { status: 503 });
    return NextResponse.json({ ok: false, error: "Failed to save schedule." }, { status: 500 });
  }
}
