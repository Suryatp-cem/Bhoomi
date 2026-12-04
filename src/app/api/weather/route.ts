export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { execute, queryOne } from "@/lib/db";
import {
  getCurrentWeather,
  getWeatherForecast,
  geocodeLocation,
  isWeatherConfigured,
  WeatherApiError,
  type WeatherData,
} from "@/lib/weather";
import { getSessionFarmer } from "@/lib/auth";
import { isInvalidFarmRecord, resolveFarmRecordId } from "@/lib/farmRecord";

type FarmRow = {
  id: number;
  farm_location: string | null;
  village: string | null;
  district: string | null;
  state: string | null;
  latitude: number | null;
  longitude: number | null;
};

function isValidCoord(lat: unknown, lon: unknown): boolean {
  return typeof lat === "number" && typeof lon === "number" && Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}

function buildLocationQueries(farm: FarmRow): string[] {
  const raw = [farm.farm_location, farm.village, farm.district, farm.state].map((p) => (p ?? "").trim()).filter(Boolean);
  const parts: string[] = [];
  const seenPart = new Set<string>();
  for (const p of raw) {
    const k = p.toLowerCase();
    if (!seenPart.has(k)) { seenPart.add(k); parts.push(p); }
  }
  const loc = parts[0];
  const district = farm.district?.trim() || "";
  const state = farm.state?.trim() || "";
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
  push([district, state, "India"].filter(Boolean).join(", "));
  push([loc, state, "India"].filter(Boolean).join(", "));
  push([loc, "India"].filter(Boolean).join(", "));
  push([district, "India"].filter(Boolean).join(", "));
  push([state, "India"].filter(Boolean).join(", "));
  return queries;
}

function buildQueriesFromString(location: string): string[] {
  const raw = location.split(",").map((p) => p.trim()).filter(Boolean);
  const parts: string[] = [];
  const seenPart = new Set<string>();
  for (const p of raw) { const k = p.toLowerCase(); if (!seenPart.has(k)) { seenPart.add(k); parts.push(p); } }
  if (parts.length === 0) return [];
  const loc = parts[0];
  const district = parts[1] || "";
  const state = parts[2] || "";
  const queries: string[] = [];
  const seen = new Set<string>();
  const push = (q: string) => { const clean = q.replace(/\s*,\s*/g, ", ").replace(/^(, )+|(, )+$/g, "").trim(); const k = clean.toLowerCase(); if (clean && !seen.has(k)) { seen.add(k); queries.push(clean); } };
  push([...parts, "India"].join(", "));
  push([loc, district, state, "India"].filter(Boolean).join(", "));
  push([loc, district, "India"].filter(Boolean).join(", "));
  push([loc, state, "India"].filter(Boolean).join(", "));
  push([district, state, "India"].filter(Boolean).join(", "));
  push([loc, "India"].filter(Boolean).join(", "));
  push([district, "India"].filter(Boolean).join(", "));
  push(parts.join(", "));
  return queries;
}

async function resolveFarmCoordinates(farm: FarmRow): Promise<{ lat: number; lon: number; source: "stored" | "geocoded"; geocodedName?: string }> {
  if (isValidCoord(farm.latitude, farm.longitude)) {
    return { lat: farm.latitude as number, lon: farm.longitude as number, source: "stored" };
  }
  const queries = buildLocationQueries(farm);
  if (queries.length === 0) {
    throw new WeatherApiError(
      "Farm location is not set. Update farm details with location (village/district/state) to fetch weather.",
      400,
      "upstream",
    );
  }
  for (const q of queries) {
    const geo = await geocodeLocation(q);
    if (geo) {
      await execute("UPDATE farms SET latitude=$1, longitude=$2 WHERE id=$3", [geo.lat, geo.lon, farm.id]);
      return { lat: geo.lat, lon: geo.lon, source: "geocoded", geocodedName: [geo.name, geo.state, geo.country].filter(Boolean).join(", ") };
    }
  }
  throw new WeatherApiError(
    "Could not determine coordinates for the registered farm location. Please update farm location details.",
    404,
    "upstream",
  );
}

const CACHE_MINUTES = 30;
const MIN_REFRESH_MINUTES = 2;

type StoredWeather = { payload: WeatherData; recorded_at: string };

function scopeSql(farmRecordId: number | null) {
  return farmRecordId == null ? "farm_id=$1 AND farm_record_id IS NULL" : "farm_id=$1 AND farm_record_id=$2";
}
function scopeParams(farmId: number, farmRecordId: number | null) {
  return farmRecordId == null ? [farmId] : [farmId, farmRecordId];
}

