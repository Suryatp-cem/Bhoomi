export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { queryOne } from "@/lib/db";
import { getSessionFarmer } from "@/lib/auth";
import { resolveFarmRecordId, isInvalidFarmRecord } from "@/lib/farmRecord";
import { fetchDailyEt0AndRain } from "@/lib/waterRequirement";
import { getCurrentWeather, getWeatherForecast, geocodeLocation, isWeatherConfigured } from "@/lib/weather";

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
  const parts = [farm.farm_location, farm.village, farm.district, farm.state].map((p) => (p ?? "").trim()).filter(Boolean);
  const loc = parts[0] || "";
  const district = farm.district?.trim() || "";
  const state = farm.state?.trim() || "";
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (q: string) => {
    const clean = q.replace(/\s*,\s*/g, ", ").replace(/^(, )+|(, )+$/g, "").trim();
    const k = clean.toLowerCase();
    if (clean && !seen.has(k)) { seen.add(k); out.push(clean); }
  };
  push([...parts, "India"].join(", "));
  push([loc, district, state, "India"].filter(Boolean).join(", "));
  push([loc, state, "India"].filter(Boolean).join(", "));
  push([loc, "India"].filter(Boolean).join(", "));
  push([district, "India"].filter(Boolean).join(", "));
  push([state, "India"].filter(Boolean).join(", "));
  return out;
}

async function resolveCoords(farmerId: number, farmRecordId: number | null): Promise<{ lat: number; lon: number } | null> {
  // Prefer the farm record's own location; fall back to the farm profile.
  if (farmRecordId != null) {
    const rec = await queryOne<{ location: string | null }>(
      "SELECT location FROM crop_history WHERE id=$1 AND farm_id=$2",
      [farmRecordId, farmerId],
    );
    const loc = (rec?.location || "").trim();
    if (loc) {
      const parts = loc.split(",").map((p) => p.trim()).filter(Boolean);
      const queries = [loc, parts.join(", "), [parts[0], parts[parts.length - 1]].filter(Boolean).join(", ")].filter(Boolean);
      for (const q of queries) {
        const geo = await geocodeLocation(q);
        if (geo) return { lat: geo.lat, lon: geo.lon };
      }
    }
  }
  const farm = await queryOne<FarmRow>(
    "SELECT id, farm_location, village, district, state, latitude, longitude FROM farms WHERE id=$1",
    [farmerId],
  );
  if (!farm) return null;
  if (isValidCoord(farm.latitude, farm.longitude)) {
    return { lat: farm.latitude as number, lon: farm.longitude as number };
  }
  for (const q of buildLocationQueries(farm)) {
    const geo = await geocodeLocation(q);
    if (geo) return { lat: geo.lat, lon: geo.lon };
  }
  return null;
}

/**
 * Returns the weather-derived inputs the trained irrigation model needs
 * (ET0, forecast rainfall for the next 24h, forecast temperature) together
 * with their source and timestamp. Values that cannot be resolved are
 * returned as null (never fabricated or silently zeroed).
 */
export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const farmRecordId = await resolveFarmRecordId(farmer.farmerId, searchParams.get("farmRecordId") ?? undefined);
    if (isInvalidFarmRecord(farmRecordId)) {
      return NextResponse.json({ ok: false, error: "Invalid farm record." }, { status: 400 });
    }

    const coords = await resolveCoords(farmer.farmerId, farmRecordId);
    if (!coords) {
      return NextResponse.json({
        ok: true,
        et0_mm: null,
        forecast_rainfall_mm: null,
        forecast_temperature: null,
        source: null,
        fetched_at: null,
        missing: ["coordinates"],
        note: "Farm location/coordinates unavailable; weather inputs are missing.",
      });
    }

    // ET0 + daily precipitation from Open-Meteo (no API key).
    const et0Rain = await fetchDailyEt0AndRain(coords.lat, coords.lon).catch(() => null);

    // Forecast temperature + next-24h rainfall from the existing weather service.
    let forecastTemp: number | null = null;
    let forecastRain24h: number | null = null;
    let currentRainMm: number | null = null;
    let currentTemp: number | null = null;
    let currentHumidity: number | null = null;
    let currentWind: number | null = null;
    let weatherSource: string | null = null;
    let fetchedAt: string | null = null;
    if (isWeatherConfigured()) {
      try {
        const [current, forecast] = await Promise.all([
          getCurrentWeather(coords.lat, coords.lon).catch(() => null),
          getWeatherForecast(coords.lat, coords.lon).catch(() => null),
        ]);
        if (current) {
          currentTemp = current.temperature ?? null;
          currentHumidity = current.humidity ?? null;
          currentWind = current.windSpeed ?? null;
          currentRainMm = typeof current.rainMm === "number" && Number.isFinite(current.rainMm) ? current.rainMm : 0;
          forecastTemp = current.temperature ?? null;
          weatherSource = current.provider === "tomorrow.io" ? "Tomorrow.io" : "OpenWeatherMap";
          fetchedAt = current.fetchedAt ?? null;
        }
        const list = (forecast as unknown as { provider?: string; list?: Array<{ temp?: number; rainMm?: number | null }> })?.list;
        if (Array.isArray(list) && list.length > 0) {
          const next24 = list.slice(0, 8);
          const rainSum = next24.reduce((s, x) => s + (typeof x.rainMm === "number" && Number.isFinite(x.rainMm) ? x.rainMm : 0), 0);
          forecastRain24h = rainSum; // 0 is a valid "no rain expected" value
          if (forecastTemp == null) {
            const t = next24[0]?.temp;
            forecastTemp = typeof t === "number" && Number.isFinite(t) ? t : null;
          }
          const fcProvider = (forecast as unknown as { provider?: string })?.provider;
          weatherSource = weatherSource || (fcProvider === "tomorrow.io" ? "Tomorrow.io" : "OpenWeatherMap");
        }
      } catch {
        // leave as null
      }
    }

    const missing: string[] = [];
    if (et0Rain == null || et0Rain.et0Mm == null) missing.push("et0_mm");
    if (forecastRain24h == null) missing.push("forecast_rainfall_mm");
    if (forecastTemp == null) missing.push("forecast_temperature");

    return NextResponse.json({
      ok: true,
      et0_mm: et0Rain?.et0Mm ?? null,
      et0_source: et0Rain?.source ?? null,
      et0_date: et0Rain?.date ?? null,
      forecast_rainfall_mm: forecastRain24h,
      forecast_rainfall_interval: forecastRain24h != null ? "next 24h" : null,
      forecast_temperature: forecastTemp,
      weather_source: weatherSource,
      fetched_at: fetchedAt,
      current_rainfall_mm: currentRainMm,
      current_temperature: currentTemp,
      current_humidity: currentHumidity,
      current_wind_speed: currentWind,
      latitude: coords.lat,
      longitude: coords.lon,
      missing,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Unexpected error while resolving model weather inputs.", code: "unknown" },
      { status: 500 },
    );
  }
}