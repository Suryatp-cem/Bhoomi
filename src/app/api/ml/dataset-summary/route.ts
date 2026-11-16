export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { query, queryOne } from "@/lib/db";
import { getSessionFarmer } from "@/lib/auth";

/** GET /api/ml/dataset-summary: what is available for training the irrigation model. */
export async function GET() {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const datasets = await query<{
      id: number; name: string; source: string; is_synthetic: boolean; imported_at: string; rows: string;
      train: string; validation: string; test: string; labelled: string; needed: string; rejected_rows: number;
    }>(
      `SELECT d.id, d.name, d.source, d.is_synthetic, d.imported_at, d.rejected_rows,
              COUNT(t.id)::text AS rows,
              COUNT(t.id) FILTER (WHERE t.split='train')::text AS train,
              COUNT(t.id) FILTER (WHERE t.split='validation')::text AS validation,
              COUNT(t.id) FILTER (WHERE t.split='test')::text AS test,
              COUNT(t.irrigation_needed)::text AS labelled,
              COUNT(t.id) FILTER (WHERE t.irrigation_needed IS TRUE)::text AS needed
         FROM ml_datasets d LEFT JOIN ml_training_data t ON t.dataset_id = d.id
        GROUP BY d.id ORDER BY d.imported_at DESC`,
    );
    const own = await queryOne<{ rows: string; days: string }>(
      `SELECT COUNT(*)::text AS rows, COUNT(DISTINCT observed_at::date)::text AS days
         FROM ml_features_bhoomi WHERE farm_id=$1`,
      [farmer.farmerId],
    );

    return NextResponse.json({
      ok: true,
      migrated: true,
      datasets: datasets.map((d) => ({
        id: d.id,
        name: d.name,
        source: d.source,
        isSynthetic: d.is_synthetic,
        importedAt: new Date(d.imported_at).toISOString(),
        rows: Number(d.rows),
        train: Number(d.train),
        validation: Number(d.validation),
        test: Number(d.test),
        labelled: Number(d.labelled),
        irrigationNeeded: Number(d.needed),
        rejectedRows: d.rejected_rows,
      })),
      bhoomi: { usableRows: Number(own?.rows ?? 0), days: Number(own?.days ?? 0) },
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01") return NextResponse.json({ ok: true, migrated: false, datasets: [], bhoomi: { usableRows: 0, days: 0 } });
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
