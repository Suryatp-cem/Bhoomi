export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { getCurrentWeather, getWeatherForecast, isWeatherConfigured } from "@/lib/weather";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const lat = searchParams.get("lat");
  const lon = searchParams.get("lon");
  const city = searchParams.get("city");
  const forecast = searchParams.get("forecast") === "true";

  if (!isWeatherConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Weather API not configured. Set OPENWEATHER_API_KEY environment variable." },
      { status: 503 },
    );
  }

  if (!lat || !lon) {
    if (!city) {
      return NextResponse.json({ ok: false, error: "lat/lon or city is required" }, { status: 400 });
    }
    return NextResponse.json({ ok: false, error: "city lookup not supported; use lat/lon" }, { status: 400 });
  }

  const latitude = Number(lat);
  const longitude = Number(lon);

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return NextResponse.json({ ok: false, error: "Invalid lat/lon values" }, { status: 400 });
  }

  try {
    if (forecast) {
      const data = await getWeatherForecast(latitude, longitude);
      return NextResponse.json({ ok: true, forecast: data });
    }
    const data = await getCurrentWeather(latitude, longitude);
    return NextResponse.json({ ok: true, weather: data });
  } catch (err: unknown) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Weather request failed" }, { status: 502 });
  }
}
