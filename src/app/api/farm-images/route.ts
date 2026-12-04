export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { query, queryOne, execute } from "@/lib/db";

type FarmImageRow = {
  id: number;
  farmer_id: number;
  farm_id: number | null;
  farm_record_id: number | null;
  image_url: string;
  caption: string | null;
  taken_at: string | null;
  created_at: string;
};

export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const url = new URL(req.url);
    const farmId = url.searchParams.get("farmId");
    const farmRecordId = url.searchParams.get("farmRecordId");

    let sql = `SELECT * FROM farm_images WHERE farmer_id=$1`;
    const params: (string | number)[] = [farmer.farmerId];
    let idx = 2;

    if (farmId && farmId !== "") {
      params.push(farmId);
      sql += ` AND farm_id=$${idx++}`;
    }
    if (farmRecordId && farmRecordId !== "") {
      params.push(farmRecordId);
      sql += ` AND farm_record_id=$${idx++}`;
    }

    sql += ` ORDER BY created_at DESC`;
    const rows = await query<FarmImageRow>(sql, params);
    return NextResponse.json({ ok: true, images: rows });
  } catch (err) {
    console.error("[farm-images GET]", err);
    return NextResponse.json({ ok: false, error: "Failed to load farm images." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const imageUrl = typeof body.image_url === "string" ? body.image_url : null;
    const caption = typeof body.caption === "string" ? body.caption.slice(0, 200) : null;
    const farmId = body.farm_id != null ? Number(body.farm_id) : null;
    const farmRecordId = body.farm_record_id != null ? Number(body.farm_record_id) : null;
    const takenAt = typeof body.taken_at === "string" ? body.taken_at : null;

    if (!imageUrl) {
      return NextResponse.json({ ok: false, error: "image_url is required." }, { status: 422 });
    }

    // Validate farm belongs to farmer
    if (farmId) {
      const farm = await queryOne<{ id: number }>(
        "SELECT id FROM farms WHERE id=$1 AND farmer_id=$2",
        [farmId, farmer.farmerId],
      );
      if (!farm) return NextResponse.json({ ok: false, error: "Farm not found." }, { status: 404 });
    }

    const row = await queryOne<{ id: number }>(
      `INSERT INTO farm_images (farmer_id, farm_id, farm_record_id, image_url, caption, taken_at)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [farmer.farmerId, farmId, farmRecordId, imageUrl, caption, takenAt]
    );

    return NextResponse.json({ ok: true, id: row?.id });
  } catch (err) {
    console.error("[farm-images POST]", err);
    return NextResponse.json({ ok: false, error: "Failed to save farm image." }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ ok: false, error: "id is required." }, { status: 422 });
    }

    const imageId = Number(id);
    if (!Number.isFinite(imageId) || imageId <= 0) {
      return NextResponse.json({ ok: false, error: "Invalid id." }, { status: 422 });
    }

    const existing = await queryOne<{ id: number; farmer_id: number }>(
      "SELECT id, farmer_id FROM farm_images WHERE id=$1",
      [imageId]
    );
    if (!existing) return NextResponse.json({ ok: false, error: "Image not found." }, { status: 404 });
    if (existing.farmer_id !== farmer.farmerId) {
      return NextResponse.json({ ok: false, error: "Not authorized." }, { status: 403 });
    }

    await execute("DELETE FROM farm_images WHERE id=$1", [imageId]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[farm-images DELETE]", err);
    return NextResponse.json({ ok: false, error: "Failed to delete farm image." }, { status: 500 });
  }
}
