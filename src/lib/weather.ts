const API_KEY = process.env.OPENWEATHER_API_KEY ?? "";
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
  }>;
  fetchedAt: string;
}

function toMetricKelvin(k: number): number {
  return Math.round((k - 273.15) * 10) / 10;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Weather API error: ${res.status} ${res.statusText}`);
  return res.json() as Promise<T>;
}

export async function getCurrentWeather(lat: number, lon: number): Promise<WeatherData> {
  const data = await fetchJson<{
    name: string;
    sys: { country: string };
    main: { temp: number; feels_like: number; humidity: number; pressure: number };
    wind: { speed: number };
    weather: Array<{ description: string; icon: string }>;
    coord: { lat: number; lon: number };
  }>(`${BASE_URL}/weather?lat=${lat}&lon=${lon}&appid=${API_KEY}&units=metric`);

  return {
    city: data.name,
    country: data.sys.country,
    temperature: data.main.temp,
    feelsLike: data.main.feels_like,
    humidity: data.main.humidity,
    pressure: data.main.pressure,
    windSpeed: data.wind.speed,
    description: data.weather[0]?.description ?? "Unknown",
    icon: data.weather[0]?.icon ?? "01d",
    lat: data.coord.lat,
    lon: data.coord.lon,
    fetchedAt: new Date().toISOString(),
  };
}

export async function getWeatherForecast(lat: number, lon: number): Promise<WeatherForecast> {
  const data = await fetchJson<{
    city: { name: string; country: string };
    list: Array<{
      dt: number;
      dt_txt: string;
      main: { temp: number; feels_like: number; humidity: number; pressure: number };
      wind: { speed: number };
      weather: Array<{ description: string; icon: string }>;
      pop: number;
    }>;
  }>(`${BASE_URL}/forecast?lat=${lat}&lon=${lon}&appid=${API_KEY}&units=metric`);

  return {
    city: data.city.name,
    country: data.city.country,
    list: data.list.map((item) => ({
      dt: item.dt,
      dtTxt: item.dt_txt,
      temp: item.main.temp,
      feelsLike: item.main.feels_like,
      humidity: item.main.humidity,
      pressure: item.main.pressure,
      windSpeed: item.wind.speed,
      description: item.weather[0]?.description ?? "Unknown",
      icon: item.weather[0]?.icon ?? "01d",
      pop: item.pop,
    })),
    fetchedAt: new Date().toISOString(),
  };
}

export function isWeatherConfigured(): boolean {
  return Boolean(API_KEY);
}
