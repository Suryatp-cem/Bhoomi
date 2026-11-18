export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { query } from "@/lib/db";

type Row = {
  id: string | number;
  farm_id: number;
  farm_record_id: number | null;
  crop_type: string | null;
  input_features: Record<string, unknown> | null;
  prediction_value: number | null;
  irrigation_needed: boolean | null;
  prediction_label: string | null;
  confidence: number | null;
  probabilities: Record<string, number> | null;
  missing_features: string[] | null;
  provisional_label: boolean;
  label_rule: string | null;
  note: string | null;
  source: string | null;
  scenario_name: string | null;
  created_at: string;
};

export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const url = new URL(req.url);
    const farmRecordIdParam = url.searchParams.get("farmRecordId");
    const limitParam = Number(url.searchParams.get("limit") || "50");
    const limit = Number.isFinite(limitParam) ? Math.min(200, Math.max(1, Math.floor(limitParam))) : 50;
    const farmRecordId = farmRecordIdParam && farmRecordIdParam !== "" ? Number(farmRecordIdParam) : null;

    let rows: Row[];
    if (farmRecordId != null && Number.isFinite(farmRecordId)) {
      rows = await query<Row>(
        `SELECT id, farm_id, farm_record_id, crop_type, input_features, prediction_value, irrigation_needed,
                prediction_label, confidence, probabilities, missing_features, provisional_label, label_rule, note, source, scenario_name, created_at
           FROM ml_prediction_history
          WHERE farm_id=$1 AND farm_record_id=$2
          ORDER BY created_at DESC
          LIMIT $3`,
        [farmer.farmerId, farmRecordId, limit],
      );
    } else {
      rows = await query<Row>(
        `SELECT id, farm_id, farm_record_id, crop_type, input_features, prediction_value, irrigation_needed,
                prediction_label, confidence, probabilities, missing_features, provisional_label, label_rule, note, source, scenario_name, created_at
           FROM ml_prediction_history
          WHERE farm_id=$1
          ORDER BY created_at DESC
          LIMIT $2`,
        [farmer.farmerId, limit],
      );
    }

    return NextResponse.json({
      ok: true,
      predictions: rows.map((r) => ({
        id: String(r.id),
        farmId: r.farm_id,
        farmRecordId: r.farm_record_id,
        cropType: r.crop_type,
        inputFeatures: r.input_features || {},
        prediction: {
          value: r.prediction_value,
          irrigation_needed: r.irrigation_needed,
          label: r.prediction_label,
        },
        confidence: r.confidence,
        probabilities: r.probabilities,
        missingFeatures: Array.isArray(r.missing_features) ? r.missing_features : [],
        provisional_label: !!r.provisional_label,
        label_rule: r.label_rule,
        note: r.note,
        source: r.source,
        scenarioName: r.scenario_name,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01" || code === "42703") {
      return NextResponse.json({ ok: true, predictions: [], needsMigration: true, error: "Prediction history table is not available. Run migrations." });
    }
    return NextResponse.json({ ok: false, error: "Failed to load prediction history." }, { status: 500 });
  }
}
