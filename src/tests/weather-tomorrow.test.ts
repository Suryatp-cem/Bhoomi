import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCurrentWeather, getWeatherForecast, isWeatherConfigured } from "@/lib/weather";

describe("weather providers (OpenWeatherMap + Tomorrow.io fallback)", () => {
  const origOpenWeather = process.env.OPENWEATHER_API_KEY;
  const origTomorrow = process.env.TOMORROW_API_KEY;
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    delete process.env.OPENWEATHER_API_KEY;
    delete process.env.TOMORROW_API_KEY;
  });

  afterEach(() => {
    process.env.OPENWEATHER_API_KEY = origOpenWeather;
    process.env.TOMORROW_API_KEY = origTomorrow;
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it("reports configured when TOMORROW_API_KEY is present even without OpenWeatherMap", () => {
    expect(isWeatherConfigured()).toBe(false);
    process.env.TOMORROW_API_KEY = "tmr_test_key";
    expect(isWeatherConfigured()).toBe(true);
  });

  it("fetches and normalizes Tomorrow.io realtime weather when OpenWeatherMap is unconfigured", async () => {
    process.env.TOMORROW_API_KEY = "tmr_test_key";
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            time: "2026-12-03T12:00:00Z",
            values: {
              temperature: 29.4,
              temperatureApparent: 31.0,
              humidity: 72,
              pressureSeaLevel: 1011,
              windSpeed: 3.4,
              rainIntensity: 1.5,
              weatherCode: 4200,
            },
          },
          location: { name: "Mukkam", lat: 11.32, lon: 75.99 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ) as unknown as typeof fetch;

    const w = await getCurrentWeather(11.32, 75.99);
    expect(w.provider).toBe("tomorrow.io");
    expect(w.temperature).toBe(29.4);
    expect(w.humidity).toBe(72);
    expect(w.rainMm).toBe(1.5);
    expect(w.description).toBe("light rain");
  });

  it("falls back to Tomorrow.io forecast when OpenWeatherMap fails", async () => {
    process.env.OPENWEATHER_API_KEY = "owm_test_key";
    process.env.TOMORROW_API_KEY = "tmr_test_key";
    globalThis.fetch = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("openweathermap.org")) {
        return Promise.resolve(new Response(JSON.stringify({ message: "rate limited" }), { status: 429 }));
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            timelines: {
              hourly: [
                { time: "2026-12-03T12:00:00Z", values: { temperature: 28, humidity: 70, windSpeed: 2.5, rainAccumulation: 1.0, precipitationProbability: 60, weatherCode: 4001 } },
                { time: "2026-12-03T13:00:00Z", values: { temperature: 27, humidity: 75, windSpeed: 2.2, rainAccumulation: 0.5, precipitationProbability: 50, weatherCode: 4001 } },
                { time: "2026-12-03T14:00:00Z", values: { temperature: 26, humidity: 78, windSpeed: 2.0, rainAccumulation: 0.5, precipitationProbability: 40, weatherCode: 4001 } },
              ],
            },
            location: { name: "Mukkam" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    }) as unknown as typeof fetch;

    const fc = await getWeatherForecast(11.32, 75.99);
    expect(fc.provider).toBe("tomorrow.io");
    expect(fc.list).toHaveLength(1);
    expect(fc.list[0].rainMm).toBe(2.0);
    expect(fc.list[0].humidity).toBe(70);
  });
});
