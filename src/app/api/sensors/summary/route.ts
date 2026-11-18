export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { query, queryOne } from "@/lib/db";
import { getSessionFarmer } from "@/lib/auth";
import { buildAdvisory, buildAlerts, idealMoistureRange, moistureLevel } from "@/lib/insights";
import { isInvalidFarmRecord, resolveFarmRecordId } from "@/lib/farmRecord";

type Metric = "moisture" | "soil_temperature" | "air_temperature" | "humidity" | "water_level" | "rainfall";
const METRICS: Metric[] = ["moisture", "soil_temperature", "air_temperature", "humidity", "water_level", "rainfall"];

const RANGES = {
  "24h": { interval: "24 hours", bucket: "hour" },
  "7d": { interval: "7 days", bucket: "hour" },
  "30d": { interval: "30 days", bucket: "day" },
} as const;

/** GET /api/sensors/summary?range=24h|7d|30d&farmRecordId=...  (scoped to selected farm record when provided) */
export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });
    const farmId = farmer.farmerId;
    const url = new URL(req.url);
    const farmRecordId = await resolveFarmRecordId(farmId, url.searchParams.get("farmRecordId") ?? undefined);
    if (isInvalidFarmRecord(farmRecordId)) return NextResponse.json({ ok: false, error: "Invalid farm record." }, { status: 400 });

    const rangeKey = (url.searchParams.get("range") ?? "24h") as keyof typeof RANGES;
    const range = RANGES[rangeKey] ?? RANGES["24h"];

    // Use crop/stage from selected farm record if available, else farm profile
    let crop = "", stage = "";
    if (farmRecordId != null) {
      const rec = await queryOne<{ crop_name: string | null; growth_stage: string | null }>(
        "SELECT crop_name, growth_stage FROM crop_history WHERE id=$1 AND farm_id=$2",
        [farmRecordId, farmId]
      );
      crop = rec?.crop_name || ""; stage = rec?.growth_stage || "";
    }
    if (!crop && !stage) {
      const farm = await queryOne<{ crop_name: string; growth_stage: string }>(
        "SELECT crop_name, growth_stage FROM farms WHERE id=$1",
        [farmId],
      );
      crop = farm?.crop_name ?? ""; stage = farm?.growth_stage ?? "";
    }
    const ideal = idealMoistureRange(crop, stage);

    const scopeSql = farmRecordId == null ? "farm_id=$1" : "farm_id=$1 AND farm_record_id=$2";
    const scopeParams = farmRecordId == null ? [farmId] : [farmId, farmRecordId];

    const latest: Record<string, { value: number; at: string } | null> = {};
    await Promise.all(
      METRICS.map(async (m) => {
        const row = await queryOne<{ v: number; at: string }>(
          `SELECT ${m} AS v, recorded_at AS at FROM sensor_readings
            WHERE ${scopeSql} AND status='valid' AND ${m} IS NOT NULL
            ORDER BY recorded_at DESC LIMIT 1`,
          scopeParams,
        );
        latest[m] = row ? { value: Number(row.v), at: new Date(row.at).toISOString() } : null;
      }),
    );

    const counts = await queryOne<{
      total: string; last_24h: string; valid_30d: string; invalid_30d: string; warning_30d: string; last_at: string | null;
    }>(
      `SELECT COUNT(*)::text AS total,
              COUNT(*) FILTER (WHERE recorded_at >= NOW() - INTERVAL '24 hours')::text AS last_24h,
              COUNT(*) FILTER (WHERE recorded_at >= NOW() - INTERVAL '30 days' AND quality_flag='ok')::text AS valid_30d,
              COUNT(*) FILTER (WHERE recorded_at >= NOW() - INTERVAL '30 days' AND quality_flag='invalid')::text AS invalid_30d,
              COUNT(*) FILTER (WHERE recorded_at >= NOW() - INTERVAL '30 days' AND quality_flag='warning')::text AS warning_30d,
              MAX(recorded_at) AS last_at
         FROM sensor_readings WHERE ${scopeSql}`,
      scopeParams,
    );
    const valid = Number(counts?.valid_30d ?? 0);
    const invalid = Number(counts?.invalid_30d ?? 0);
    const warning = Number(counts?.warning_30d ?? 0);
    const total30 = valid + invalid + warning;

    const series = await query<{ t: string; moisture: number | null; air_temperature: number | null; humidity: number | null; rainfall: number | null; n: string }>(
      `SELECT date_trunc('${range.bucket}', recorded_at) AS t,
              AVG(moisture)::real AS moisture,
              AVG(COALESCE(air_temperature, temperature))::real AS air_temperature,
              AVG(humidity)::real AS humidity,
              SUM(rainfall)::real AS rainfall,
              COUNT(*)::text AS n
         FROM sensor_readings
        WHERE ${scopeSql} AND status='valid' AND recorded_at >= NOW() - INTERVAL '${range.interval}'
        GROUP BY 1 ORDER BY 1`,
      scopeParams,
    );

    const sensors = await query<{ sensor_id: string; last_seen: string; readings: string; invalid: string }>(
      `SELECT sensor_id, MAX(recorded_at) AS last_seen, COUNT(*)::text AS readings,
              COUNT(*) FILTER (WHERE quality_flag='invalid')::text AS invalid
         FROM sensor_readings WHERE ${scopeSql} AND recorded_at >= NOW() - INTERVAL '30 days'
        GROUP BY sensor_id`,
      scopeParams,
    );
    const sensorCount = await queryOne<{ n: string }>(`SELECT COUNT(*)::text AS n FROM sensors WHERE ${scopeSql}`, scopeParams);

    let rainChance: number | null = null;
    let rainMm: number | null = null;
    const fcScopeSql = farmRecordId == null ? "farm_id=$1 AND farm_record_id IS NULL" : "farm_id=$1 AND farm_record_id=$2";
    const fc = await queryOne<{ payload: { list?: Array<{ pop?: number; rainMm?: number }> }; fetched_at: string }>(
      `SELECT payload, fetched_at FROM weather_forecast_cache WHERE ${fcScopeSql}`,
      farmRecordId == null ? [farmId] : [farmId, farmRecordId],
    ).catch(() => null);
    const next = fc?.payload?.list?.slice(0, 8);
    if (next && next.length > 0) {
      rainChance = Math.round(Math.max(...next.map((x) => Number(x.pop ?? 0))) * 100);
      rainMm = Math.round(next.reduce((s, x) => s + Number(x.rainMm ?? 0), 0) * 10) / 10;
    }

    const moisture = latest.moisture?.value ?? null;
    const lastReadingAt = counts?.last_at ? new Date(counts.last_at) : null;
    const hasSensors = Number(sensorCount?.n ?? 0) > 0;

    return NextResponse.json({
      ok: true,
      range: rangeKey in RANGES ? rangeKey : "24h",
      farm: { crop, stage },
      farmRecordId,
      ideal,
      level: moistureLevel(moisture, ideal),
      latest,
      counts: {
        total: Number(counts?.total ?? 0),
        last24h: Number(counts?.last_24h ?? 0),
        valid30d: valid,
        warning30d: warning,
        invalid30d: invalid,
        validPercent: total30 > 0 ? Math.round(((valid + warning) / total30) * 100) : null,
        lastReadingAt: lastReadingAt ? lastReadingAt.toISOString() : null,
      },
      series: series.map((s) => ({
        t: new Date(s.t).toISOString(),
        moisture: s.moisture,
        airTemperature: s.air_temperature,
        humidity: s.humidity,
        rainfall: s.rainfall,
        n: Number(s.n),
      })),
      sensors: sensors.map((s) => ({
        sensorId: s.sensor_id,
        lastSeen: new Date(s.last_seen).toISOString(),
        readings: Number(s.readings),
        invalid: Number(s.invalid),
      })),
      rain: rainChance === null ? null : { chancePercent: rainChance, mm: rainMm },
      advisory: buildAdvisory(moisture, ideal, rainChance),
      alerts: buildAlerts({
        moisture,
        airTemperature: latest.air_temperature?.value ?? null,
        waterLevel: latest.water_level?.value ?? null,
        lastReadingAt,
        hasSensors,
        rainChancePercent: rainChance,
        invalidPercent: total30 > 0 ? (invalid / total30) * 100 : null,
        range: ideal,
      }),
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42703" || code === "42P01") {
      return NextResponse.json({ ok: false, error: "Database needs the latest migrations. Run: npm run migrate", code: "needs_migration" }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
