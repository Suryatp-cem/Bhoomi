/**
 * /api/irrigation-schedule/missed-recommendations
 *
 * Provides context-based recommendations for a missed irrigation session.
 * Takes the schedule ID and the reason for missing, returns actionable
 * recommendations based on actual data (water availability, weather,
 * soil moisture, etc.).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { queryOne } from "@/lib/db";

const CANNOT_IRRIGATE_REASONS = [
  "water_unavailable", "equipment_problem", "electricity_unavailable",
  "rainfall", "labour_unavailable", "weather_unsuitable", "farmer_postponed", "other"
] as const;

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const scheduleId = body.schedule_id != null ? Number(body.schedule_id) : null;
    const missedReason = typeof body.missed_reason === "string" ? body.missed_reason : "other";

    if (!scheduleId || !Number.isFinite(scheduleId) || scheduleId <= 0) {
      return NextResponse.json({ ok: false, error: "schedule_id is required." }, { status: 422 });
    }

    if (!CANNOT_IRRIGATE_REASONS.includes(missedReason as (typeof CANNOT_IRRIGATE_REASONS)[number])) {
      return NextResponse.json({ ok: false, error: "Invalid missed_reason." }, { status: 422 });
    }

    // Load the schedule
    const schedule = await queryOne<{
      id: number; farm_record_id: number; crop_name: string | null;
      growth_stage: string | null; scheduled_date: string | null;
      water_litres: number | null; irrigation_amount_mm: number | null;
      status: string;
    }>(
      `SELECT id, farm_record_id, crop_name, growth_stage, scheduled_date,
              water_litres, irrigation_amount_mm, status
         FROM irrigation_schedules
        WHERE id=$1 AND farmer_id=$2`,
      [scheduleId, farmer.farmerId]
    );

    if (!schedule) {
      return NextResponse.json({ ok: false, error: "Schedule not found." }, { status: 404 });
    }

    // Load water availability for this farm
    const waterAvailability = await queryOne<{
      available_water_qty: number | null;
      water_storage_capacity: number | null;
      tank_water_level: number | null;
      daily_water_supply_l: number | null;
      water_flow_rate_lpm: number | null;
      irrigation_efficiency: number | null;
    }>(
      `SELECT available_water_qty, water_storage_capacity, tank_water_level,
              daily_water_supply_l, water_flow_rate_lpm, irrigation_efficiency
         FROM irrigation_infrastructure
        WHERE farmer_id=$1 AND (farm_id IN (
          SELECT farm_id FROM crop_history WHERE id=$2
        ) OR farm_id IS NULL)
        ORDER BY CASE WHEN farm_id IN (SELECT farm_id FROM crop_history WHERE id=$2) THEN 0 ELSE 1 END, id LIMIT 1`,
      [farmer.farmerId, schedule.farm_record_id]
    );

    // Load latest weather for the farm's location
    let weatherInfo: any = null;
    try {
      const record = await queryOne<{ location: string | null }>(
        "SELECT location FROM crop_history WHERE id=$1 AND farm_id=$2",
        [schedule.farm_record_id, farmer.farmerId]
      );
      if (record?.location) {
        // Weather is fetched server-side via weather lib in other endpoints;
        // here we just note that fresh weather should be checked.
        weatherInfo = { location: record.location, note: "Check current weather before rescheduling." };
      }
    } catch { /* ignore */ }

    // Build recommendations based on reason
    const recommendations: { title: string; steps: string[]; can_reschedule: boolean } = {
      title: "",
      steps: [],
      can_reschedule: true,
    };

    switch (missedReason) {
      case "water_unavailable": {
        const availL = waterAvailability?.available_water_qty ?? null;
        recommendations.title = "Water Unavailable — Recommended Actions";
        recommendations.steps = [
          `Check available water sources (well, borewell, canal, tank).`,
          availL != null && availL > 0
            ? `Some water available: ${availL.toLocaleString("en-IN")} L. Consider a smaller partial irrigation session.`
            : "No water currently available. Wait until water supply is restored.",
          "Contact your local agricultural extension officer for water-supply options.",
          "If rain is expected soon, wait and recheck soil moisture after rainfall.",
        ];
        recommendations.can_reschedule = availL != null && availL > 0;
        break;
      }
      case "equipment_problem": {
        recommendations.title = "Equipment Problem — Recommended Actions";
        recommendations.steps = [
          "Inspect the pump, pipe and drip/sprinkler connections for blockages or leaks.",
          "If the pump will not start, check the power connection and fuse.",
          "Arrange repair or service before the next scheduled date.",
          "Once repaired, reschedule irrigation based on current soil moisture.",
        ];
        recommendations.can_reschedule = true;
        break;
      }
      case "electricity_unavailable": {
        recommendations.title = "Electricity Unavailable — Recommended Actions";
        recommendations.steps = [
          "Check power supply status and estimated restoration time.",
          "Select the next available pumping time once electricity is restored.",
          "Recalculate the schedule using current soil moisture and weather.",
        ];
        recommendations.can_reschedule = true;
        break;
      }
      case "rainfall": {
        recommendations.title = "Rainfall Occurred — Recommended Actions";
        recommendations.steps = [
          "Fetch actual/latest weather data to confirm rainfall amount.",
          "Reassess current irrigation need — rainfall may have reduced or eliminated the requirement.",
          "Avoid unnecessary irrigation if rainfall sufficiently wet the soil.",
          "Check soil moisture after rainfall before deciding to reschedule.",
        ];
        recommendations.can_reschedule = false;
        break;
      }
      case "labour_unavailable": {
        recommendations.title = "Labour Unavailable — Recommended Actions";
        recommendations.steps = [
          "Select another suitable time when labour is available.",
          "Prioritise the driest sections of the field.",
          "Consider whether a neighbour or family member can help.",
          "Generate a revised schedule for the new time.",
        ];
        recommendations.can_reschedule = true;
        break;
      }
      case "weather_unsuitable": {
        recommendations.title = "Weather Unsuitable — Recommended Actions";
        recommendations.steps = [
          "Check the latest weather forecast.",
          "Recommend another suitable irrigation window (early morning or evening).",
          "Avoid irrigating during high wind or extreme heat.",
        ];
        recommendations.can_reschedule = true;
        break;
      }
      case "farmer_postponed": {
        recommendations.title = "Postponed Irrigation — Recommended Actions";
        recommendations.steps = [
          "Select a new suitable date and time for irrigation.",
          "Recheck soil moisture before the new scheduled date.",
          "If soil is still dry, proceed with irrigation and mark complete.",
        ];
        recommendations.can_reschedule = true;
        break;
      }
      default: {
        recommendations.title = "Missed Irrigation — Recommended Actions";
        recommendations.steps = [
          "Reassess field conditions before rescheduling.",
          "Check soil moisture after any rainfall.",
          "Note the reason so you can plan better next season.",
          "Contact your local agricultural extension officer for advice.",
        ];
        recommendations.can_reschedule = true;
        break;
      }
    }

    return NextResponse.json({
      ok: true,
      schedule: {
        id: schedule.id,
        farm_record_id: schedule.farm_record_id,
        crop_name: schedule.crop_name,
        growth_stage: schedule.growth_stage,
        scheduled_date: schedule.scheduled_date,
        water_litres: schedule.water_litres,
        irrigation_amount_mm: schedule.irrigation_amount_mm,
        status: schedule.status,
      },
      missed_reason: missedReason,
      water_availability: waterAvailability ?? null,
      weather: weatherInfo,
      recommendations,
      next_steps: recommendations.can_reschedule
        ? [
            "Reschedule the session using current data.",
            "Or mark as completed if you irrigated manually.",
            "Or reassess and skip if conditions have changed.",
          ]
        : [
            "Reassess conditions before deciding on next steps.",
            "Do not reschedule until the blocking issue is resolved.",
          ],
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01") {
      return NextResponse.json({ ok: false, error: "Database needs migrations. Run: npm run migrate", code: "needs_migration" }, { status: 503 });
    }
    console.error("[irrigation-schedule/missed-recommendations]", err);
    return NextResponse.json({ ok: false, error: "Failed to generate missed irrigation recommendations." }, { status: 500 });
  }
}
