export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { execute, query, queryOne } from "@/lib/db";
import {
  READING_SOURCES,
  validateReadingRecord,
  type ReadingSource,
} from "@/lib/sensorValidation";
import { getSessionFarmer } from "@/lib/auth";

/**
 * POST /api/sensors/readings
 * Body: { sensor_id, soil_moisture?, soil_temperature?, air_temperature?, temperature?,
 *         humidity?, water_level?, rainfall?, recorded_at?, notes?, source? }
 * Each measurement may be a number or { value, unit } (°F, K, inch, cm are converted).
 *
 * Every attempt that passes the basic checks is stored (history is append-only),
 * together with its quality flag and the original payload. Duplicates are refused.
 */
export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ ok: false, error: "JSON body required" }, { status: 400 });
    }
    const sensorId = typeof body.sensor_id === "string" ? body.sensor_id.trim() : "";
    if (!sensorId) {
      return NextResponse.json({ ok: false, error: "sensor_id is required" }, { status: 400 });
    }
    const source: ReadingSource = body.source ?? "iot_gateway_rest";
    if (!READING_SOURCES.includes(source)) {
      return NextResponse.json(
        { ok: false, error: `source must be one of: ${READING_SOURCES.join(", ")}` },
        { status: 400 },
      );
    }

    // Previous reading of this sensor, used for the spike check.
    const prev = await queryOne<{ moisture: number | null; recorded_at: string }>(
      `SELECT moisture, recorded_at FROM sensor_readings
        WHERE farm_id=$1 AND sensor_id=$2 AND status='valid' AND moisture IS NOT NULL
        ORDER BY recorded_at DESC LIMIT 1`,
      [farmer.farmerId, sensorId],
    );

    const v = validateReadingRecord(body, {
      previous: prev ? { moisture: prev.moisture, recordedAt: new Date(prev.recorded_at) } : null,
    });

    // Invalid timestamps cannot be stored, so those are refused outright.
    if (!v.recordedAt) {
      return NextResponse.json({ ok: false, status: "invalid", errors: v.errors, warnings: v.warnings }, { status: 422 });
    }

    const dup = await queryOne(
      "SELECT id FROM sensor_readings WHERE farm_id=$1 AND sensor_id=$2 AND recorded_at=$3 LIMIT 1",
      [farmer.farmerId, sensorId, v.recordedAt],
    );
    if (dup) {
      return NextResponse.json(
        { ok: false, error: "A reading for this sensor and time already exists.", code: "duplicate" },
        { status: 409 },
      );
    }

    const n = v.normalized;
    const primary =
      n.moisture !== null
        ? { type: "soil", value: n.moisture, unit: "%" }
        : n.air_temperature !== null
          ? { type: "temp", value: n.air_temperature, unit: "°C" }
          : n.humidity !== null
            ? { type: "humidity", value: n.humidity, unit: "%" }
            : { type: "combined", value: null as number | null, unit: "" };

    await execute(
      `INSERT INTO sensor_readings
        (farm_id, sensor_id, sensor_type, moisture, temperature, humidity, value, unit, status,
         soil_temperature, air_temperature, water_level, rainfall, source, quality_flag, warnings, raw_payload, recorded_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17::jsonb,$18)`,
      [
        farmer.farmerId,
        sensorId,
        primary.type,
        n.moisture,
        n.air_temperature,
        n.humidity,
        primary.value,
        primary.unit,
        v.status,
        n.soil_temperature,
        n.air_temperature,
        n.water_level,
        n.rainfall,
        source,
        v.qualityFlag,
        JSON.stringify(v.warnings),
        JSON.stringify(body),
        v.recordedAt,
      ],
    );

    return NextResponse.json(
      {
        ok: v.status === "valid",
        farm_id: farmer.farmerId,
        sensor_id: sensorId,
        status: v.status,
        quality_flag: v.qualityFlag,
        recorded_at: v.recordedAt,
        normalized: n,
        readings: v.metrics,
        errors: v.errors,
        warnings: v.warnings,
      },
      { status: v.status === "valid" ? 201 : 422 },
    );
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = v instanceof Date ? v.toISOString() : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * GET /api/sensors/readings
 * Filters: sensorId, from, to (ISO dates), status (valid|invalid), quality (ok|warning|invalid),
 *          source, limit (max 500), offset, format=csv
 */
export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const conditions = ["farm_id=$1"];
    const params: Array<string | number> = [farmer.farmerId];
    const add = (sql: string, value: string | number) => {
      params.push(value);
      conditions.push(sql.replace("?", `$${params.length}`));
    };

    const sensorId = searchParams.get("sensorId");
    if (sensorId) add("sensor_id=?", sensorId);

    for (const [name, col] of [["status", "status"], ["quality", "quality_flag"], ["source", "source"]] as const) {
      const val = searchParams.get(name);
      if (val) add(`${col}=?`, val);
    }
    for (const [name, op] of [["from", ">="], ["to", "<="]] as const) {
      const val = searchParams.get(name);
      if (val) {
        const d = new Date(val);
        if (Number.isNaN(d.getTime())) {
          return NextResponse.json({ ok: false, error: `'${name}' is not a valid date` }, { status: 400 });
        }
        add(`recorded_at ${op} ?`, d.toISOString());
      }
    }

    const isCsv = searchParams.get("format") === "csv";
    const limit = Math.min(Math.max(Number(searchParams.get("limit") ?? (isCsv ? "5000" : "50")) || 50, 1), isCsv ? 5000 : 500);
    const offset = Math.max(Number(searchParams.get("offset") ?? "0") || 0, 0);
    const where = conditions.join(" AND ");

    const rows = await query(
      `SELECT * FROM sensor_readings WHERE ${where} ORDER BY recorded_at DESC LIMIT ${limit} OFFSET ${offset}`,
      params,
    );

    if (isCsv) {
      const cols = [
        "recorded_at", "sensor_id", "moisture", "soil_temperature", "air_temperature", "humidity",
        "water_level", "rainfall", "status", "quality_flag", "source",
      ];
      const csv = [cols.join(",")]
        .concat(rows.map((r) => cols.map((c) => csvCell((r as Record<string, unknown>)[c])).join(",")))
        .join("\n");
      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="bhoomi-sensor-history.csv"',
        },
      });
    }

    const totalRow = await queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM sensor_readings WHERE ${where}`,
      params,
    );
    return NextResponse.json({
      ok: true,
      readings: rows,
      count: rows.length,
      total: Number(totalRow?.count ?? 0),
      limit,
      offset,
    });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
