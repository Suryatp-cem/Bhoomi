/**
 * /api/irrigation-schedule/stats
 *
 * Returns irrigation performance statistics for the authenticated farmer.
 * Data comes from actual saved schedule records in PostgreSQL.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const farmRecordId = searchParams.get("farmRecordId");
    const period = searchParams.get("period") || "all"; // all, 7d, 30d, 90d

    let whereClause = "WHERE farmer_id=$1";
    const params: (string | number)[] = [farmer.farmerId];
    let idx = 1;

    if (farmRecordId) {
      const parsedFarmRecordId = Number(farmRecordId);
      if (!Number.isInteger(parsedFarmRecordId) || parsedFarmRecordId <= 0) {
        return NextResponse.json({ ok: false, error: "Invalid farmRecordId" }, { status: 400 });
      }
      idx++;
      params.push(parsedFarmRecordId);
      whereClause += ` AND farm_record_id=$${idx}`;
    }

    if (period !== "all") {
      const days = period === "7d" ? 7 : period === "30d" ? 30 : 90;
      idx++;
      params.push(days);
      whereClause += ` AND created_at >= (CURRENT_DATE - make_interval(days => $${idx}::int))`;
    }

    // Overall stats
    const stats = await queryOne<{
      total_scheduled: number;
      completed: number;
      not_done: number;
      overdue: number;
      rescheduled: number;
      partially_completed: number;
      pending: number;
      planned_water_litres: number;
      actual_water_used_litres: number;
      completion_rate: number;
    }>(
      `SELECT
         COUNT(*)::int AS total_scheduled,
         COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
         COUNT(*) FILTER (WHERE status IN ('not_done', 'missed', 'overdue', 'skipped'))::int AS not_done,
         COUNT(*) FILTER (WHERE status = 'overdue')::int AS overdue,
         COUNT(*) FILTER (WHERE status = 'rescheduled')::int AS rescheduled,
         COUNT(*) FILTER (WHERE status = 'partially_completed')::int AS partially_completed,
         COUNT(*) FILTER (WHERE status IN ('pending', 'scheduled', 'confirmed', 'suggested'))::int AS pending,
         COALESCE(SUM(water_litres), 0)::double precision AS planned_water_litres,
         COALESCE(SUM(actual_water_litres) FILTER (WHERE status = 'completed'), 0)::double precision AS actual_water_used_litres,
         ROUND(
           CASE WHEN COUNT(*) > 0
             THEN COUNT(*) FILTER (WHERE status = 'completed')::numeric / COUNT(*)::numeric * 100
             ELSE 0 END, 2
         )::double precision AS completion_rate
       FROM irrigation_schedules
       ${whereClause}`,
      params
    );

    // Daily water usage trend (last 30 days)
    const dailyTrend = await query<{
      date: string | Date;
      sessions: number;
      planned_water_litres: number;
      actual_water_used_litres: number;
      completed_count: number;
    }>(
      `SELECT
         scheduled_date AS date,
         COUNT(*)::int AS sessions,
         COALESCE(SUM(water_litres), 0)::double precision AS planned_water_litres,
         COALESCE(SUM(actual_water_litres) FILTER (WHERE status = 'completed'), 0)::double precision AS actual_water_used_litres,
         COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_count
       FROM irrigation_schedules
       ${whereClause}
         AND scheduled_date IS NOT NULL
       GROUP BY scheduled_date
       ORDER BY scheduled_date DESC
       LIMIT 30`,
      params
    );

    // Status breakdown for chart
    const statusBreakdown = await query<{
      status: string;
      count: number;
      water_litres: number;
    }>(
      `SELECT
         status,
         COUNT(*)::int AS count,
         COALESCE(SUM(water_litres), 0)::double precision AS water_litres
       FROM irrigation_schedules
       ${whereClause}
       GROUP BY status
       ORDER BY count DESC`,
      params
    );

    return NextResponse.json({
      ok: true,
      farmer_id: farmer.farmerId,
      farm_record_id: farmRecordId ? Number(farmRecordId) : null,
      period,
      stats: {
        total_scheduled: stats?.total_scheduled ?? 0,
        completed: stats?.completed ?? 0,
        not_done: stats?.not_done ?? 0,
        overdue: stats?.overdue ?? 0,
        rescheduled: stats?.rescheduled ?? 0,
        partially_completed: stats?.partially_completed ?? 0,
        pending: stats?.pending ?? 0,
        planned_water_litres: stats?.planned_water_litres ?? 0,
        actual_water_used_litres: stats?.actual_water_used_litres ?? 0,
        completion_rate: stats?.completion_rate ?? 0,
      },
      daily_trend: dailyTrend ?? [],
      status_breakdown: statusBreakdown ?? [],
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01" || code === "42703") {
      return NextResponse.json({ ok: false, error: "Database needs migrations. Run: npm run migrate", code: "needs_migration" }, { status: 503 });
    }
    console.error("[irrigation-schedule/stats]", err);
    return NextResponse.json({ ok: false, error: "Failed to load statistics." }, { status: 500 });
  }
}
