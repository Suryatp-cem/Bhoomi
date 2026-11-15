"use server";

import { execute } from "@/lib/db";

export async function logAlert(farmId: number, message: string, severity: "info" | "warning" | "error" = "info") {
  await execute(
    `INSERT INTO weather_records (farm_id, latitude, longitude, description, payload, recorded_at)
     VALUES ($1, 0, 0, $2, $3::jsonb, NOW())`,
    [farmId, message, JSON.stringify({ severity, source: "alerts", createdAt: new Date().toISOString() })]
  );
  return { ok: true };
}

export async function getRecentAlerts(farmId: number, limit = 10) {
  const { query } = await import("@/lib/db");
  const rows = await query(
    `SELECT * FROM weather_records WHERE farm_id=$1 AND description IS NOT NULL ORDER BY recorded_at DESC LIMIT $2`,
    [farmId, limit]
  );
  return rows;
}
