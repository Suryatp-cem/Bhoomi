export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { isInvalidFarmRecord, resolveFarmRecordId } from "@/lib/farmRecord";
import { calculateWaterRequirement } from "@/lib/waterRequirement";

type FarmProfile = {
  id: number;
  farm_name: string | null;
  farm_location: string | null;
  village: string | null;
  district: string | null;
  state: string | null;
  farm_area: string | null;
  area_unit: string | null;
  soil_type: string | null;
  crop_name: string | null;
  planting_date: string | null;
  growth_stage: string | null;
  latitude: number | null;
  longitude: number | null;
};

type CropRecord = {
  id: number;
  farm_id: number;
  farm_name: string | null;
  crop_name: string | null;
  planting_date: string | null;
  growth_stage: string | null;
  soil_type: string | null;
  location: string | null;
  farm_area: string | null;
  area_unit: string | null;
};

/**
 * GET /api/water-requirement?farmRecordId=...
 *
 * Computes a FAO-56 based water requirement estimate for the selected farm/crop record
 * using existing farm/crop/location data and external ET0/rainfall data (Open-Meteo) when available.
 * Returns an explicit unavailable/partial status with missing information when required inputs or
 * validated/configured coefficients are not available. Never fabricates quantities.
 */
export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) {
      return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });
    }

    const url = new URL(req.url);
    const farmRecordId = await resolveFarmRecordId(farmer.farmerId, url.searchParams.get("farmRecordId") ?? undefined);
    if (isInvalidFarmRecord(farmRecordId)) {
      return NextResponse.json({ ok: false, error: "Invalid farm record." }, { status: 400 });
    }

    const farm = await queryOne<FarmProfile>(
      `SELECT id, farm_name, farm_location, village, district, state, farm_area, area_unit,
              soil_type, crop_name, planting_date, growth_stage, latitude, longitude
         FROM farms WHERE id=$1`,
      [farmer.farmerId],
    );

    if (!farm) {
      return NextResponse.json({ ok: false, error: "Farm profile not found." }, { status: 404 });
    }

    let record: CropRecord | null = null;
    if (farmRecordId != null) {
      record = await queryOne<CropRecord>(
        `SELECT id, farm_id, farm_name, crop_name, planting_date, growth_stage, soil_type, location, farm_area, area_unit
           FROM crop_history WHERE id=$1 AND farm_id=$2`,
        [farmRecordId, farmer.farmerId],
      );
      if (!record) {
        return NextResponse.json({ ok: false, error: "Farm record not found." }, { status: 404 });
      }
    } else {
      // No specific/unique farm record resolved: fall back to farm profile context.
      // (Common when there are no crop_history rows yet.)
      record = null;
    }

    const profileLocationParts = [farm.farm_location, farm.village, farm.district, farm.state];
    const profileLocation = profileLocationParts.map((p) => (p ?? "").trim()).filter(Boolean).join(", ");

    // Read values from existing records: prefer selected farm/crop record, fall back to farm profile.
    const cropName = (record?.crop_name ?? farm.crop_name ?? "").trim() || null;
    const growthStage = (record?.growth_stage ?? farm.growth_stage ?? "").trim() || null;
    const soilType = (record?.soil_type ?? farm.soil_type ?? "").trim() || null;
    const farmArea = ((record?.farm_area ?? farm.farm_area) ?? "").toString().trim() || null;
    const areaUnit = ((record?.area_unit ?? farm.area_unit) ?? "").toString().trim() || null;
    const location = (record?.location ?? profileLocation).trim() || null;

    const result = await calculateWaterRequirement({
      farmRecordId,
      farmName: record?.farm_name ?? farm.farm_name ?? null,
      cropName,
      growthStage,
      soilType,
      farmArea,
      areaUnit,
      location,
      farmLatitude: farm.latitude ?? null,
      farmLongitude: farm.longitude ?? null,
      farmLocationParts: profileLocationParts,
    });

    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ ok: false, error: "Unexpected server error while calculating water requirement." }, { status: 500 });
  }
}
