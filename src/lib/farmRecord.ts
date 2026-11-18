import { execute, query, queryOne } from "@/lib/db";

export type CropHistoryRow = {
  id: number;
  farm_id: number;
  farm_name: string | null;
  crop_name: string | null;
  location: string | null;
  planting_date: string | null;
  growth_stage: string | null;
  soil_type: string | null;
  farm_area: string | null;
  area_unit: string | null;
};

function parsePositiveInt(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v));
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

/** Resolve a farm record (crop_history row) for the authenticated farmer. */
export async function resolveFarmRecordId(farmerId: number, raw?: unknown): Promise<number | null> {
  const explicit = parsePositiveInt(raw);
  if (explicit != null) {
    const ok = await queryOne<{ id: number }>(
      "SELECT id FROM crop_history WHERE id=$1 AND farm_id=$2",
      [explicit, farmerId]
    );
    return ok ? ok.id : NaN as unknown as number; // caller treats NaN as invalid
  }
  const rows = await query<{ id: number }>(
    "SELECT id FROM crop_history WHERE farm_id=$1 ORDER BY created_at DESC, id DESC",
    [farmerId]
  );
  if (rows.length === 1) {
    // Single record: legacy rows (farm_record_id IS NULL) can only belong to it, so
    // assign them once. Safe, unambiguous, and never touches multi-record accounts.
    await backfillLegacyRows(farmerId, rows[0].id);
    return rows[0].id;
  }
  if (rows.length === 0) return null;
  // Multiple records and none specified: no safe default for writes/record-scoped reads.
  return null;
}

/** Ensure at least one farm record exists for this account (mirrors /api/crop-history). */
export async function ensureFarmRecord(farmerId: number): Promise<void> {
  await execute(
    `INSERT INTO crop_history (farm_id, farm_name, crop_name, planting_date, growth_stage, soil_type, farm_area, area_unit, location)
     SELECT id, farm_name, crop_name, NULLIF(planting_date,''), growth_stage, soil_type, NULLIF(farm_area,''), COALESCE(NULLIF(area_unit,''), 'acres'),
            NULLIF(TRIM(BOTH ', ' FROM CONCAT_WS(', ', NULLIF(farm_location,''), NULLIF(village,''), NULLIF(district,''))), '')
       FROM farms WHERE id=$1 AND (COALESCE(crop_name,'') <> '' OR COALESCE(farm_name,'') <> '')`,
    [farmerId]
  ).catch(() => null);
}

const backfilled = new Set<string>();

/**
 * One-time lazy backfill for accounts whose single farm record was created after
 * migration 005 ran (for example auto-created from the farm profile). Only runs when
 * the account has exactly ONE farm record, so the assignment is unambiguous. Rows are
 * never deleted; multi-record accounts keep farm_record_id NULL (ambiguous) as designed.
 */
export async function backfillLegacyRows(farmerId: number, recordId: number): Promise<void> {
  const key = `${farmerId}:${recordId}`;
  if (backfilled.has(key)) return;
  try {
    const n = await queryOne<{ c: string }>(
      "SELECT COUNT(*)::text AS c FROM crop_history WHERE farm_id=$1",
      [farmerId]
    );
    if (Number(n?.c ?? 0) !== 1) return;
    await execute("UPDATE sensors SET farm_record_id=$2 WHERE farm_id=$1 AND farm_record_id IS NULL", [farmerId, recordId]);
    await execute("UPDATE sensor_readings SET farm_record_id=$2 WHERE farm_id=$1 AND farm_record_id IS NULL", [farmerId, recordId]);
    await execute("UPDATE weather_records SET farm_record_id=$2 WHERE farm_id=$1 AND farm_record_id IS NULL", [farmerId, recordId]);
    await execute("UPDATE weather_forecast_cache SET farm_record_id=$2 WHERE farm_id=$1 AND farm_record_id IS NULL", [farmerId, recordId]).catch(() => null);
    backfilled.add(key);
  } catch {
    // Leave unmarked so a later request can retry; never throws into the API.
  }
}

export async function getFarmRecords(farmerId: number): Promise<CropHistoryRow[]> {
  return query<CropHistoryRow>(
    `SELECT id, farm_id, farm_name, crop_name, location, planting_date, growth_stage, soil_type, farm_area, area_unit
       FROM crop_history WHERE farm_id=$1
      ORDER BY COALESCE(NULLIF(planting_date,''), NULL) DESC NULLS LAST, created_at DESC, id DESC`,
    [farmerId]
  );
}

export function isInvalidFarmRecord(id: number | null): boolean {
  return typeof id === "number" && Number.isNaN(id);
}

/** SQL fragment helper: when farmRecordId provided filter strictly; when null include legacy (NULL) rows for that account. */
export function farmRecordFilter(farmRecordId: number | null, paramIndex: number): { sql: string; params: (number | null)[] } {
  if (farmRecordId != null) {
    return { sql: `farm_record_id = $${paramIndex}`, params: [farmRecordId] };
  }
  return { sql: `farm_record_id IS NULL`, params: [] };
}
