export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { queryOne, execute } from "@/lib/db";
import { getSessionFarmer } from "@/lib/auth";

type WaterPayload = {
  farm_record_id?: number;
  water_source?: string | null;
  available_water_qty?: number | null;
  water_storage_capacity?: number | null;
  tank_water_level?: number | null;
  daily_water_supply_l?: number | null;
  water_flow_rate_lpm?: number | null;
  available_pumping_hours_per_day?: number | null;
  water_application_rate_mm_h?: number | null;
  irrigation_system_type?: string | null;
  irrigation_efficiency?: number | null;
  pump_capacity_hp?: number | null;
};

function num(v: unknown): number | null {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function validateRange(value: number | null, min: number, max: number, label: string): string | null {
  if (value == null) return null;
  if (value < min || value > max) return `${label} must be between ${min} and ${max}.`;
  return null;
}

function calcStatus(availableWaterQty: number | null, tankWaterLevel: number | null, dailySupply: number | null): string {
  if ((availableWaterQty != null && availableWaterQty > 0) || (dailySupply != null && dailySupply > 0)) return "available";
  if (tankWaterLevel != null && tankWaterLevel > 0) return "limited";
  return "unavailable";
}

function calcPct(tankWaterLevel: number | null, storageCapacity: number | null): number | null {
  if (tankWaterLevel == null || storageCapacity == null || storageCapacity <= 0) return null;
  return parseFloat(Math.min(100, Math.max(0, (tankWaterLevel / storageCapacity) * 100)).toFixed(1));
}

function calcMaxDailyPumping(flowRateLpm: number | null, hoursPerDay: number | null): number | null {
  if (flowRateLpm == null || hoursPerDay == null || flowRateLpm <= 0 || hoursPerDay <= 0) return null;
  return Math.round(flowRateLpm * 60 * hoursPerDay);
}

async function getFarmRecord(farmRecordId: number, farmerId: number) {
  return queryOne<{ id: number; farm_id: number }>(
    "SELECT id, farm_id FROM crop_history WHERE id=$1 AND farm_id=$2",
    [farmRecordId, farmerId]
  );
}

function formatWater(infra: Record<string, unknown>, farmRecordId: number) {
  const availableWaterQty = num(infra.available_water_qty);
  const storageCapacity = num(infra.water_storage_capacity);
  const tankWaterLevel = num(infra.tank_water_level);
  const dailyWaterSupply = num(infra.daily_water_supply_l);
  const flowRateLpm = num(infra.water_flow_rate_lpm);
  const pumpingHours = num(infra.available_pumping_hours_per_day);
  return {
    id: num(infra.id),
    farm_record_id: farmRecordId,
    water_source: (infra.water_source as string | null) ?? null,
    available_water_qty: availableWaterQty,
    water_storage_capacity: storageCapacity,
    tank_water_level: tankWaterLevel,
    daily_water_supply_l: dailyWaterSupply,
    water_flow_rate_lpm: flowRateLpm,
    available_pumping_hours_per_day: pumpingHours,
    max_daily_pumping_litres: calcMaxDailyPumping(flowRateLpm, pumpingHours),
    water_application_rate_mm_h: num(infra.water_application_rate_mm_h),
    irrigation_system_type: (infra.irrigation_method as string | null) ?? null,
    irrigation_efficiency: num(infra.irrigation_efficiency),
    pump_capacity_hp: num(infra.pump_capacity_hp),
    water_availability_percentage: calcPct(tankWaterLevel, storageCapacity),
    water_availability_status: calcStatus(availableWaterQty, tankWaterLevel, dailyWaterSupply),
    updated_at: (infra.updated_at as string | null) ?? null,
  };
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

    // Strictly scoped to this farm_record_id + farmer account; never leaks another farm's data.
    const infra = await queryOne<Record<string, unknown>>(
      `SELECT id, farm_record_id, water_source, available_water_qty, water_storage_capacity, tank_water_level,
              daily_water_supply_l, water_flow_rate_lpm, available_pumping_hours_per_day,
              water_application_rate_mm_h, irrigation_method, irrigation_efficiency, pump_capacity_hp,
              updated_at
         FROM irrigation_infrastructure
        WHERE farm_id=$1 AND farm_record_id=$2
        ORDER BY updated_at DESC, id DESC
        LIMIT 1`,
      [rec.farm_id, rec.id]
    );

    if (!infra) {
      return NextResponse.json({
        ok: true,
        exists: false,
        water: null,
        message: "No water availability record found for this farm.",
      });
    }

    return NextResponse.json({ ok: true, exists: true, water: formatWater(infra, rec.id) });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01" || code === "42703") {
      return NextResponse.json(
        { ok: false, error: "Database needs migrations. Run: npm run migrate", code: "needs_migration" },
        { status: 503 }
      );
    }
    console.error("[water-availability GET]", err);
    return NextResponse.json({ ok: false, error: "Failed to load water availability." }, { status: 500 });
  }
}

