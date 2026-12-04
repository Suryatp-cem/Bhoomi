/**
 * Time-series storage adapter for BHOOMI sensor readings.
 *
 * Supports:
 *   1. PostgreSQL time-series storage (`sensor_readings`, BRIN index + `sensor_readings_hourly`
 *      view, auto-converted to TimescaleDB hypertables by migration 018 when available).
 *   2. Optional InfluxDB v2/v3 HTTP Line Protocol dual-write when `INFLUXDB_URL` and
 *      `INFLUXDB_TOKEN` are configured in `.env.local`.
 */

export type TimeSeriesPoint = {
  farmId: number;
  farmRecordId: number | null;
  sensorId: string;
  source: string;
  qualityFlag: string;
  recordedAtIso: string;
  moisture: number | null;
  soilTemperature: number | null;
  airTemperature: number | null;
  humidity: number | null;
  waterLevel: number | null;
  rainfall: number | null;
};

function escapeTag(v: string): string {
  return v.replace(/[,= ]/g, "\\$&");
}

export function formatInfluxLineProtocol(point: TimeSeriesPoint): string | null {
  const fields: string[] = [];
  if (point.moisture != null && Number.isFinite(point.moisture)) fields.push(`moisture=${point.moisture}`);
  if (point.soilTemperature != null && Number.isFinite(point.soilTemperature)) fields.push(`soil_temperature=${point.soilTemperature}`);
  if (point.airTemperature != null && Number.isFinite(point.airTemperature)) fields.push(`air_temperature=${point.airTemperature}`);
  if (point.humidity != null && Number.isFinite(point.humidity)) fields.push(`humidity=${point.humidity}`);
  if (point.waterLevel != null && Number.isFinite(point.waterLevel)) fields.push(`water_level=${point.waterLevel}`);
  if (point.rainfall != null && Number.isFinite(point.rainfall)) fields.push(`rainfall=${point.rainfall}`);
  if (fields.length === 0) return null;

  const tags = [
    `farm_id=${point.farmId}`,
    point.farmRecordId != null ? `farm_record_id=${point.farmRecordId}` : null,
    `sensor_id=${escapeTag(point.sensorId)}`,
    `source=${escapeTag(point.source)}`,
    `quality=${escapeTag(point.qualityFlag)}`,
  ]
    .filter(Boolean)
    .join(",");

  const ms = Date.parse(point.recordedAtIso);
  const effectiveMs = Number.isFinite(ms) ? Math.trunc(ms) : Date.now();
  const tsNs = effectiveMs === 0 ? "0" : `${effectiveMs}000000`;
  return `sensor_readings,${tags} ${fields.join(",")} ${tsNs}`;
}

export function isInfluxConfigured(): boolean {
  return Boolean((process.env.INFLUXDB_URL ?? "").trim() && (process.env.INFLUXDB_TOKEN ?? "").trim());
}

/**
 * Best-effort dual-write to InfluxDB v2/v3 when INFLUXDB_URL and INFLUXDB_TOKEN are set.
 * Never throws or blocks primary PostgreSQL ingestion if InfluxDB is unconfigured or offline.
 */
export async function writeSensorPointToInflux(point: TimeSeriesPoint): Promise<boolean> {
  const baseUrl = (process.env.INFLUXDB_URL ?? "").trim().replace(/\/$/, "");
  const token = (process.env.INFLUXDB_TOKEN ?? "").trim();
  if (!baseUrl || !token) return false;

  const line = formatInfluxLineProtocol(point);
  if (!line) return false;

  const org = (process.env.INFLUXDB_ORG ?? "bhoomi").trim();
  const bucket = (process.env.INFLUXDB_BUCKET ?? "sensor_readings").trim();
  const url = `${baseUrl}/api/v2/write?org=${encodeURIComponent(org)}&bucket=${encodeURIComponent(bucket)}&precision=ns`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Token ${token}`,
        "Content-Type": "text/plain; charset=utf-8",
      },
      body: line,
      signal: ctrl.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
