import { execute, queryOne } from "@/lib/db";
export {
  localDateYmd,
  computeUsableWaterCapacity,
  computeWaterBalance,
  type WaterCapacityInputs,
} from "@/lib/waterBalance";

/**
 * Deduct completed irrigation water from irrigation_infrastructure and record
 * a completed irrigation_events row. Should only run when transitioning into
 * 'completed' status (never when generating a schedule or marking not_done).
 */
export async function syncCompletedIrrigationWater(params: {
  scheduleId: number;
  farmId: number;
  farmRecordId: number | null;
  usedLitres: number | null;
  amountMm: number | null;
  durationMinutes: number | null;
  method: string | null;
  completedAtIso: string;
}): Promise<boolean> {
  const { scheduleId, farmId, farmRecordId, usedLitres, amountMm, durationMinutes, method, completedAtIso } = params;
  let waterUpdated = false;

  if (usedLitres != null && Number.isFinite(usedLitres) && usedLitres > 0) {
    // Prefer the row scoped to farm_record_id; fall back to farm-level row if needed.
    const targetInfra = farmRecordId
      ? await queryOne<{ id: number }>(
          `SELECT id FROM irrigation_infrastructure
            WHERE farm_id=$1 AND (farm_record_id=$2 OR farm_record_id IS NULL)
            ORDER BY CASE WHEN farm_record_id=$2 THEN 0 ELSE 1 END, updated_at DESC, id DESC
            LIMIT 1`,
          [farmId, farmRecordId],
        ).catch(() => null)
      : await queryOne<{ id: number }>(
          `SELECT id FROM irrigation_infrastructure
            WHERE farm_id=$1
            ORDER BY updated_at DESC, id DESC
            LIMIT 1`,
          [farmId],
        ).catch(() => null);

    if (targetInfra?.id) {
      const updatedCount = await execute(
        `UPDATE irrigation_infrastructure
            SET available_water_qty = CASE WHEN available_water_qty IS NOT NULL THEN GREATEST(0, available_water_qty - $1) ELSE NULL END,
                tank_water_level = CASE WHEN tank_water_level IS NOT NULL THEN GREATEST(0, tank_water_level - $1) ELSE NULL END,
                daily_water_supply_l = CASE WHEN daily_water_supply_l IS NOT NULL THEN GREATEST(0, daily_water_supply_l - $1) ELSE NULL END,
                updated_at = NOW()
          WHERE id = $2`,
        [usedLitres, targetInfra.id],
      ).catch(() => 0);
      waterUpdated = updatedCount > 0;
    }
  }

  if (farmRecordId) {
    try {
      // Clear stale "not irrigated yet" markers once any scheduled irrigation completes
      await execute(
        `DELETE FROM irrigation_events
          WHERE farm_id=$1 AND farm_record_id=$2
            AND (not_irrigated_yet=TRUE OR irrigation_type='not_irrigated')`,
        [farmId, farmRecordId],
      );

      const marker = `Completed scheduled session #${scheduleId}`;
      const existingEv = await queryOne<{ id: number }>(
        `SELECT id FROM irrigation_events WHERE farm_id=$1 AND farm_record_id=$2 AND notes=$3 LIMIT 1`,
        [farmId, farmRecordId, marker],
      );
      if (!existingEv) {
        await execute(
          `INSERT INTO irrigation_events (
             farm_id, farm_record_id, started_at, duration_min, water_volume_mm, water_quantity_litres,
             method, notes, source, irrigation_type, status, not_irrigated_yet, created_at, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'scheduled_completed','scheduled_completed','completed',FALSE,NOW(),NOW())`,
          [farmId, farmRecordId, completedAtIso, durationMinutes, amountMm, usedLitres, method, marker],
        );
      }
    } catch {
      // Non-fatal if migration 017 columns are absent
    }
  }

  return waterUpdated;
}
