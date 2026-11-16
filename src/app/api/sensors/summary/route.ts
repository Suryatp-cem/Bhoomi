export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { query, queryOne } from "@/lib/db";
import { getSessionFarmer } from "@/lib/auth";
import { buildAdvisory, buildAlerts, idealMoistureRange, moistureLevel } from "@/lib/insights";

type Metric = "moisture" | "soil_temperature" | "air_temperature" | "humidity" | "water_level" | "rainfall";
const METRICS: Metric[] = ["moisture", "soil_temperature", "air_temperature", "humidity", "water_level", "rainfall"];

const RANGES = {
  "24h": { interval: "24 hours", bucket: "hour" },
  "7d": { interval: "7 days", bucket: "hour" },
  "30d": { interval: "30 days", bucket: "day" },
} as const;

/** GET /api/sensors/summary?range=24h|7d|30d  (dashboard data for the logged-in farmer's farm) */
export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });
    const farmId = farmer.farmerId;

    const rangeKey = (new URL(req.url).searchParams.get("range") ?? "24h") as keyof typeof RANGES;
    const range = RANGES[rangeKey] ?? RANGES["24h"];

    const farm = await queryOne<{ crop_name: string; growth_stage: string }>(
      "SELECT crop_name, growth_stage FROM farms WHERE id=$1",
      [farmId],
    );
    const ideal = idealMoistureRange(farm?.crop_name, farm?.growth_stage);

    // Latest valid value of each metric (different sensors may report different metrics).
    const latest: Record<string, { value: number; at: string } | null> = {};
    await Promise.all(
      METRICS.map(async (m) => {
        const row = await queryOne<{ v: number; at: string }>(
          `SELECT ${m} AS v, recorded_at AS at FROM sensor_readings
            WHERE farm_id=$1 AND status='valid' AND ${m} IS NOT NULL
            ORDER BY recorded_at DESC LIMIT 1`,
          [farmId],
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
         FROM sensor_readings WHERE farm_id=$1`,
      [farmId],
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
        WHERE farm_id=$1 AND status='valid' AND recorded_at >= NOW() - INTERVAL '${range.interval}'
        GROUP BY 1 ORDER BY 1`,
      [farmId],
    );

    const sensors = await query<{ sensor_id: string; last_seen: string; readings: string; invalid: string }>(
      `SELECT sensor_id, MAX(recorded_at) AS last_seen, COUNT(*)::text AS readings,
              COUNT(*) FILTER (WHERE quality_flag='invalid')::text AS invalid
         FROM sensor_readings WHERE farm_id=$1 AND recorded_at >= NOW() - INTERVAL '30 days'
        GROUP BY sensor_id`,
      [farmId],
    );
    const sensorCount = await queryOne<{ n: string }>("SELECT COUNT(*)::text AS n FROM sensors WHERE farm_id=$1", [farmId]);

    // Rain chance for the next 24 hours from the cached forecast, if there is one.
    let rainChance: number | null = null;
    let rainMm: number | null = null;
    const fc = await queryOne<{ payload: { list?: Array<{ pop?: number; rainMm?: number }> }; fetched_at: string }>(
      "SELECT payload, fetched_at FROM weather_forecast_cache WHERE farm_id=$1",
      [farmId],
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
      farm: { crop: farm?.crop_name ?? "", stage: farm?.growth_stage ?? "" },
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
    // 42703 / 42P01: the new migrations have not been applied yet.
    const code = (err as { code?: string } | null)?.code;
    if (code === "42703" || code === "42P01") {
      return NextResponse.json({ ok: false, error: "Database needs the latest migrations. Run: npm run migrate", code: "needs_migration" }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
