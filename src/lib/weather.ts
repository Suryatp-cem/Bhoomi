const BASE_URL = "https://api.openweathermap.org/data/2.5";

export interface WeatherData {
  city: string;
  country: string;
  temperature: number;
  feelsLike: number;
  humidity: number;
  pressure: number;
  windSpeed: number;
  description: string;
  icon: string;
  lat: number;
  lon: number;
  /** Rain in the last hour, in mm (0 when dry). */
  rainMm?: number;
  fetchedAt: string;
}

export interface WeatherForecast {
  city: string;
  country: string;
  list: Array<{
    dt: number;
    dtTxt: string;
    temp: number;
    feelsLike: number;
    humidity: number;
    pressure: number;
    windSpeed: number;
    description: string;
    icon: string;
    pop: number;
    /** Rain expected in this 3 hour slot, in mm. */
    rainMm?: number;
  }>;
  fetchedAt: string;
}

export class WeatherApiError extends Error {
  status: number;
  code: "missing_api_key" | "unauthorized" | "rate_limited" | "network" | "upstream" | "invalid_response";

  constructor(
    message: string,
    status: number,
    code: WeatherApiError["code"],
  ) {
    super(message);
    this.name = "WeatherApiError";
    this.status = status;
    this.code = code;
  }
}

function isPlaceholderApiKey(key: string): boolean {
  const k = key.trim().toLowerCase();
  return !k || k === "your_openweathermap_api_key" || k === "your_api_key" || k === "changeme" || k.startsWith("your_") || k.includes("replace");
}

function getApiKey(): string {
  const raw = (process.env.OPENWEATHER_API_KEY ?? "").trim();
  return isPlaceholderApiKey(raw) ? "" : raw;
}

function requireApiKey(): string {
  const raw = (process.env.OPENWEATHER_API_KEY ?? "").trim();
  if (isPlaceholderApiKey(raw)) {
    throw new WeatherApiError(
      "Weather API key is not configured. Add a valid OpenWeatherMap API key to OPENWEATHER_API_KEY in .env.local and restart the server.",
      503,
      "missing_api_key",
    );
  }
  return raw;
}

async function fetchOpenWeather<T>(endpoint: "weather" | "forecast", lat: number, lon: number): Promise<T> {
  const apiKey = requireApiKey();
  const url = new URL(`${BASE_URL}/${endpoint}`);
  url.searchParams.set("lat", String(lat));
  url.searchParams.set("lon", String(lon));
  url.searchParams.set("appid", apiKey);
  url.searchParams.set("units", "metric");

  let res: Response;
  try {
    res = await fetch(url.toString(), { cache: "no-store" });
  } catch {
    throw new WeatherApiError(
      "Network error while contacting OpenWeatherMap. Check server internet connectivity and try again.",
      502,
      "network",
    );
  }

  if (res.ok) {
    try {
      return (await res.json()) as T;
    } catch {
      throw new WeatherApiError("Invalid response received from OpenWeatherMap.", 502, "invalid_response");
    }
  }

  let upstreamMessage = "";
  try {
    const body = (await res.json()) as { message?: unknown };
    if (typeof body?.message === "string") upstreamMessage = body.message;
  } catch {
    // ignore non-JSON error bodies
  }

  if (res.status === 401) {
    throw new WeatherApiError(
      "OpenWeatherMap authentication failed (401 Unauthorized). Verify OPENWEATHER_API_KEY in .env.local is correct and active, then restart the server.",
      401,
      "unauthorized",
    );
  }
  if (res.status === 429) {
    throw new WeatherApiError(
      "OpenWeatherMap rate limit exceeded (429). Please wait before retrying.",
      429,
      "rate_limited",
    );
  }

  const detail = upstreamMessage ? `: ${upstreamMessage}` : "";
  throw new WeatherApiError(
    `OpenWeatherMap request failed (${res.status})${detail}`,
    res.status >= 400 && res.status < 600 ? res.status : 502,
    "upstream",
  );
}

export interface GeocodedLocation {
  lat: number;
  lon: number;
  name: string;
  state?: string;
  country: string;
}

