export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) {
      return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });
    }

    const url = new URL(req.url);
    const farmId = farmer.farmerId;
    const limit = Math.min(parseInt(url.searchParams.get("limit") || "25", 10), 100);
    const offset = Math.max(parseInt(url.searchParams.get("offset") || "0", 10), 0);
    const farmRecordId = url.searchParams.get("farmRecordId");
    const search = url.searchParams.get("search") || "";
    const status = url.searchParams.get("status") || "all";
    const dateFrom = url.searchParams.get("dateFrom") || "";
    const dateTo = url.searchParams.get("dateTo") || "";

    const conditions: string[] = ["farm_id=$1"];
    const params: (string | number)[] = [farmId];
    let idx = 2;

    if (farmRecordId && farmRecordId !== "") {
      const rid = parseInt(farmRecordId, 10);
      if (Number.isFinite(rid) && rid > 0) {
        params.push(rid);
        conditions.push(`farm_record_id=$${idx++}`);
      }
    }

    if (search) {
      params.push(`%${search}%`);
      conditions.push(`(prediction_label ILIKE $${idx} OR source ILIKE $${idx} OR crop_type ILIKE $${idx})`);
      idx++;
    }

    if (status === "irrigate") {
      conditions.push(`irrigation_needed = true`);
    } else if (status === "no_action") {
      conditions.push(`irrigation_needed = false`);
    }

    if (dateFrom) {
      params.push(dateFrom);
      conditions.push(`created_at >= $${idx}::timestamptz`);
      idx++;
    }

    if (dateTo) {
      params.push(dateTo);
      conditions.push(`created_at <= $${idx}::timestamptz`);
      idx++;
    }

    const whereSql = conditions.join(" AND ");

    const countRow = await queryOne<{ c: string }>(
      `SELECT COUNT(*)::text AS c FROM ml_prediction_history WHERE ${whereSql}`,
      params
    );
    const total = Number(countRow?.c ?? 0);

    params.push(limit);
    params.push(offset);
    const rows = await query<{
      id: number; farm_id: number; farm_record_id: number | null; crop_type: string | null;
      input_features: unknown; prediction_value: number | null; irrigation_needed: boolean | null;
      prediction_label: string | null; confidence: number | null; probabilities: unknown;
      missing_features: unknown; provisional_label: boolean; label_rule: string | null;
      note: string | null; source: string; scenario_name: string | null; created_at: string;
    }>(
      `SELECT id, farm_id, farm_record_id, crop_type, input_features, prediction_value, irrigation_needed,
              prediction_label, confidence, probabilities, missing_features, provisional_label,
              label_rule, note, source, scenario_name, created_at
       FROM ml_prediction_history
       WHERE ${whereSql}
       ORDER BY created_at DESC
       LIMIT $${idx++} OFFSET $${idx++}`,
      params
    );

    const records = rows.map((r) => ({
      id: String(r.id),
      farm_id: r.farm_id,
      farm_record_id: r.farm_record_id,
      crop_type: r.crop_type,
      input_features: typeof r.input_features === "string" ? JSON.parse(r.input_features) : (r.input_features || {}),
      prediction_value: r.prediction_value,
      irrigation_needed: r.irrigation_needed,
      prediction_label: r.prediction_label,
      confidence: r.confidence,
      probabilities: r.probabilities ? (typeof r.probabilities === "string" ? JSON.parse(r.probabilities) : r.probabilities) : null,
      missing_features: r.missing_features ? (typeof r.missing_features === "string" ? JSON.parse(r.missing_features) : r.missing_features) : null,
      provisional_label: r.provisional_label,
      label_rule: r.label_rule,
      note: r.note,
      source: r.source,
      scenario_name: r.scenario_name,
      created_at: r.created_at,
    }));

    return NextResponse.json({ ok: true, records, total, limit, offset });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01" || code === "42703") {
      return NextResponse.json({ ok: false, error: "Database needs the latest migrations. Run: npm run migrate", code: "needs_migration" }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "Failed to load prediction history." }, { status: 500 });
  }
}