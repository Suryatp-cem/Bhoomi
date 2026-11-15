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
  const parts = [farm.farm_location, farm.village, farm.district, farm.state].map((p) => (p ?? "").trim()).filter(Boolean);
  const queries: string[] = [];
  const seen = new Set<string>();
  const push = (q: string) => {
    const k = q.toLowerCase();
    if (q && !seen.has(k)) { seen.add(k); queries.push(q); }
  };
  if (parts.length) push([...parts, "India"].join(", "));
  if (farm.village || farm.district || farm.state) push([farm.village, farm.district, farm.state, "India"].filter(Boolean).join(", "));
  if (farm.district || farm.state) push([farm.district, farm.state, "India"].filter(Boolean).join(", "));
  if (farm.state) push([farm.state, "India"].filter(Boolean).join(", "));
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

async function storeWeatherRecord(farmId: number, weather: WeatherData) {
  try {
    await execute(
      `INSERT INTO weather_records
        (farm_id, latitude, longitude, city, country, temperature, feels_like, humidity, pressure, wind_speed, description, icon, payload, recorded_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,NOW())`,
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
      ],
    );
  } catch {
    // Do not fail the weather response if storage fails; weather fetch itself succeeded.
  }
}

export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const latParam = searchParams.get("lat");
    const lonParam = searchParams.get("lon");
    const city = searchParams.get("city");
    const forecast = searchParams.get("forecast") === "true";

    if (!isWeatherConfigured()) {
      return NextResponse.json(
        { ok: false, error: "Weather API not configured. Set OPENWEATHER_API_KEY in .env.local (server-side) and restart the server.", code: "missing_api_key" },
        { status: 503 },
      );
    }

    let latitude: number | null = null;
    let longitude: number | null = null;
    let farmId: number | null = null;
    let locationSource: "coords" | "stored" | "geocoded" = "coords";
    let resolvedLocation: string | undefined;

    if (latParam && lonParam) {
      latitude = Number(latParam);
      longitude = Number(lonParam);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return NextResponse.json({ ok: false, error: "Invalid 'lat' or 'lon' value.", code: "invalid_params" }, { status: 400 });
      }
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
      const data = await getWeatherForecast(latitude, longitude);
      return NextResponse.json({ ok: true, forecast: data, farmId, locationSource, resolvedLocation });
    }

    const data = await getCurrentWeather(latitude, longitude);
    if (farmId) await storeWeatherRecord(farmId, data);
    return NextResponse.json({ ok: true, weather: data, farmId, locationSource, resolvedLocation });
  } catch (err: unknown) {
    if (err instanceof WeatherApiError) {
      return NextResponse.json({ ok: false, error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json(
      { ok: false, error: "Unexpected error while fetching weather data.", code: "unknown" },
      { status: 500 },
    );
  }
}