async function latestStoredWeather(farmId: number, farmRecordId: number | null): Promise<{ weather: WeatherData; savedAt: Date } | null> {
  const row = await queryOne<StoredWeather>(
    `SELECT payload, recorded_at FROM weather_records WHERE ${scopeSql(farmRecordId)} AND city IS NOT NULL AND payload IS NOT NULL ORDER BY recorded_at DESC LIMIT 1`,
    scopeParams(farmId, farmRecordId),
  ).catch(() => null);
  if (!row || !row.payload) return null;
  return { weather: row.payload, savedAt: new Date(row.recorded_at) };
}

async function storedForecast(farmId: number, farmRecordId: number | null): Promise<{ payload: unknown; savedAt: Date } | null> {
  const row = await queryOne<{ payload: unknown; fetched_at: string }>(
    `SELECT payload, fetched_at FROM weather_forecast_cache WHERE ${scopeSql(farmRecordId)}`,
    scopeParams(farmId, farmRecordId),
  ).catch(() => null);
  return row ? { payload: row.payload, savedAt: new Date(row.fetched_at) } : null;
}

async function storeForecast(farmId: number, farmRecordId: number | null, forecast: unknown) {
  try {
    if (farmRecordId == null) {
      await execute(
        `INSERT INTO weather_forecast_cache (farm_id, farm_record_id, fetched_at, payload) VALUES ($1, NULL, NOW(), $2::jsonb)
         ON CONFLICT (farm_id) WHERE farm_record_id IS NULL DO UPDATE SET fetched_at = NOW(), payload = EXCLUDED.payload`,
        [farmId, JSON.stringify(forecast)],
      );
    } else {
      await execute(
        `INSERT INTO weather_forecast_cache (farm_id, farm_record_id, fetched_at, payload) VALUES ($1, $2, NOW(), $3::jsonb)
         ON CONFLICT (farm_id, farm_record_id) WHERE farm_record_id IS NOT NULL DO UPDATE SET fetched_at = NOW(), payload = EXCLUDED.payload`,
        [farmId, farmRecordId, JSON.stringify(forecast)],
      );
    }
  } catch {
    // ignore store failure
  }
}

async function storeWeatherRecord(farmId: number, farmRecordId: number | null, weather: WeatherData) {
  try {
    await execute(
      `INSERT INTO weather_records
        (farm_id, farm_record_id, latitude, longitude, city, country, temperature, feels_like, humidity, pressure, wind_speed, description, icon, payload, rainfall_mm, provider, recorded_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,NOW())`,
      [
        farmId,
        farmRecordId,
        weather.lat,
        weather.lon,
        weather.city,
        weather.country,
        weather.temperature,
        weather.feelsLike,
        weather.humidity,
        weather.pressure,
        weather.windSpeed,
        weather.description,
        weather.icon,
        JSON.stringify(weather),
        weather.rainMm ?? null,
        weather.provider ?? "openweathermap",
      ],
    );
  } catch {
    // ignore store failure
  }
}

async function resolveLocationString(latlon: { latParam: string | null; lonParam: string | null; locationParam: string | null }) {
  if (latlon.latParam && latlon.lonParam) {
    const latitude = Number(latlon.latParam);
    const longitude = Number(latlon.lonParam);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      throw new WeatherApiError("Invalid 'lat' or 'lon' value.", 400, "upstream");
    }
    return { latitude, longitude, locationSource: "coords" as const, resolvedLocation: undefined as string | undefined };
  }
  if (latlon.locationParam && latlon.locationParam.trim()) {
    const queries = buildQueriesFromString(latlon.locationParam.trim());
    let geo: { lat: number; lon: number; name?: string; state?: string; country?: string } | null = null;
    for (const q of queries) {
      geo = await geocodeLocation(q);
      if (geo) break;
    }
    if (!geo) throw new WeatherApiError("Could not find weather for this location. Check the location details and try again.", 404, "upstream");
    return { latitude: geo.lat, longitude: geo.lon, locationSource: "location" as const, resolvedLocation: [geo.name, geo.state, geo.country].filter(Boolean).join(", ") || latlon.locationParam.trim() };
  }
  return null;
}

