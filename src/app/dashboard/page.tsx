"use client";
import { useCallback, useEffect, useState } from "react";
import { Cloud, CloudRain, Droplets, Radio, RefreshCw, Thermometer, Tractor, Wind, Activity } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { DashboardExtras } from "@/components/DashboardExtras";
import { useI18n } from "@/lib/i18n";
import { extraDicts, fmt } from "@/translations/dashboardExtras";

type WeatherPayload = { city: string; country: string; temperature: number; feelsLike: number; humidity: number; pressure: number; windSpeed: number; description: string; fetchedAt: string; rainMm?: number; };
type ForecastItem = { dt: number; dtTxt: string; temp: number; humidity: number; description: string; pop: number; };
type Sensor = { id: number | string; sensor_name?: string; sensor_id?: string; sensor_type?: string; status?: string };
type Farm = { id?: number; farm_name?: string; crop_name?: string; soil_type?: string; farm_location?: string; village?: string; district?: string; state?: string; farm_area?: string | number; area_unit?: string; growth_stage?: string };
type MeData = { farmer?: { name?: string }; farm?: Farm | null; sensors?: Sensor[] } | null;
type SummaryData = { latest?: { moisture?: { value?: number }; air_temperature?: { value?: number }; soil_temperature?: { value?: number }; humidity?: { value?: number } }; level?: string; counts?: { lastReadingAt?: string } } | null;
type HistoryReading = { id: number | string; sensor_id?: string; moisture?: number | null; air_temperature?: number | null; temperature?: number | null; humidity?: number | null; recorded_at: string; source?: string };

function exampleHistory(): HistoryReading[] {
  const base = Date.now();
  return [42, 39, 36, 41, 38].map((m, i) => ({
    id: `ex-${i}`,
    sensor_id: i % 2 === 0 ? "SENSOR-001" : "SENSOR-002",
    moisture: m,
    air_temperature: 28 + (i % 3),
    humidity: 62 + i * 2,
    recorded_at: new Date(base - (4 - i) * 60 * 60 * 1000).toISOString(),
    source: "example",
  }));
}

export default function DashboardPage() { return <SessionGuard><Dash /></SessionGuard>; }

