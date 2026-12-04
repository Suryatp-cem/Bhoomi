export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { geocodeLocation } from "@/lib/weather";
import { convertAreaToSqm } from "@/lib/waterRequirementParams";

type WeatherRow = {
  rainfall_mm: number | null;
  temperature: number | null;
  humidity: number | null;
  pressure: number | null;
  wind_speed: number | null;
  recorded_at: string | null;
  city: string | null;
};
type IrrigationEvent = {
  started_at: string | null;
  water_volume_mm: number | null;
  duration_min: number | null;
};
type FarmRecord = {
  id: number;
  farm_id: number;
  farm_name: string | null;
  crop_name: string | null;
  location: string | null;
  planting_date: string | null;
  growth_stage: string | null;
  soil_type: string | null;
  farm_area: string | null;
  area_unit: string | null;
  soil_water_mm_per_m: number | null;
  root_depth_m: number | null;
  depletion_fraction: number | null;
  irrigation_efficiency: number | null;
};
type FarmProfile = {
  id: number;
  farm_name: string | null;
  farm_location: string | null;
  village: string | null;
  district: string | null;
  state: string | null;
  latitude: number | null;
  longitude: number | null;
  farm_area: string | null;
  area_unit: string | null;
};

const ML_SERVICE_URL = (process.env.ML_SERVICE_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

function scope(farmId: number, farmRecordId: number | null) {
  return farmRecordId == null
    ? { sql: "farm_id=$1 AND farm_record_id IS NULL", params: [farmId] as (number)[] }
    : { sql: "farm_id=$1 AND farm_record_id=$2", params: [farmId, farmRecordId] as (number)[] };
}

async function latestMetric(farmId: number, farmRecordId: number | null, expr: string): Promise<number | null> {
  const s = scope(farmId, farmRecordId);
  const row = await queryOne<{ v: number | null }>(
    `SELECT ${expr} AS v
       FROM sensor_readings
      WHERE ${s.sql} AND status='valid' AND ${expr} IS NOT NULL
      ORDER BY recorded_at DESC
      LIMIT 1`,
    s.params,
  );
  return row?.v == null ? null : Number(row.v);
}

function uniq(parts: Array<string | null | undefined>) {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of parts) {
    const t = String(p ?? "").trim();
    if (!t) continue;
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out;
}

function buildGeocodeQueries(location: string): string[] {
  const parts = uniq(location.split(","));
  if (parts.length === 0) return [];
  const loc = parts[0];
  const district = parts[1] || "";
  const state = parts[2] || "";
  const queries: string[] = [];
  const seen = new Set<string>();
  const push = (q: string) => {
    const clean = q.replace(/\s*,\s*/g, ", ").replace(/^(, )+|(, )+$/g, "").trim();
    const k = clean.toLowerCase();
    if (clean && !seen.has(k)) { seen.add(k); queries.push(clean); }
  };
  push([...parts, "India"].join(", "));
  push([loc, district, state, "India"].filter(Boolean).join(", "));
  push([loc, district, "India"].filter(Boolean).join(", "));
  push([loc, state, "India"].filter(Boolean).join(", "));
  push([district, state, "India"].filter(Boolean).join(", "));
  push([loc, "India"].filter(Boolean).join(", "));
  push(parts.join(", "));
  return queries;
}

async function resolveCoordinates(farm: FarmProfile, recordLocation: string | null) {
  if (farm.latitude != null && farm.longitude != null && Number.isFinite(farm.latitude) && Number.isFinite(farm.longitude)) {
    return { lat: Number(farm.latitude), lon: Number(farm.longitude), source: "farm_profile", label: "Stored farm profile coordinates" as string | undefined };
  }
  const candidates = [recordLocation, [farm.farm_location, farm.village, farm.district, farm.state].filter(Boolean).join(", ")].filter((s): s is string => !!s && s.trim().length > 0);
  for (const loc of candidates) {
    for (const q of buildGeocodeQueries(loc)) {
      try {
        const geo = await geocodeLocation(q);
        if (geo) {
          return { lat: geo.lat, lon: geo.lon, source: "geocoded_location", label: [geo.name, geo.state, geo.country].filter(Boolean).join(", ") || loc };
        }
      } catch {
        // geocoding unavailable/failed; try next
      }
    }
  }
  return null;
}

async function fetchEt0AndRain(lat: number, lon: number): Promise<{ et0Mm: number; precipitationMm: number | null; date: string; source: string; sourceUrl?: string } | null> {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", String(lat));
  url.searchParams.set("longitude", String(lon));
  url.searchParams.set("daily", "et0_fao_evapotranspiration,precipitation_sum");
  url.searchParams.set("timezone", "auto");
  url.searchParams.set("forecast_days", "1");
  url.searchParams.set("past_days", "1");

  let res: Response;
  try {
    res = await fetch(url.toString(), { cache: "no-store" });
  } catch {
    return null;
  }
  if (!res.ok) return null;
  let json: unknown = null;
  try { json = await res.json(); } catch { return null; }
  const daily = (json as { daily?: { time?: string[]; et0_fao_evapotranspiration?: Array<number | null>; precipitation_sum?: Array<number | null> } } | null)?.daily;
  const times = daily?.time;
  const et0s = daily?.et0_fao_evapotranspiration;
  const precs = daily?.precipitation_sum;
  if (!Array.isArray(times) || !Array.isArray(et0s) || times.length === 0) return null;
  let idx = -1;
  for (let i = times.length - 1; i >= 0; i--) {
    const v = et0s[i];
    if (typeof v === "number" && Number.isFinite(v)) { idx = i; break; }
  }
  if (idx < 0) return null;
  const pRaw = Array.isArray(precs) ? precs[idx] : null;
  const precipitationMm = typeof pRaw === "number" && Number.isFinite(pRaw) ? pRaw : null;
  return {
    et0Mm: et0s[idx] as number,
    precipitationMm,
    date: String(times[idx] ?? ""),
    source: "Open-Meteo Weather API (daily et0_fao_evapotranspiration, precipitation_sum)",
    sourceUrl: "https://open-meteo.com/en/docs",
  };
}

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) {
      return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });
    }
    const farmId = farmer.farmerId;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const rawFr = body?.farmRecordId;
    let resolvedRecordId: number | null = null;
    if (rawFr != null && rawFr !== "") {
      const id = Number(rawFr);
      if (!Number.isFinite(id) || id <= 0) {
        return NextResponse.json({ ok: false, error: "Invalid farm record." }, { status: 400 });
      }
      const rec = await queryOne<{ id: number }>(
        "SELECT id FROM crop_history WHERE id=$1 AND farm_id=$2",
        [id, farmId]
      );
      if (!rec) {
        return NextResponse.json({ ok: false, error: "Invalid farm record." }, { status: 400 });
      }
      resolvedRecordId = rec.id;
    }

    const farm = await queryOne<FarmProfile>(
      `SELECT id, farm_name, farm_location, village, district, state, latitude, longitude, farm_area, area_unit
         FROM farms WHERE id=$1`,
      [farmId]
    );
    if (!farm) {
      return NextResponse.json({ ok: false, error: "Farm profile not found." }, { status: 404 });
    }

    let record: FarmRecord | null = null;
    if (resolvedRecordId != null) {
      record = await queryOne<FarmRecord>(
        `SELECT id, farm_id, farm_name, crop_name, location, planting_date, growth_stage, soil_type, farm_area, area_unit,
                soil_water_mm_per_m, root_depth_m, depletion_fraction, irrigation_efficiency
           FROM crop_history WHERE id=$1 AND farm_id=$2`,
        [resolvedRecordId, farmId]
      );
      if (!record) {
        return NextResponse.json({ ok: false, error: "Farm record not found." }, { status: 404 });
      }
    }

    const cropName = (record?.crop_name ?? "").trim() || null;
    const growthStage = (record?.growth_stage ?? "").trim() || null;
    const soilType = (record?.soil_type ?? "").trim() || null;
    const farmArea = ((record?.farm_area ?? farm.farm_area) ?? "").toString().trim() || null;
    const areaUnit = ((record?.area_unit ?? farm.area_unit) ?? "").toString().trim() || null;
    const location = (record?.location ?? [farm.farm_location, farm.village, farm.district, farm.state].filter(Boolean).join(", ")).trim() || null;

    const s = scope(farmId, resolvedRecordId);
    const [weather, soilMoisture, irrigationEvent] = await Promise.all([
      queryOne<WeatherRow>(
        `SELECT rainfall_mm, temperature, humidity, pressure, wind_speed, recorded_at, city
           FROM weather_records
          WHERE ${s.sql} AND city IS NOT NULL
          ORDER BY recorded_at DESC
          LIMIT 1`,
        s.params,
      ).catch(() => null),
      latestMetric(farmId, resolvedRecordId, "moisture"),
      queryOne<IrrigationEvent>(
        `SELECT started_at, water_volume_mm, duration_min
           FROM irrigation_events
          WHERE farm_id=$1
          ORDER BY started_at DESC
          LIMIT 1`,
        [farmId],
      ),
    ]);

    // Resolve coordinates and retrieve ET0/rainfall from Open-Meteo (existing weather integration)
    const coords = await resolveCoordinates(farm, record?.location ?? null);
    let et0: { et0Mm: number; precipitationMm: number | null; date: string; source: string; sourceUrl?: string } | null = null;
    if (coords) {
      et0 = await fetchEt0AndRain(coords.lat, coords.lon);
    }

    // Prefer stored weather_records rainfall when available; fall back to Open-Meteo precipitation (transparently sourced)
    let rainfallMm: number | null = null;
    let rainfallSource: string | null = null;
    if (weather?.rainfall_mm != null && Number.isFinite(Number(weather.rainfall_mm))) {
      rainfallMm = Number(weather.rainfall_mm);
      rainfallSource = `weather_records.rainfall_mm (latest${weather.recorded_at ? `, ${weather.recorded_at}` : ""})`;
    } else if (et0?.precipitationMm != null) {
      rainfallMm = et0.precipitationMm;
      rainfallSource = "Open-Meteo daily precipitation_sum (retrieved with ET0)";
    }

    // Area conversion
    let areaSqm: number | null = null;
    if (farmArea && areaUnit) {
      const conv = convertAreaToSqm(farmArea, areaUnit);
      if (conv.sqm != null) areaSqm = conv.sqm;
    }

    // Saved per-farm-record agronomic settings (user-configured; never invented)
    const savedSoilWater = record?.soil_water_mm_per_m ?? null;
    const savedRootDepth = record?.root_depth_m ?? null;
    const savedDepletion = record?.depletion_fraction ?? null;
    const savedEfficiency = record?.irrigation_efficiency ?? null;

    const payload: Record<string, unknown> = {
      farm_record_id: resolvedRecordId,
      farm_name: record?.farm_name ?? farm.farm_name ?? null,
      crop_name: cropName,
      growth_stage: growthStage,
      soil_type: soilType,
      farm_area: farmArea,
      area_unit: areaUnit,
      area_sqm: areaSqm,
      area_source: areaSqm != null ? "Converted from farm record area" : null,
      location: location,
      latitude: coords ? coords.lat : null,
      longitude: coords ? coords.lon : null,
      coordinates_source: coords ? coords.source : null,
      coordinates_label: coords ? coords.label : null,
      et0_mm: et0 ? et0.et0Mm : null,
      et0_date: et0 ? et0.date : null,
      et0_source: et0 ? et0.source : null,
      rainfall_mm: rainfallMm,
      rainfall_source: rainfallSource,
      soil_moisture_pct: soilMoisture,
      soil_water_mm_per_m: savedSoilWater,
      root_depth_m: savedRootDepth,
      depletion_fraction: savedDepletion,
      previous_irrigation_mm: irrigationEvent?.water_volume_mm ?? null,
      previous_irrigation_source: irrigationEvent?.started_at ? `irrigation_events.started_at=${irrigationEvent.started_at}` : null,
    };

    if (savedEfficiency != null && Number.isFinite(savedEfficiency)) {
      payload.irrigation_efficiency = savedEfficiency;
      payload.irrigation_efficiency_method = "User-configured for farm record";
      payload.irrigation_efficiency_source = "Saved agronomic settings (crop_history)";
    }

    // Call FastAPI agronomic decision service.
    type AgronomicResponse = Record<string, unknown>;
    let agronomic: AgronomicResponse | null = null;
    let agronomicError: string | null = null;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      const mlRes = await fetch(`${ML_SERVICE_URL}/agronomic/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        cache: "no-store",
        signal: controller.signal,
      });
      clearTimeout(timeout);
      const mlJson = await mlRes.json().catch(() => ({} as Record<string, unknown>));
      if (!mlRes.ok || !mlJson?.ok) {
        agronomicError =
          typeof mlJson?.detail === "string" ? mlJson.detail :
          typeof mlJson?.error === "string" ? mlJson.error :
          "Agronomic decision request failed.";
      } else {
        agronomic = mlJson;
      }
    } catch (e) {
      agronomicError =
        e instanceof Error && e.name === "AbortError"
          ? "Agronomic decision service timed out."
          : "Could not reach agronomic decision service. Ensure the ML service is running.";
    }

    const response = {
      ok: agronomic != null,
      decision: agronomic?.decision ?? null,
      status: agronomic?.status ?? (agronomicError ? "error" : "insufficient_data"),
      explanation: agronomic?.explanation ?? (agronomicError ? agronomicError : "Agronomic decision could not be computed from available data."),
      provisional: agronomic?.provisional ?? false,
      inputs: {
        ...((agronomic?.inputs as Record<string, unknown>) ?? {}),
        crop_name: cropName,
        growth_stage: growthStage,
        soil_type: soilType,
        farm_area: farmArea,
        area_unit: areaUnit,
        location: location,
        coordinates: coords ? { lat: coords.lat, lon: coords.lon, source: coords.source, label: coords.label } : null,
      },
      calculation: {
        ...((agronomic?.calculation as Record<string, unknown>) ?? {}),
        et0: et0 ? { et0Mm: et0.et0Mm, date: et0.date, source: et0.source, sourceUrl: et0.sourceUrl, validation_status: "reference_unvalidated" } : (agronomic?.calculation as Record<string, unknown> | null)?.et0 ?? null,
        rainfall_mm: rainfallMm,
        rainfall_source: rainfallSource,
        soil_moisture_pct: soilMoisture,
        soil_moisture_source: soilMoisture != null ? "sensor_readings.moisture (latest valid)" : null,
        previous_irrigation_mm: irrigationEvent?.water_volume_mm ?? null,
        previous_irrigation_source: irrigationEvent?.started_at ? `irrigation_events.started_at=${irrigationEvent.started_at}` : null,
        area_sqm: areaSqm,
      },
      settings: {
        soil_water_mm_per_m: savedSoilWater,
        root_depth_m: savedRootDepth,
        depletion_fraction: savedDepletion,
        irrigation_efficiency: savedEfficiency,
        source: "Saved for selected farm record (crop_history); configure if missing.",
      },
      missing: agronomic?.missing ?? [],
      assumptions: agronomic?.assumptions ?? [],
      notes: agronomic?.notes ?? [],
      computed_at: agronomic?.computed_at ?? new Date().toISOString(),
      farmRecordId: resolvedRecordId,
      error: agronomicError,
    };

    // Add actionable guidance for missing configured params
    const missingArr = Array.isArray(response.missing) ? response.missing as Array<{ field: string; reason: string }> : [];
    const guidance: string[] = [];
    if (missingArr.some(m => m.field === "soil_parameters" || m.field === "allowable_depletion")) {
      guidance.push("Configure soil water-holding capacity (TAW, mm/m), root depth (m), and allowable depletion fraction (p) in Agronomic Settings for this farm record, then recalculate.");
    }
    if (missingArr.some(m => m.field === "soil_moisture")) {
      guidance.push("Provide a valid soil moisture reading from sensors for this farm record to enable soil water balance.");
    }
    if (missingArr.some(m => m.field === "et0")) {
      guidance.push("Ensure farm location/coordinates can be resolved and weather integration (Open-Meteo) is reachable to retrieve ET0.");
    }
    if (missingArr.some(m => m.field === "rainfall")) {
      guidance.push("Ensure rainfall data is available from weather records or Open-Meteo for the farm location.");
    }
    if (missingArr.some(m => m.field === "kc")) {
      guidance.push("Ensure the farm record has a supported crop name and growth stage so a configured Kc value can be selected.");
    }
    if (guidance.length) (response as Record<string, unknown>).configuration_guidance = guidance;

    return NextResponse.json(response);
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01" || code === "42703") {
      return NextResponse.json({ ok: false, error: "Database needs the latest migrations. Run: npm run migrate", code: "needs_migration" }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "Unexpected error while computing agronomic decision." }, { status: 500 });
  }
}
