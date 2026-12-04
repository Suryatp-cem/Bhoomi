const BASE_URL = "https://api.openweathermap.org/data/2.5";
const TOMORROW_BASE_URL = "https://api.tomorrow.io/v4/weather";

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
  provider?: "openweathermap" | "tomorrow.io";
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
  provider?: "openweathermap" | "tomorrow.io";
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

function getTomorrowApiKey(): string {
  const raw = (process.env.TOMORROW_API_KEY ?? "").trim();
  return isPlaceholderApiKey(raw) ? "" : raw;
}

export function isTomorrowConfigured(): boolean {
  return Boolean(getTomorrowApiKey());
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

function describeTomorrowCode(code?: number): { description: string; icon: string } {
  switch (code) {
    case 1000: return { description: "clear sky", icon: "01d" };
    case 1100: return { description: "mostly clear", icon: "02d" };
    case 1101: return { description: "partly cloudy", icon: "03d" };
    case 1102:
    case 1001: return { description: "cloudy", icon: "04d" };
    case 2000:
    case 2100: return { description: "fog", icon: "50d" };
    case 4000: return { description: "drizzle", icon: "09d" };
    case 4001:
    case 4200: return { description: "light rain", icon: "10d" };
    case 4201: return { description: "heavy rain", icon: "10d" };
    case 8000: return { description: "thunderstorm", icon: "11d" };
    default: return { description: "partly cloudy", icon: "02d" };
  }
}

export async function getTomorrowCurrentWeather(lat: number, lon: number): Promise<WeatherData> {
  const apiKey = getTomorrowApiKey();
  if (!apiKey) {
    throw new WeatherApiError("TOMORROW_API_KEY is not configured.", 503, "missing_api_key");
  }
  const url = new URL(`${TOMORROW_BASE_URL}/realtime`);
  url.searchParams.set("location", `${lat},${lon}`);
  url.searchParams.set("units", "metric");
  url.searchParams.set("apikey", apiKey);

  let res: Response;
  try {
    res = await fetch(url.toString(), { cache: "no-store" });
  } catch {
    throw new WeatherApiError("Network error while contacting Tomorrow.io.", 502, "network");
  }
  if (!res.ok) {
    const status = res.status === 401 || res.status === 403 ? 401 : res.status === 429 ? 429 : 502;
    throw new WeatherApiError(
      `Tomorrow.io request failed (${res.status})`,
      status,
      status === 401 ? "unauthorized" : status === 429 ? "rate_limited" : "upstream",
    );
  }
  const json = (await res.json().catch(() => null)) as {
    data?: {
      time?: string;
      values?: {
        temperature?: number;
        temperatureApparent?: number;
        humidity?: number;
        pressureSurfaceLevel?: number;
        pressureSeaLevel?: number;
        windSpeed?: number;
        rainIntensity?: number;
        precipitationIntensity?: number;
        weatherCode?: number;
      };
    };
    location?: { name?: string; lat?: number; lon?: number };
  } | null;

  const v = json?.data?.values;
  if (!v || typeof v.temperature !== "number" || typeof v.humidity !== "number") {
    throw new WeatherApiError("Invalid weather data received from Tomorrow.io.", 502, "invalid_response");
  }
  const meta = describeTomorrowCode(v.weatherCode);
  return {
    city: json?.location?.name ?? "Farm Location",
    country: "",
    temperature: Number(v.temperature),
    feelsLike: Number(v.temperatureApparent ?? v.temperature),
    humidity: Number(v.humidity),
    pressure: Number(v.pressureSeaLevel ?? v.pressureSurfaceLevel ?? 1013),
    windSpeed: Number(v.windSpeed ?? 0),
    description: meta.description,
    icon: meta.icon,
    lat: Number(json?.location?.lat ?? lat),
    lon: Number(json?.location?.lon ?? lon),
    rainMm: Number(v.rainIntensity ?? v.precipitationIntensity ?? 0),
    provider: "tomorrow.io",
    fetchedAt: json?.data?.time ?? new Date().toISOString(),
  };
}

export async function getTomorrowWeatherForecast(lat: number, lon: number): Promise<WeatherForecast> {
  const apiKey = getTomorrowApiKey();
  if (!apiKey) {
    throw new WeatherApiError("TOMORROW_API_KEY is not configured.", 503, "missing_api_key");
  }
  const url = new URL(`${TOMORROW_BASE_URL}/forecast`);
  url.searchParams.set("location", `${lat},${lon}`);
  url.searchParams.set("timesteps", "1h");
  url.searchParams.set("units", "metric");
  url.searchParams.set("apikey", apiKey);

  let res: Response;
  try {
    res = await fetch(url.toString(), { cache: "no-store" });
  } catch {
    throw new WeatherApiError("Network error while contacting Tomorrow.io.", 502, "network");
  }
  if (!res.ok) {
    const status = res.status === 401 || res.status === 403 ? 401 : res.status === 429 ? 429 : 502;
    throw new WeatherApiError(
      `Tomorrow.io forecast request failed (${res.status})`,
      status,
      status === 401 ? "unauthorized" : status === 429 ? "rate_limited" : "upstream",
    );
  }
  const json = (await res.json().catch(() => null)) as {
    timelines?: {
      hourly?: Array<{
        time: string;
        values?: {
          temperature?: number;
          temperatureApparent?: number;
          humidity?: number;
          pressureSurfaceLevel?: number;
          pressureSeaLevel?: number;
          windSpeed?: number;
          precipitationProbability?: number;
          rainAccumulation?: number;
          rainIntensity?: number;
          weatherCode?: number;
        };
      }>;
    };
    location?: { name?: string };
  } | null;

  const hourly = json?.timelines?.hourly;
  if (!Array.isArray(hourly) || hourly.length === 0) {
    throw new WeatherApiError("Invalid forecast data received from Tomorrow.io.", 502, "invalid_response");
  }

  // Group hourly entries into 3-hour slots (up to 40 slots = 5 days) to match OpenWeatherMap structure.
  const list: WeatherForecast["list"] = [];
  for (let i = 0; i < hourly.length && list.length < 40; i += 3) {
    const chunk = hourly.slice(i, i + 3);
    const first = chunk[0];
    const v = first.values ?? {};
    const rainSum = chunk.reduce(
      (sum, item) => sum + Number(item.values?.rainAccumulation ?? item.values?.rainIntensity ?? 0),
      0,
    );
    const meta = describeTomorrowCode(v.weatherCode);
    const ms = Date.parse(first.time);
    const dt = Number.isFinite(ms) ? Math.floor(ms / 1000) : Math.floor(Date.now() / 1000);
    const dtTxt = Number.isFinite(ms) ? new Date(ms).toISOString().replace("T", " ").slice(0, 19) : first.time;
    list.push({
      dt,
      dtTxt,
      temp: Number(v.temperature ?? 0),
      feelsLike: Number(v.temperatureApparent ?? v.temperature ?? 0),
      humidity: Number(v.humidity ?? 0),
      pressure: Number(v.pressureSeaLevel ?? v.pressureSurfaceLevel ?? 1013),
      windSpeed: Number(v.windSpeed ?? 0),
      description: meta.description,
      icon: meta.icon,
      pop: Number(v.precipitationProbability ?? 0) / 100,
      rainMm: Number(rainSum.toFixed(2)),
    });
  }

  return {
    city: json?.location?.name ?? "Farm Location",
    country: "",
    list,
    provider: "tomorrow.io",
    fetchedAt: new Date().toISOString(),
  };
}

export async function getCurrentWeather(lat: number, lon: number): Promise<WeatherData> {
  if (!getApiKey() && isTomorrowConfigured()) {
    return getTomorrowCurrentWeather(lat, lon);
  }
  try {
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
      provider: "openweathermap",
      fetchedAt: new Date().toISOString(),
    };
  } catch (err) {
    if (isTomorrowConfigured()) {
      return getTomorrowCurrentWeather(lat, lon);
    }
    throw err;
  }
}

export async function getWeatherForecast(lat: number, lon: number): Promise<WeatherForecast> {
  if (!getApiKey() && isTomorrowConfigured()) {
    return getTomorrowWeatherForecast(lat, lon);
  }
  try {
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
      provider: "openweathermap",
      fetchedAt: new Date().toISOString(),
    };
  } catch (err) {
    if (isTomorrowConfigured()) {
      return getTomorrowWeatherForecast(lat, lon);
    }
    throw err;
  }
}

export function isWeatherConfigured(): boolean {
  return Boolean(getApiKey() || getTomorrowApiKey());
}