export async function GET(req: Request) {
  let fallbackFarmId: number | null = null;
  let fallbackFarmRecordId: number | null = null;
  let wantsForecast = false;
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const latParam = searchParams.get("lat");
    const lonParam = searchParams.get("lon");
    const city = searchParams.get("city");
    const locationParam = searchParams.get("location");
    const forecast = searchParams.get("forecast") === "true";
    wantsForecast = forecast;
    const forceRefresh = searchParams.get("refresh") === "true";
    const farmRecordId = await resolveFarmRecordId(farmer.farmerId, searchParams.get("farmRecordId") ?? undefined);
    if (isInvalidFarmRecord(farmRecordId)) return NextResponse.json({ ok: false, error: "Invalid farm record." }, { status: 400 });

    // If farmRecordId provided, resolve its location for farm-scoped fetch/cache (instead of current farm profile only)
    if (farmRecordId != null && !latParam && !locationParam && !city) {
      const rec = await queryOne<{ id: number; farm_name: string | null; location: string | null }>(
        "SELECT id, farm_name, location FROM crop_history WHERE id=$1 AND farm_id=$2",
        [farmRecordId, farmer.farmerId]
      );
      if (!rec) return NextResponse.json({ ok: false, error: "Farm record not found." }, { status: 404 });
      fallbackFarmId = farmer.farmerId;
      fallbackFarmRecordId = farmRecordId;
      const loc = (rec.location || "").trim();
      if (!loc) return NextResponse.json({ ok: false, error: "No location saved for this farm record.", code: "no_location" }, { status: 400 });

      if (!isWeatherConfigured()) {
        const saved = await latestStoredWeather(farmer.farmerId, farmRecordId);
        if (saved) return NextResponse.json({ ok: true, weather: saved.weather, farmId: farmer.farmerId, farmRecordId, cached: true, stale: true, savedAt: saved.savedAt.toISOString(), staleReason: "Weather API is not configured on the server." });
        return NextResponse.json({ ok: false, error: "Weather API not configured. Set OPENWEATHER_API_KEY in .env.local (server-side) and restart the server.", code: "missing_api_key" }, { status: 503 });
      }

      // Resolve coords from stored record location
      const queries = buildQueriesFromString(loc);
      let geo: { lat: number; lon: number; name?: string; state?: string; country?: string } | null = null;
      for (const q of queries) { geo = await geocodeLocation(q); if (geo) break; }
      if (!geo) return NextResponse.json({ ok: false, error: "Could not determine coordinates for this farm record location.", code: "upstream" }, { status: 404 });
      const latitude = geo.lat, longitude = geo.lon;
      const resolvedLocation = [geo.name, geo.state, geo.country].filter(Boolean).join(", ") || loc;

      if (forecast) {
        const cached = await storedForecast(farmer.farmerId, farmRecordId);
        if (cached) {
          const ageMin = (Date.now() - cached.savedAt.getTime()) / 60000;
          if (ageMin < MIN_REFRESH_MINUTES || (!forceRefresh && ageMin < CACHE_MINUTES)) {
            return NextResponse.json({ ok: true, forecast: cached.payload, farmId: farmer.farmerId, farmRecordId, cached: true, savedAt: cached.savedAt.toISOString(), locationSource: "geocoded", resolvedLocation });
          }
        }
        const data = await getWeatherForecast(latitude, longitude);
        await storeForecast(farmer.farmerId, farmRecordId, data);
        return NextResponse.json({ ok: true, forecast: data, farmId: farmer.farmerId, farmRecordId, locationSource: "geocoded", resolvedLocation });
      }

      const saved = await latestStoredWeather(farmer.farmerId, farmRecordId);
      if (saved) {
        const ageMin = (Date.now() - saved.savedAt.getTime()) / 60000;
        if (ageMin < MIN_REFRESH_MINUTES || (!forceRefresh && ageMin < CACHE_MINUTES)) {
          return NextResponse.json({ ok: true, weather: saved.weather, farmId: farmer.farmerId, farmRecordId, cached: true, savedAt: saved.savedAt.toISOString(), locationSource: "geocoded", resolvedLocation });
        }
      }
      const data = await getCurrentWeather(latitude, longitude);
      await storeWeatherRecord(farmer.farmerId, farmRecordId, data);
      return NextResponse.json({ ok: true, weather: data, farmId: farmer.farmerId, farmRecordId, locationSource: "geocoded", resolvedLocation });
    }

    if (!isWeatherConfigured()) {
      if (!latParam && !forecast && !locationParam) {
        const saved = await latestStoredWeather(farmer.farmerId, farmRecordId);
        if (saved) {
          return NextResponse.json({ ok: true, weather: saved.weather, farmId: farmer.farmerId, farmRecordId, cached: true, stale: true, savedAt: saved.savedAt.toISOString(), staleReason: "Weather API is not configured on the server." });
        }
      }
      return NextResponse.json(
        { ok: false, error: "Weather API not configured. Set OPENWEATHER_API_KEY in .env.local (server-side) and restart the server.", code: "missing_api_key" },
        { status: 503 },
      );
    }

    let latitude: number | null = null;
    let longitude: number | null = null;
    let farmId: number | null = null;
    let locationSource: "coords" | "stored" | "geocoded" | "location" = "coords";
    let resolvedLocation: string | undefined;

    const explicit = await resolveLocationString({ latParam, lonParam, locationParam });
    if (explicit) {
      latitude = explicit.latitude; longitude = explicit.longitude; locationSource = explicit.locationSource; resolvedLocation = explicit.resolvedLocation;
    } else if (city) {
      return NextResponse.json({ ok: false, error: "City lookup is not supported. Provide 'lat' and 'lon'.", code: "invalid_params" }, { status: 400 });
    } else {
      const farm = await queryOne<FarmRow>(
        "SELECT id, farm_location, village, district, state, latitude, longitude FROM farms WHERE id=$1",
        [farmer.farmerId],
      );
      if (!farm) {
        return NextResponse.json({ ok: false, error: "Farm not found for the logged-in farmer.", code: "not_found" }, { status: 404 });
      }
      fallbackFarmId = farm.id;
      fallbackFarmRecordId = farmRecordId;
      const resolved = await resolveFarmCoordinates(farm);
      latitude = resolved.lat; longitude = resolved.lon; farmId = farm.id; locationSource = resolved.source; resolvedLocation = resolved.geocodedName;
    }

    if (latitude == null || longitude == null || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      return NextResponse.json({ ok: false, error: "'lat' must be between -90 and 90 and 'lon' between -180 and 180.", code: "invalid_params" }, { status: 400 });
    }

    if (forecast) {
      if (farmId) {
        const cached = await storedForecast(farmId, farmRecordId);
        if (cached) {
          const ageMin = (Date.now() - cached.savedAt.getTime()) / 60000;
          if (ageMin < MIN_REFRESH_MINUTES || (!forceRefresh && ageMin < CACHE_MINUTES)) {
            return NextResponse.json({ ok: true, forecast: cached.payload, farmId, farmRecordId, cached: true, savedAt: cached.savedAt.toISOString(), locationSource, resolvedLocation });
          }
        }
      }
      const data = await getWeatherForecast(latitude, longitude);
      if (farmId) await storeForecast(farmId, farmRecordId, data);
      return NextResponse.json({ ok: true, forecast: data, farmId, farmRecordId, locationSource, resolvedLocation });
    }

    if (!farmId) {
      const data = await getCurrentWeather(latitude, longitude);
      return NextResponse.json({ ok: true, weather: data, locationSource, resolvedLocation });
    }

    const saved = await latestStoredWeather(farmId, farmRecordId);
    if (saved) {
      const ageMin = (Date.now() - saved.savedAt.getTime()) / 60000;
      if (ageMin < MIN_REFRESH_MINUTES || (!forceRefresh && ageMin < CACHE_MINUTES)) {
        return NextResponse.json({ ok: true, weather: saved.weather, farmId, farmRecordId, cached: true, savedAt: saved.savedAt.toISOString(), locationSource, resolvedLocation });
      }
    }
    const data = await getCurrentWeather(latitude, longitude);
    await storeWeatherRecord(farmId, farmRecordId, data);
    return NextResponse.json({ ok: true, weather: data, farmId, farmRecordId, locationSource, resolvedLocation });
  } catch (err: unknown) {
    if (err instanceof WeatherApiError) {
      if (fallbackFarmId !== null) {
        if (wantsForecast) {
          const cached = await storedForecast(fallbackFarmId, fallbackFarmRecordId);
          if (cached) {
            return NextResponse.json({ ok: true, forecast: cached.payload, farmId: fallbackFarmId, farmRecordId: fallbackFarmRecordId, cached: true, stale: true, savedAt: cached.savedAt.toISOString(), staleReason: err.message });
          }
        } else {
          const saved = await latestStoredWeather(fallbackFarmId, fallbackFarmRecordId);
          if (saved) {
            return NextResponse.json({ ok: true, weather: saved.weather, farmId: fallbackFarmId, farmRecordId: fallbackFarmRecordId, cached: true, stale: true, savedAt: saved.savedAt.toISOString(), staleReason: err.message });
          }
        }
      }
      return NextResponse.json({ ok: false, error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json(
      { ok: false, error: "Unexpected error while fetching weather data.", code: "unknown" },
      { status: 500 },
    );
  }
}