async function upsertWaterAvailability(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const body = (await req.json().catch(() => ({}))) as WaterPayload;
    const farmRecordId = Number(body.farm_record_id);
    if (!Number.isFinite(farmRecordId) || farmRecordId <= 0) {
      return NextResponse.json({ ok: false, error: "farm_record_id is required" }, { status: 422 });
    }

    const rec = await getFarmRecord(farmRecordId, farmer.farmerId);
    if (!rec) return NextResponse.json({ ok: false, error: "Farm record not found." }, { status: 404 });

    const availableWaterQty = num(body.available_water_qty);
    const storageCapacity = num(body.water_storage_capacity);
    const tankWaterLevel = num(body.tank_water_level);
    const dailyWaterSupply = num(body.daily_water_supply_l);
    const flowRate = num(body.water_flow_rate_lpm);
    const pumpingHours = num(body.available_pumping_hours_per_day);
    const applicationRate = num(body.water_application_rate_mm_h);
    const efficiency = num(body.irrigation_efficiency);
    const pumpCapacity = num(body.pump_capacity_hp);

    const errors = [
      validateRange(availableWaterQty, 0, 10_000_000, "Available Water (L)"),
      validateRange(storageCapacity, 0, 10_000_000, "Storage Capacity (L)"),
      validateRange(tankWaterLevel, 0, 10_000_000, "Tank Water Level (L)"),
      validateRange(dailyWaterSupply, 0, 10_000_000, "Daily Water Supply (L)"),
      validateRange(flowRate, 0, 100_000, "Water Flow Rate (L/min)"),
      validateRange(pumpingHours, 0, 24, "Available Pumping Hours / Day"),
      validateRange(applicationRate, 0, 1_000, "Water Application Rate (mm/hour)"),
      validateRange(efficiency, 0, 100, "Irrigation Efficiency (%)"),
      validateRange(pumpCapacity, 0, 10_000, "Pump Capacity (HP)"),
    ].filter((e): e is string => Boolean(e));

    if (tankWaterLevel != null && storageCapacity != null && tankWaterLevel > storageCapacity) {
      errors.push("Tank water level cannot exceed storage capacity.");
    }
    if (errors.length > 0) return NextResponse.json({ ok: false, error: errors.join(" ") }, { status: 422 });

    const existing = await queryOne<{ id: number }>(
      "SELECT id FROM irrigation_infrastructure WHERE farm_id=$1 AND farm_record_id=$2 ORDER BY id DESC LIMIT 1",
      [rec.farm_id, rec.id]
    );

    const waterSource = body.water_source?.trim() || null;
    const systemType = body.irrigation_system_type?.trim() || null;

    const values = [
      waterSource,
      availableWaterQty,
      storageCapacity,
      tankWaterLevel,
      dailyWaterSupply,
      flowRate,
      pumpingHours,
      applicationRate,
      systemType,
      efficiency,
      pumpCapacity,
    ];

    let savedId = existing?.id ?? null;
    if (existing) {
      await execute(
        `UPDATE irrigation_infrastructure SET
          water_source=$1, available_water_qty=$2, water_storage_capacity=$3, tank_water_level=$4,
          daily_water_supply_l=$5, water_flow_rate_lpm=$6, available_pumping_hours_per_day=$7,
          water_application_rate_mm_h=$8, irrigation_method=$9, irrigation_efficiency=$10,
          pump_capacity_hp=$11, updated_at=NOW()
         WHERE id=$12 AND farm_id=$13 AND farm_record_id=$14`,
        [...values, existing.id, rec.farm_id, rec.id]
      );
    } else {
      const inserted = await queryOne<{ id: number }>(
        `INSERT INTO irrigation_infrastructure (
          farmer_id, farm_id, farm_record_id, pump_name, water_source, available_water_qty, water_storage_capacity,
          tank_water_level, daily_water_supply_l, water_flow_rate_lpm, available_pumping_hours_per_day,
          water_application_rate_mm_h, irrigation_method, irrigation_efficiency, pump_capacity_hp,
          created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NOW(),NOW())
        RETURNING id`,
        [farmer.farmerId, rec.farm_id, rec.id, "Main Pump", ...values]
      );
      savedId = inserted?.id ?? null;
    }

    const water = {
      id: savedId,
      farm_record_id: rec.id,
      water_source: waterSource,
      available_water_qty: availableWaterQty,
      water_storage_capacity: storageCapacity,
      tank_water_level: tankWaterLevel,
      daily_water_supply_l: dailyWaterSupply,
      water_flow_rate_lpm: flowRate,
      available_pumping_hours_per_day: pumpingHours,
      max_daily_pumping_litres: calcMaxDailyPumping(flowRate, pumpingHours),
      water_application_rate_mm_h: applicationRate,
      irrigation_system_type: systemType,
      irrigation_efficiency: efficiency,
      pump_capacity_hp: pumpCapacity,
      water_availability_percentage: calcPct(tankWaterLevel, storageCapacity),
      water_availability_status: calcStatus(availableWaterQty, tankWaterLevel, dailyWaterSupply),
      updated_at: new Date().toISOString(),
    };

    return NextResponse.json({
      ok: true,
      updated: Boolean(existing),
      exists: true,
      message: existing ? "Water availability updated successfully." : "Water availability saved successfully.",
      water,
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01" || code === "42703") {
      return NextResponse.json(
        { ok: false, error: "Database needs migrations. Run: npm run migrate", code: "needs_migration" },
        { status: 503 }
      );
    }
    console.error("[water-availability SAVE]", err);
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: `Failed to save water availability: ${msg}` }, { status: 500 });
  }
}

export async function POST(req: Request) {
  return upsertWaterAvailability(req);
}

export async function PUT(req: Request) {
  return upsertWaterAvailability(req);
}
