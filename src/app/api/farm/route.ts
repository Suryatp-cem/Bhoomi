export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { queryOne, execute } from "@/lib/db";
import { getSessionFarmer } from "@/lib/auth";
import { geocodeLocation, isWeatherConfigured } from "@/lib/weather";

function parseCoord(v: unknown): number | null {
  if (v === "" || v == null) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function norm(v: unknown): string { return String(v ?? "").trim().toLowerCase(); }

function parsePositiveInt(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v));
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const b = await req.json();
    if (!b.farmName) return NextResponse.json({ ok: false, error: "farmName required" }, { status: 400 });
    const farmRecordId = parsePositiveInt(b.farmRecordId);

    const existing = await queryOne<Record<string, unknown>>("SELECT * FROM farms WHERE id=$1", [farmer.farmerId]).catch(() => null);

    const farmName = String(b.farmName || "");
    const farmLocation = String(b.farmLocation || "");
    const village = String(b.village || "");
    const district = String(b.district || "");
    const state = String(b.state || "");
    const farmArea = String(b.farmArea || "");
    const areaUnit = String(b.areaUnit || "acres");
    const soilType = String(b.soilType || "");
    const cropName = String(b.cropName || "");
    const plantingDate = String(b.plantingDate || "");
    const growthStage = String(b.growthStage || "");

    let latitude = parseCoord(b.latitude);
    let longitude = parseCoord(b.longitude);
    if (!(latitude != null && longitude != null && latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180)) {
      latitude = null;
      longitude = null;
    }

    // If coordinates not provided, try geocoding from updated location so weather works immediately.
    if (latitude == null && longitude == null && isWeatherConfigured()) {
      const raw = [farmLocation, village, district, state].map((p) => p.trim()).filter(Boolean);
      const parts: string[] = [];
      const sp = new Set<string>();
      for (const p of raw) { const k = p.toLowerCase(); if (!sp.has(k)) { sp.add(k); parts.push(p); } }
      const loc = parts[0] || farmLocation.trim();
      const queries = [
        [...parts, "India"].join(", "),
        [loc, district, state, "India"].filter(Boolean).join(", "),
        [loc, district, "India"].filter(Boolean).join(", "),
        [district, state, "India"].filter(Boolean).join(", "),
        [loc, state, "India"].filter(Boolean).join(", "),
        [loc, "India"].filter(Boolean).join(", "),
        [district, "India"].filter(Boolean).join(", "),
      ].filter((q, i, a) => q && q !== "India" && a.indexOf(q) === i);
      for (const q of queries) {
        try {
          const geo = await geocodeLocation(q);
          if (geo) { latitude = geo.lat; longitude = geo.lon; break; }
        } catch {
          // ignore geocoding failure; farm save should still succeed
        }
      }
    }

    await execute(
      `UPDATE farms SET farm_name=$1, farm_location=$2, village=$3, district=$4, state=$5,
        farm_area=$6, area_unit=$7, soil_type=$8, crop_name=$9, planting_date=$10, growth_stage=$11,
        latitude=$12, longitude=$13
       WHERE id=$14`,
      [farmName, farmLocation, village, district, state, farmArea, areaUnit, soilType, cropName, plantingDate, growthStage, latitude, longitude, farmer.farmerId]
    );

    // Clear only the profile-level (legacy) weather cache so updated farm location
    // fetches fresh weather; per-farm-record weather stays scoped to its record.
    await execute("DELETE FROM weather_forecast_cache WHERE farm_id=$1 AND farm_record_id IS NULL", [farmer.farmerId]).catch(() => null);
    await execute("DELETE FROM weather_records WHERE farm_id=$1 AND farm_record_id IS NULL", [farmer.farmerId]).catch(() => null);

    const locationStr = [...new Set([farmLocation, village, district, state].map((p) => p.trim()).filter(Boolean))].join(", ");
    try {
      if (farmRecordId != null) {
        // Update the specific selected farm/crop record (per-record area/crop details used by water requirement, etc.)
        const owned = await queryOne<{ id: number }>(
          "SELECT id FROM crop_history WHERE id=$1 AND farm_id=$2",
          [farmRecordId, farmer.farmerId]
        ).catch(() => null);
        if (owned) {
          await execute(
            `UPDATE crop_history
                SET farm_name=$2, crop_name=$3, planting_date=NULLIF($4,''), growth_stage=$5, soil_type=$6, farm_area=$7, area_unit=$8, location=$9
              WHERE id=$1 AND farm_id=$10`,
            [farmRecordId, farmName, cropName, plantingDate, growthStage, soilType, farmArea, areaUnit, locationStr, farmer.farmerId]
          ).catch(() => null);
        }
      } else {
        // Preserve farm/crop history: append a record when crop/planting/farm details meaningfully change; update only if latest is the same crop+planting snapshot.
        const latest = await queryOne<Record<string, unknown>>(
          `SELECT id, farm_name, crop_name, planting_date, growth_stage, soil_type, location
             FROM crop_history WHERE farm_id=$1 ORDER BY created_at DESC, id DESC LIMIT 1`,
          [farmer.farmerId]
        ).catch(() => null);
        const sameCropPlanting = latest
          && norm(latest.crop_name) === norm(cropName)
          && norm(latest.planting_date) === norm(plantingDate)
          && norm(latest.farm_name) === norm(farmName);
        const hasHistoryData = !!(cropName || farmName || plantingDate || soilType || locationStr || growthStage);
        if (hasHistoryData) {
          if (sameCropPlanting) {
            await execute(
              `UPDATE crop_history SET farm_name=$2, crop_name=$3, planting_date=NULLIF($4,''), growth_stage=$5, soil_type=$6, farm_area=$7, area_unit=$8, location=$9
               WHERE id=$1`,
              [latest!.id, farmName, cropName, plantingDate, growthStage, soilType, farmArea, areaUnit, locationStr]
            ).catch(() => null);
          } else {
            await execute(
              `INSERT INTO crop_history (farm_id, farm_name, crop_name, planting_date, growth_stage, soil_type, farm_area, area_unit, location)
               VALUES ($1,$2,$3,NULLIF($4,''),$5,$6,$7,$8,$9)`,
              [farmer.farmerId, farmName, cropName, plantingDate, growthStage, soilType, farmArea, areaUnit, locationStr]
            ).catch(() => null);
          }
        } else if (latest) {
          await execute(
            `UPDATE crop_history SET farm_name=$2, farm_area=$3, area_unit=$4, location=$5 WHERE id=$1`,
            [latest.id, farmName, farmArea, areaUnit, locationStr]
          ).catch(() => null);
        }
      }
    } catch {
      // history table may not exist before migration; farm update still succeeds
    }

    const locationChanged = existing && (
      norm(existing.farm_location) !== norm(farmLocation) ||
      norm(existing.village) !== norm(village) ||
      norm(existing.district) !== norm(district) ||
      norm(existing.state) !== norm(state)
    );

    return NextResponse.json({ ok: true, geocoded: latitude != null && longitude != null, locationChanged: !!locationChanged, farmRecordId: farmRecordId ?? null });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const farm = await queryOne<Record<string, unknown>>("SELECT * FROM farms WHERE id=$1", [farmer.farmerId]);
    if (!farm) return NextResponse.json({ ok: true, farm: null });

    const url = new URL(req.url);
    const recordId = parsePositiveInt(url.searchParams.get("farmRecordId"));
    if (recordId != null) {
      const rec = await queryOne<Record<string, unknown>>(
        `SELECT id, farm_id, farm_name, crop_name, planting_date, harvest_date, growth_stage, soil_type, farm_area, area_unit, location
           FROM crop_history WHERE id=$1 AND farm_id=$2`,
        [recordId, farmer.farmerId]
      ).catch(() => null);
      if (rec) {
        // Return profile (location/coords defaults) merged with the selected record's per-record fields for editing.
        const merged = {
          ...farm,
          farm_record_id: rec.id,
          farm_name: rec.farm_name ?? farm.farm_name,
          crop_name: rec.crop_name ?? farm.crop_name,
          planting_date: rec.planting_date ?? farm.planting_date,
          growth_stage: rec.growth_stage ?? farm.growth_stage,
          soil_type: rec.soil_type ?? farm.soil_type,
          farm_area: rec.farm_area ?? farm.farm_area,
          area_unit: rec.area_unit ?? farm.area_unit,
        };
        return NextResponse.json({ ok: true, farm: merged, farmRecordId: rec.id });
      }
    }

    return NextResponse.json({ ok: true, farm });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
