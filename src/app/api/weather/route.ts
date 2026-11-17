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

/** A saved reading younger than this is served without calling OpenWeatherMap again. */
const CACHE_MINUTES = 30;
/** Even when the farmer presses Refresh, do not call the API more often than this. */
const MIN_REFRESH_MINUTES = 2;

type StoredWeather = { payload: WeatherData; recorded_at: string };

async function latestStoredWeather(farmId: number): Promise<{ weather: WeatherData; savedAt: Date } | null> {
  // city IS NOT NULL skips rows that other code wrote into this table (for example alert messages).
  const row = await queryOne<StoredWeather>(
    "SELECT payload, recorded_at FROM weather_records WHERE farm_id=$1 AND city IS NOT NULL AND payload IS NOT NULL ORDER BY recorded_at DESC LIMIT 1",
    [farmId],
  ).catch(() => null);
  if (!row || !row.payload) return null;
  return { weather: row.payload, savedAt: new Date(row.recorded_at) };
}

async function storedForecast(farmId: number): Promise<{ payload: unknown; savedAt: Date } | null> {
  const row = await queryOne<{ payload: unknown; fetched_at: string }>(
    "SELECT payload, fetched_at FROM weather_forecast_cache WHERE farm_id=$1",
    [farmId],
  ).catch(() => null);
  return row ? { payload: row.payload, savedAt: new Date(row.fetched_at) } : null;
}

async function storeForecast(farmId: number, forecast: unknown) {
  try {
    await execute(
      `INSERT INTO weather_forecast_cache (farm_id, fetched_at, payload) VALUES ($1, NOW(), $2::jsonb)
       ON CONFLICT (farm_id) DO UPDATE SET fetched_at = NOW(), payload = EXCLUDED.payload`,
      [farmId, JSON.stringify(forecast)],
    );
  } catch {
    // The forecast is still returned even if saving it fails.
  }
}

async function storeWeatherRecord(farmId: number, weather: WeatherData) {
  try {
    await execute(
      `INSERT INTO weather_records
        (farm_id, latitude, longitude, city, country, temperature, feels_like, humidity, pressure, wind_speed, description, icon, payload, rainfall_mm, recorded_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,NOW())`,
      [
        farmId,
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
      ],
    );
  } catch {
    // Do not fail the weather response if storage fails; weather fetch itself succeeded.
  }
}

export async function GET(req: Request) {
  // Used by the catch block to serve saved data when the weather service fails.
  let fallbackFarmId: number | null = null;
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

    if (!isWeatherConfigured()) {
      // Without an API key we can still show the last saved weather.
      if (!latParam && !forecast && !locationParam) {
        const saved = await latestStoredWeather(farmer.farmerId);
        if (saved) {
          return NextResponse.json({ ok: true, weather: saved.weather, farmId: farmer.farmerId, cached: true, stale: true, savedAt: saved.savedAt.toISOString(), staleReason: "Weather API is not configured on the server." });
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

    if (latParam && lonParam) {
      latitude = Number(latParam);
      longitude = Number(lonParam);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return NextResponse.json({ ok: false, error: "Invalid 'lat' or 'lon' value.", code: "invalid_params" }, { status: 400 });
      }
    } else if (locationParam && locationParam.trim()) {
      // Ad-hoc weather lookup for a specific farm/location section (authenticated). Not cached to farm records.
      const queries = buildQueriesFromString(locationParam.trim());
      let geo: { lat: number; lon: number; name?: string; state?: string; country?: string } | null = null;
      for (const q of queries) {
        geo = await geocodeLocation(q);
        if (geo) break;
      }
      if (!geo) {
        return NextResponse.json({ ok: false, error: "Could not find weather for this location. Check the location details and try again.", code: "upstream" }, { status: 404 });
      }
      latitude = geo.lat; longitude = geo.lon; locationSource = "location";
      resolvedLocation = [geo.name, geo.state, geo.country].filter(Boolean).join(", ") || locationParam.trim();
    } else if (city) {
      return NextResponse.json({ ok: false, error: "City lookup is not supported. Provide 'lat' and 'lon'.", code: "invalid_params" }, { status: 400 });
    } else {
      // Use session farmer's farm location
      const farm = await queryOne<FarmRow>(
        "SELECT id, farm_location, village, district, state, latitude, longitude FROM farms WHERE id=$1",
        [farmer.farmerId],
      );
      if (!farm) {
        return NextResponse.json({ ok: false, error: "Farm not found for the logged-in farmer.", code: "not_found" }, { status: 404 });
      }
      fallbackFarmId = farm.id;
      const resolved = await resolveFarmCoordinates(farm);
      latitude = resolved.lat;
      longitude = resolved.lon;
      farmId = farm.id;
      locationSource = resolved.source;
      resolvedLocation = resolved.geocodedName;
    }

    if (latitude == null || longitude == null || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      return NextResponse.json({ ok: false, error: "'lat' must be between -90 and 90 and 'lon' between -180 and 180.", code: "invalid_params" }, { status: 400 });
    }

    if (forecast) {
      if (farmId) {
        const cached = await storedForecast(farmId);
        if (cached) {
          const ageMin = (Date.now() - cached.savedAt.getTime()) / 60000;
          if (ageMin < MIN_REFRESH_MINUTES || (!forceRefresh && ageMin < CACHE_MINUTES)) {
            return NextResponse.json({ ok: true, forecast: cached.payload, farmId, cached: true, savedAt: cached.savedAt.toISOString(), locationSource, resolvedLocation });
          }
        }
      }
      const data = await getWeatherForecast(latitude, longitude);
      if (farmId) await storeForecast(farmId, data);
      return NextResponse.json({ ok: true, forecast: data, farmId, locationSource, resolvedLocation });
    }

    // For ad-hoc location lookups, always fetch fresh (no farm cache/stale fallback).
    if (!farmId) {
      const data = await getCurrentWeather(latitude, longitude);
      return NextResponse.json({ ok: true, weather: data, locationSource, resolvedLocation });
    }

    const saved = await latestStoredWeather(farmId);
    if (saved) {
      const ageMin = (Date.now() - saved.savedAt.getTime()) / 60000;
      if (ageMin < MIN_REFRESH_MINUTES || (!forceRefresh && ageMin < CACHE_MINUTES)) {
        return NextResponse.json({ ok: true, weather: saved.weather, farmId, cached: true, savedAt: saved.savedAt.toISOString(), locationSource, resolvedLocation });
      }
    }
    const data = await getCurrentWeather(latitude, longitude);
    await storeWeatherRecord(farmId, data);
    return NextResponse.json({ ok: true, weather: data, farmId, locationSource, resolvedLocation });
  } catch (err: unknown) {
    if (err instanceof WeatherApiError) {
      // The weather service failed (network, rate limit, bad key). Show the last saved data for current farm only when not doing ad-hoc lookup.
      if (fallbackFarmId !== null) {
        if (wantsForecast) {
          const cached = await storedForecast(fallbackFarmId);
          if (cached) {
            return NextResponse.json({ ok: true, forecast: cached.payload, farmId: fallbackFarmId, cached: true, stale: true, savedAt: cached.savedAt.toISOString(), staleReason: err.message });
          }
        } else {
          const saved = await latestStoredWeather(fallbackFarmId);
          if (saved) {
            return NextResponse.json({ ok: true, weather: saved.weather, farmId: fallbackFarmId, cached: true, stale: true, savedAt: saved.savedAt.toISOString(), staleReason: err.message });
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
