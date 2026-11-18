export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { execute, query, queryOne } from "@/lib/db";
import { getSessionFarmer } from "@/lib/auth";
import { isInvalidFarmRecord, resolveFarmRecordId } from "@/lib/farmRecord";

async function mustResolve(req: Request, farmerId: number, requiredForWrite = false) {
  const url = new URL(req.url);
  const raw = url.searchParams.get("farmRecordId") ?? undefined;
  const id = await resolveFarmRecordId(farmerId, raw);
  if (isInvalidFarmRecord(id)) return { error: NextResponse.json({ ok: false, error: "Invalid farm record." }, { status: 400 }) };
  if (requiredForWrite && id == null) {
    const n = await queryOne<{ c: string }>("SELECT COUNT(*)::text AS c FROM crop_history WHERE farm_id=$1", [farmerId]);
    if (Number(n?.c ?? 0) > 1) return { error: NextResponse.json({ ok: false, error: "farmRecordId is required when multiple farm records exist." }, { status: 400 }) };
  }
  return { id: id as number | null };
}

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const body = await req.json();
    const { sensors } = body;
    if (!Array.isArray(sensors)) return NextResponse.json({ ok: false, error: "sensors array required" }, { status: 400 });
    const rawId = body.farmRecordId ?? new URL(req.url).searchParams.get("farmRecordId");
    const farmRecordId = await resolveFarmRecordId(farmer.farmerId, rawId);
    if (isInvalidFarmRecord(farmRecordId)) return NextResponse.json({ ok: false, error: "Invalid farm record." }, { status: 400 });
    if (farmRecordId == null) {
      const n = await queryOne<{ c: string }>("SELECT COUNT(*)::text AS c FROM crop_history WHERE farm_id=$1", [farmer.farmerId]);
      if (Number(n?.c ?? 0) > 1) return NextResponse.json({ ok: false, error: "Select a farm record before registering sensors." }, { status: 400 });
    }

    if (farmRecordId == null) {
      await execute("DELETE FROM sensors WHERE farm_id=$1 AND farm_record_id IS NULL", [farmer.farmerId]);
    } else {
      await execute("DELETE FROM sensors WHERE farm_id=$1 AND farm_record_id=$2", [farmer.farmerId, farmRecordId]);
    }
    for (const s of sensors) {
      await execute(
        `INSERT INTO sensors (farm_id, farm_record_id, sensor_name, sensor_id, sensor_type, associated_farm, sensor_location, installation_date, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [farmer.farmerId, farmRecordId, s.sensorName, s.sensorId, s.sensorType, s.associatedFarm, s.sensorLocation, s.installationDate, s.status]
      );
    }
    return NextResponse.json({ ok: true, farmRecordId });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const resolved = await mustResolve(req, farmer.farmerId, false);
    if ("error" in resolved) return resolved.error;
    const farmRecordId = resolved.id;

    const scopeSql = farmRecordId == null ? "farm_id=$1" : "farm_id=$1 AND farm_record_id=$2";
    const scopeParams = farmRecordId == null ? [farmer.farmerId] : [farmer.farmerId, farmRecordId];
    const sensors = await query(`SELECT * FROM sensors WHERE ${scopeSql} ORDER BY id ASC`, scopeParams);
    const history = await query(
      `SELECT sensor_id,
              MIN(recorded_at) AS first_seen,
              MAX(recorded_at) AS last_seen,
              COUNT(*)::int AS reading_count
         FROM sensor_readings
        WHERE ${scopeSql}
        GROUP BY sensor_id
        ORDER BY last_seen DESC`,
      scopeParams
    ).catch(() => []);
    return NextResponse.json({ ok: true, sensors, history, farmRecordId });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