function Dash() {
  const { t, lang } = useI18n();
  const x = extraDicts[lang];
  const [data, setData] = useState<MeData>(null);
  const [dataLoading, setDataLoading] = useState(true);
  const [weather, setWeather] = useState<WeatherPayload | null>(null);
  const [forecast, setForecast] = useState<ForecastItem[]>([]);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [weatherSavedAt, setWeatherSavedAt] = useState<string | null>(null);
  const [summary, setSummary] = useState<SummaryData>(null);
  const [history, setHistory] = useState<HistoryReading[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  const fetchWeather = useCallback(async (force = false) => {
    setWeatherLoading(true); setWeatherError(null);
    const q = force ? "refresh=true" : "";
    try {
      const [wRes, fRes] = await Promise.all([
        fetch(`/api/weather?${q}`, { cache: "no-store" }),
        fetch(`/api/weather?forecast=true&${q}`, { cache: "no-store" }),
      ]);
      const wJson = await wRes.json().catch(() => ({}));
      const fJson = await fRes.json().catch(() => ({}));
      if (!wRes.ok || !wJson?.ok) {
        setWeather(null); setWeatherSavedAt(null);
        setWeatherError(typeof wJson?.error === "string" ? wJson.error : "Could not load weather data.");
      } else {
        setWeather(wJson.weather as WeatherPayload);
        setWeatherSavedAt(wJson.stale ? (wJson.savedAt as string) : (wJson.cached ? (wJson.savedAt as string) || null : null));
        if (wJson.stale && typeof wJson.staleReason === "string") setWeatherError(wJson.staleReason);
      }
      if (fRes.ok && fJson?.ok && Array.isArray(fJson.forecast?.list)) setForecast((fJson.forecast.list as ForecastItem[]).slice(0, 4));
      else setForecast([]);
    } catch {
      setWeather(null); setForecast([]); setWeatherSavedAt(null); setWeatherError("Network error while loading weather.");
    } finally { setWeatherLoading(false); }
  }, []);

  const loadDashboard = useCallback(async (cancelledRef?: { current: boolean }, showLoading = false) => {
    if (showLoading) { setDataLoading(true); setHistoryLoading(true); }
    try {
      const [meRes, sumRes, sensRes, histRes] = await Promise.all([
        fetch("/api/me", { cache: "no-store" }),
        fetch("/api/sensors/summary?range=24h", { cache: "no-store" }),
        fetch("/api/sensors", { cache: "no-store" }),
        fetch("/api/sensors/readings?limit=8", { cache: "no-store" }),
      ]);
      const d = await meRes.json().catch(() => null);
      const s = await sumRes.json().catch(() => null);
      const sr = await sensRes.json().catch(() => null);
      const h = await histRes.json().catch(() => null);
      if (cancelledRef?.current) return;
      const sensors = Array.isArray(sr?.sensors) ? sr.sensors : (Array.isArray(d?.sensors) ? d.sensors : []);
      setData({ ...(d || {}), sensors, farm: d?.farm ?? null });
      setSummary(s?.ok ? s : null);
      setHistory(h?.ok && Array.isArray(h.readings) ? h.readings : []);
      if (d?.farm?.id) await fetchWeather();
    } catch { if (!cancelledRef?.current) { setData(null); setHistory([]); } }
    finally { if (!cancelledRef?.current) { setDataLoading(false); setHistoryLoading(false); } }
  }, [fetchWeather]);

  useEffect(() => {
    const cancelledRef = { current: false };
    const run = async () => { await loadDashboard(cancelledRef, false); };
    void run();
    const onFocus = () => { if (!document.hidden) void loadDashboard(undefined, true); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      cancelledRef.current = true;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [loadDashboard]);

  const farmer = data?.farmer;
  const farm = data?.farm;
  const sensors = data?.sensors || [];
  const activeSensors = sensors.filter((s) => s.status === "active").length;
  const latest = summary?.latest || {};
  const moistureNow = latest?.moisture?.value;
  const tempNow = latest?.air_temperature?.value ?? latest?.soil_temperature?.value;
  const humidityNow = latest?.humidity?.value;
  const a = t.app;

  const rec = summary?.level === "low" ? a.labels.recLow : summary?.level === "high" ? a.labels.recHigh : summary?.level === "ok" ? a.labels.recOk : "–";
  const moistureLevel = summary?.level === "low" ? a.labels.low : summary?.level === "ok" ? a.labels.good : summary?.level === "high" ? a.labels.high : "–";
  const waterReq = summary?.level === "low" ? a.labels.needsAttention : summary?.level === "ok" ? a.labels.adequate : summary?.level === "high" ? a.labels.reduce : "–";

  return (
    <AppShell title={a.titles.dashboard}>
      <div className="space-y-6">
        <div className="card p-6">
          <h2 className="text-2xl font-black text-[var(--forest)] md:text-3xl">{t.dashboard.welcome}, {farmer?.name || "Farmer"}</h2>
          <p className="mt-1 text-sm text-[var(--ink)]/70">{a.dash.overview}</p>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <Stat label={a.dash.totalFarms} value={dataLoading ? "…" : farm ? "1" : "0"} icon={<Tractor className="h-5 w-5" />} />
            <Stat label={a.dash.totalSensors} value={dataLoading ? "…" : String(sensors.length)} icon={<Radio className="h-5 w-5" />} />
            <Stat label={a.dash.activeSensors} value={dataLoading ? "…" : String(activeSensors)} icon={<Activity className="h-5 w-5" />} />
            <Stat label={a.dash.avgMoisture} value={dataLoading ? "…" : moistureNow == null ? "–" : `${moistureNow}%`} icon={<Droplets className="h-5 w-5" />} />
            <Stat label={a.dash.currentTemp} value={dataLoading ? "…" : tempNow == null ? "–" : `${tempNow}°C`} icon={<Thermometer className="h-5 w-5" />} />
            <Stat label={a.dash.humidity} value={dataLoading ? "…" : humidityNow == null ? "–" : `${humidityNow}%`} icon={<Cloud className="h-5 w-5" />} />
          </div>
        </div>

        <section className="grid gap-6 lg:grid-cols-2">
          <div className="card p-6">
            <h3 className="text-lg font-black text-[var(--forest)]">{a.dash.farmOverview}</h3>
            <div className="mt-3">
              {dataLoading ? <p className="rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">{a.dash.loading}</p> : farm ? (
                <dl className="grid gap-2 text-sm sm:grid-cols-2">
                  {([[a.labels.farm, farm.farm_name],[a.labels.crop, farm.crop_name],[a.labels.soilType, farm.soil_type],[a.labels.location, [...new Set([farm.farm_location, farm.village, farm.district, farm.state].map((p) => (p || "").trim()).filter(Boolean))].join(", ")],[a.labels.area, `${farm.farm_area || "–"} ${farm.area_unit || ""}`.trim()],[a.labels.growthStage, farm.growth_stage || "–"]] as [string,string][]).map(([k, v]) => (
                    <div key={k} className="rounded-lg bg-[var(--cream)] p-3"><dt className="font-bold text-[var(--forest)]">{k}</dt><dd className="text-[var(--ink)]/85">{String(v || "–")}</dd></div>
                  ))}
                </dl>
              ) : null}
            </div>
          </div>

          <div className="card p-6">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-black text-[var(--forest)] flex items-center gap-2"><Cloud className="h-5 w-5" />{a.dash.weatherOverview}</h3>
              {farm?.id && <button onClick={() => fetchWeather(true)} disabled={weatherLoading} className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--forest)]/20 px-3 py-2 text-sm font-semibold text-[var(--forest)] hover:bg-[var(--leaf-light)] min-h-10 disabled:opacity-60"><RefreshCw size={15} className={weatherLoading ? "animate-spin" : ""} />{a.dash.refresh}</button>}
            </div>
            <div className="mt-3 min-h-[220px]">
              {dataLoading ? <p className="rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">{a.dash.loading}</p>
              : !farm ? <p className="rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">{a.dash.noFarmWeather}</p>
              : weatherLoading && !weather ? <p className="rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">{a.dash.loadingWeather}</p>
              : !weather ? <div className="rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900"><p>{weatherError || a.dash.weatherUnavailable}</p><p className="mt-1 text-xs font-medium text-amber-900/80">{a.dash.weatherHint}</p></div>
              : <div>
                  {weatherError && <p className="mb-3 rounded-lg bg-amber-50 p-2 text-xs font-semibold text-amber-900">{weatherError}</p>}
                  {weatherSavedAt && <p className="mb-3 rounded-lg bg-amber-50 p-2 text-xs font-semibold text-amber-900">{fmt(x.weather.saved, { time: new Date(weatherSavedAt).toLocaleString() })}</p>}
                  <div className="rounded-2xl bg-[var(--leaf-light)] p-4">
                    <div className="text-sm font-semibold text-[var(--forest)]/80">{weather.city}{weather.country ? `, ${weather.country}` : ""}</div>
                    <div className="mt-1 text-3xl font-black text-[var(--forest)] flex items-center gap-2"><Thermometer className="h-7 w-7" />{Math.round(weather.temperature)}°C</div>
                    <div className="text-sm capitalize text-[var(--ink)]/80">{weather.description} · feels like {Math.round(weather.feelsLike)}°C</div>
                    <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
                      <MiniStat icon={<Droplets size={16} />} label={a.dash.humidity} value={`${weather.humidity}%`} />
                      <MiniStat icon={<Wind size={16} />} label={a.labels.wind} value={`${weather.windSpeed} m/s`} />
                      <MiniStat icon={<CloudRain size={16} />} label={a.labels.rain1h} value={typeof weather.rainMm === "number" ? `${weather.rainMm} mm` : "–"} />
                    </div>
                    <div className="mt-2 text-xs text-[var(--ink)]/60">{a.labels.updated}: {new Date(weather.fetchedAt).toLocaleString()}</div>
                  </div>
                  {forecast.length > 0 && <div className="mt-3 grid gap-2 sm:grid-cols-2">{forecast.map((f) => (<div key={f.dt} className="rounded-xl border border-[var(--leaf)]/15 p-3 text-sm"><div className="font-semibold text-[var(--forest)]">{new Date(f.dtTxt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div><div className="capitalize text-[var(--ink)]/80">{f.description}</div><div>{Math.round(f.temp)}°C · {a.labels.rain1h} {Math.round((f.pop || 0) * 100)}%</div></div>))}</div>}
                </div>}
            </div>
          </div>

          <div className="card p-6">
            <h3 className="text-lg font-black text-[var(--forest)]">{a.dash.sensorMonitoring}</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 text-sm">
              <Info label={a.dash.latestMoisture} value={moistureNow == null ? "–" : `${moistureNow}%`} />
              <Info label={a.dash.latestTemp} value={tempNow == null ? "–" : `${tempNow}°C`} />
              <Info label={a.dash.latestHumidity} value={humidityNow == null ? "–" : `${humidityNow}%`} />
              <Info label={a.dash.lastReading} value={summary?.counts?.lastReadingAt ? new Date(summary.counts.lastReadingAt).toLocaleString() : "–"} />
            </div>
            {sensors.length > 0 && <div className="mt-4"><h4 className="text-sm font-bold text-[var(--forest)] mb-2">{a.dash.registeredSensors}</h4><div className="grid gap-2">{sensors.slice(0, 4).map((s) => (<div key={s.id} className="flex items-center justify-between rounded-xl border border-[var(--leaf)]/15 p-3 text-sm"><div><div className="font-semibold">{s.sensor_name}</div><div className="text-[var(--ink)]/70">{s.sensor_id} · {s.sensor_type}</div></div><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${s.status === "active" ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-700"}`}>{s.status}</span></div>))}</div></div>}
          </div>

          <div className="card p-6">
            <h3 className="text-lg font-black text-[var(--forest)]">{a.dash.irrigationOverview}</h3>
            <div className="mt-3 grid gap-3 text-sm">
              <Info label={a.dash.soilMoisture} value={moistureLevel} />
              <Info label={a.dash.waterReq} value={waterReq} />
              <div className="rounded-xl bg-[var(--leaf-light)] p-4"><div className="text-xs font-semibold text-[var(--forest)]/80">{a.dash.recommendation}</div><div className="mt-1 font-bold text-[var(--ink)]">{rec}</div></div>
            </div>
          </div>
        </section>

        <div className="card p-6">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-lg font-black text-[var(--forest)]">Sensor history</h3>
            <span className="text-xs font-semibold text-[var(--ink)]/60">Recent readings</span>
          </div>
          {historyLoading ? <p className="mt-3 rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold">{a.dash.loading}</p> : (() => {
            const showExample = history.length === 0;
            const rows = showExample ? exampleHistory() : history;
            return (
              <div className="mt-3">
                {showExample && <p className="mb-3 rounded-lg border border-dashed border-[var(--leaf)]/40 bg-[var(--leaf-light)] p-3 text-xs font-semibold text-[var(--forest)]">Example sensor history (no stored readings yet). Submit readings from Sensor Data Input to see your real history here. Example: SENSOR-001 moisture 42%, temp 29°C, humidity 68%.</p>}
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead><tr className="border-b text-left text-[var(--forest)]"><th className="py-2 pr-3">Time</th><th className="py-2 pr-3">Sensor</th><th className="py-2 pr-3">Moisture</th><th className="py-2 pr-3">Temperature</th><th className="py-2 pr-3">Humidity</th></tr></thead>
                    <tbody>{rows.map((r) => {
                      const temp = r.air_temperature ?? r.temperature;
                      return <tr key={String(r.id) + r.recorded_at} className="border-b"><td className="py-2 pr-3 whitespace-nowrap">{new Date(r.recorded_at).toLocaleString()}</td><td className="py-2 pr-3 font-medium">{r.sensor_id || "–"}</td><td className="py-2 pr-3">{r.moisture == null ? "–" : `${r.moisture}%`}</td><td className="py-2 pr-3">{temp == null ? "–" : `${temp}°C`}</td><td className="py-2 pr-3">{r.humidity == null ? "–" : `${r.humidity}%`}</td></tr>;
                    })}</tbody>
                  </table>
                </div>
                <p className="mt-2 text-xs text-[var(--ink)]/60">{showExample ? "Showing 5 example records." : `Showing ${rows.length} recent record(s). Farm: ${farm ? "1" : "0"} · Sensors: ${sensors.length}.`}</p>
              </div>
            );
          })()}
        </div>

        <DashboardExtras hasFarm={!dataLoading && !!farm} />
      </div>
    </AppShell>
  );
}

function Stat({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) { return <div className="rounded-2xl bg-[var(--leaf-light)] p-4 text-[var(--forest)]"><div className="flex items-center gap-2 font-bold"><span>{icon}</span><span className="text-xs sm:text-sm">{label}</span></div><div className="mt-2 text-2xl font-black">{value}</div></div>; }
function MiniStat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) { return <div className="rounded-xl bg-white/70 p-2 text-center"><div className="flex items-center justify-center gap-1 text-[var(--forest)]">{icon}<span className="text-xs font-semibold">{label}</span></div><div className="font-bold text-[var(--forest)] text-sm">{value}</div></div>; }
function Info({ label, value }: { label: string; value: string }) { return <div className="rounded-xl bg-[var(--cream)] p-3"><div className="text-xs font-semibold text-[var(--forest)]/80">{label}</div><div className="mt-1 font-bold text-[var(--ink)]">{value}</div></div>; }
