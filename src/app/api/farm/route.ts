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

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const b = await req.json();
    if (!b.farmName) return NextResponse.json({ ok: false, error: "farmName required" }, { status: 400 });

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

    // Clear cached weather so updated farm location fetches fresh weather.
    await execute("DELETE FROM weather_forecast_cache WHERE farm_id=$1", [farmer.farmerId]).catch(() => null);
    await execute("DELETE FROM weather_records WHERE farm_id=$1", [farmer.farmerId]).catch(() => null);

    // Record or update crop history so My Farms reflects latest details.
    const locationStr = [...new Set([farmLocation, village, district, state].map((p) => p.trim()).filter(Boolean))].join(", ");
    try {
      const updated = await execute(
        `UPDATE crop_history SET farm_name=$2, crop_name=$3, planting_date=NULLIF($4,''), growth_stage=$5, soil_type=$6, location=$7
         WHERE id = (
           SELECT id FROM crop_history WHERE farm_id=$1
           ORDER BY created_at DESC, id DESC LIMIT 1
         )`,
        [farmer.farmerId, farmName, cropName, plantingDate, growthStage, soilType, locationStr]
      );
      if (!updated) {
        await execute(
          `INSERT INTO crop_history (farm_id, farm_name, crop_name, planting_date, growth_stage, soil_type, location)
           VALUES ($1,$2,$3,NULLIF($4,''),$5,$6,$7)`,
          [farmer.farmerId, farmName, cropName, plantingDate, growthStage, soilType, locationStr]
        ).catch(() => null);
      }
    } catch {
      // history table may not exist before migration; farm update still succeeds
    }

    return NextResponse.json({ ok: true, geocoded: latitude != null && longitude != null });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}

export async function GET() {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const farm = await queryOne("SELECT * FROM farms WHERE id=$1", [farmer.farmerId]);
    return NextResponse.json({ ok: true, farm: farm || null });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