export async function geocodeLocation(query: string): Promise<GeocodedLocation | null> {
  const apiKey = requireApiKey();
  const url = new URL("https://api.openweathermap.org/geo/1.0/direct");
  url.searchParams.set("q", query);
  url.searchParams.set("limit", "1");
  url.searchParams.set("appid", apiKey);

  let res: Response;
  try {
    res = await fetch(url.toString(), { cache: "no-store" });
  } catch {
    throw new WeatherApiError(
      "Network error while contacting OpenWeatherMap geocoding service.",
      502,
      "network",
    );
  }

  if (!res.ok) {
    if (res.status === 401) {
      throw new WeatherApiError(
        "OpenWeatherMap authentication failed (401 Unauthorized). Verify OPENWEATHER_API_KEY in .env.local is correct and active, then restart the server.",
        401,
        "unauthorized",
      );
    }
    if (res.status === 429) {
      throw new WeatherApiError("OpenWeatherMap rate limit exceeded (429). Please wait before retrying.", 429, "rate_limited");
    }
    if (res.status === 404) {
      return null;
    }
    throw new WeatherApiError(`OpenWeatherMap geocoding failed (${res.status})`, res.status >= 400 && res.status < 600 ? res.status : 502, "upstream");
  }

  const data = (await res.json()) as Array<{ lat: number; lon: number; name: string; state?: string; country: string }>;
  if (!Array.isArray(data) || data.length === 0) return null;
  const first = data[0];
  if (!Number.isFinite(first.lat) || !Number.isFinite(first.lon)) return null;
  return { lat: first.lat, lon: first.lon, name: first.name, state: first.state, country: first.country };
}

export async function getCurrentWeather(lat: number, lon: number): Promise<WeatherData> {
  const data = await fetchOpenWeather<{
    name: string;
    sys?: { country?: string };
    main?: { temp?: number; feels_like?: number; humidity?: number; pressure?: number };
    wind?: { speed?: number };
    rain?: { "1h"?: number; "3h"?: number };
    weather?: Array<{ description?: string; icon?: string }>;
    coord?: { lat?: number; lon?: number };
  }>("weather", lat, lon);

  if (!data || !data.main || !data.coord || !Array.isArray(data.weather)) {
    throw new WeatherApiError("Invalid weather data received from OpenWeatherMap.", 502, "invalid_response");
  }

  return {
    city: data.name ?? "Unknown",
    country: data.sys?.country ?? "",
    temperature: Number(data.main.temp),
    feelsLike: Number(data.main.feels_like),
    humidity: Number(data.main.humidity),
    pressure: Number(data.main.pressure),
    windSpeed: Number(data.wind?.speed ?? 0),
    description: data.weather[0]?.description ?? "Unknown",
    icon: data.weather[0]?.icon ?? "01d",
    lat: Number(data.coord.lat),
    lon: Number(data.coord.lon),
    rainMm: Number(data.rain?.["1h"] ?? data.rain?.["3h"] ?? 0),
    fetchedAt: new Date().toISOString(),
  };
}

export async function getWeatherForecast(lat: number, lon: number): Promise<WeatherForecast> {
  const data = await fetchOpenWeather<{
    city?: { name?: string; country?: string };
    list?: Array<{
      dt: number;
      dt_txt: string;
      main: { temp: number; feels_like: number; humidity: number; pressure: number };
      wind?: { speed?: number };
      weather?: Array<{ description?: string; icon?: string }>;
      pop?: number;
      rain?: { "3h"?: number };
    }>;
  }>("forecast", lat, lon);

  if (!data || !Array.isArray(data.list)) {
    throw new WeatherApiError("Invalid forecast data received from OpenWeatherMap.", 502, "invalid_response");
  }

  return {
    city: data.city?.name ?? "Unknown",
    country: data.city?.country ?? "",
    list: data.list.map((item) => ({
      dt: item.dt,
      dtTxt: item.dt_txt,
      temp: Number(item.main.temp),
      feelsLike: Number(item.main.feels_like),
      humidity: Number(item.main.humidity),
      pressure: Number(item.main.pressure),
      windSpeed: Number(item.wind?.speed ?? 0),
      description: item.weather?.[0]?.description ?? "Unknown",
      icon: item.weather?.[0]?.icon ?? "01d",
      pop: Number(item.pop ?? 0),
      rainMm: Number(item.rain?.["3h"] ?? 0),
    })),
    fetchedAt: new Date().toISOString(),
  };
}

export function isWeatherConfigured(): boolean {
  return Boolean(getApiKey());
}
