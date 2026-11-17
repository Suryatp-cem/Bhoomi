"use client";
import { useCallback, useEffect, useState } from "react";
import { Cloud, CloudRain, Droplets, RefreshCw, Thermometer, Wind } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { TrendChart } from "@/components/TrendChart";
import { extraDicts, fmt } from "@/translations/dashboardExtras";
import { useI18n } from "@/lib/i18n";

type WeatherNow = {
  city?: string; country?: string; temperature: number; feelsLike: number; humidity: number;
  pressure?: number; windSpeed?: number; description?: string; fetchedAt?: string; rainMm?: number;
};
type ForecastItem = { dt?: number; dtTxt?: string; temp: number; humidity?: number; description?: string; pop?: number; rainMm?: number };

export default function WeatherPage() { return <SessionGuard><Page /></SessionGuard>; }
function Page() {
  const { lang } = useI18n();
  const x = extraDicts[lang];
  const [farm, setFarm] = useState<{ farm_name?: string; farm_location?: string; village?: string; district?: string; state?: string } | null>(null);
  const [weather, setWeather] = useState<WeatherNow | null>(null);
  const [forecast, setForecast] = useState<ForecastItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [nowMs] = useState(() => Date.now());
  const farmLocation = farm ? [...new Set([farm.farm_location, farm.village, farm.district, farm.state].map((p) => (p || "").trim()).filter(Boolean))].join(", ") : "";

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const q = refresh ? "refresh=true" : "";
      const [me, wRes, fRes] = await Promise.all([
        fetch("/api/me", { cache: "no-store" }),
        fetch(`/api/weather?${q}`, { cache: "no-store" }),
        fetch(`/api/weather?forecast=true&${q}`, { cache: "no-store" }),
      ]);
      const meJ = await me.json().catch(() => null);
      setFarm((meJ?.farm as { farm_name?: string; farm_location?: string; village?: string; district?: string; state?: string }) || null);
      const w = await wRes.json().catch(() => ({}));
      const f = await fRes.json().catch(() => ({}));
      if (!wRes.ok || !w.ok) {
        setWeather(null);
        setError(typeof w?.error === "string" ? w.error : "Unable to load weather.");
        setErrorCode(typeof w?.code === "string" ? w.code : null);
      } else {
        setWeather(w.weather as WeatherNow);
        setError(w.stale && typeof w.staleReason === "string" ? w.staleReason : null);
        setErrorCode(null);
        setSavedAt(w.savedAt ? (w.savedAt as string) : (w.stale ? (w.savedAt as string) : null));
      }
      setForecast(f?.ok && Array.isArray(f?.forecast?.list) ? (f.forecast.list as ForecastItem[]) : []);
    } catch {
      setError("Weather service unavailable.");
      setErrorCode("network");
      setWeather(null);
      setForecast([]);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
    const onFocus = () => { if (!document.hidden) void load(true); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [load]);

  const tempPoints = forecast.map((f) => ({ t: f.dtTxt || new Date((f.dt || 0) * 1000).toISOString(), value: typeof f.temp === "number" ? f.temp : null }));
  const rainPoints = forecast.map((f) => ({ t: f.dtTxt || new Date((f.dt || 0) * 1000).toISOString(), value: typeof f.rainMm === "number" ? f.rainMm : (typeof f.pop === "number" ? Math.round(f.pop * 100) / 10 : null) }));
  const from = tempPoints.length ? new Date(tempPoints[0].t).getTime() : nowMs;
  const to = tempPoints.length ? new Date(tempPoints[tempPoints.length - 1].t).getTime() : nowMs + 86400000;

  const forecastReason = error
    ? "Forecast is unavailable because the weather request failed (same issue as current weather above). Fix the API key/configuration and refresh."
    : "Forecast not available for this farm/location (no forecast data returned).";

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="card p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-black text-[var(--forest)]">Current weather</h2>
              <p className="text-sm text-[var(--ink)]/70">Weather for the current farm location.</p>
              {farm && <p className="mt-1 text-sm font-semibold text-[var(--forest)]">{farm.farm_name || "Farm"}{farmLocation ? ` · ${farmLocation}` : ""}</p>}
            </div>
            <button onClick={() => load(true)} disabled={loading} className="btn-outline"><RefreshCw size={16} className={loading ? "animate-spin" : ""} />Refresh</button>
          </div>
          {!farm ? (
            <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">Register a farm to view weather.</p>
          ) : loading && !weather ? (
            <p className="mt-4 rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold">Loading...</p>
          ) : error && !weather ? (
            <div className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-800">
              <p className="font-semibold">{error}</p>
              <ul className="mt-2 list-disc pl-5 space-y-1 text-red-800/90">
                {errorCode === "unauthorized" && <li><b>401 Unauthorized</b>: the API key in <code>.env.local</code> is invalid, inactive, or restricted. Use a valid key from your OpenWeatherMap account, save it as <code>OPENWEATHER_API_KEY</code>, then restart the dev server and refresh.</li>}
                {errorCode === "missing_api_key" && <li>Add a real OpenWeatherMap API key to <code>OPENWEATHER_API_KEY</code> in <code>.env.local</code> and restart the dev server.</li>}
                <li>Ensure the farm has a valid location (village/district/state or coordinates) so it can be geocoded.</li>
                <li>Weather/forecast cannot be shown until a successful API response is received (or cached saved weather exists for this farm).</li>
              </ul>
            </div>
          ) : weather ? (
            <div className="mt-4">
              {savedAt && <p className="mb-3 rounded-lg bg-amber-50 p-2 text-xs font-semibold text-amber-900">{fmt(x.weather.saved, { time: new Date(savedAt).toLocaleString() })}</p>}
              <div className="rounded-2xl bg-[var(--leaf-light)] p-5">
                <div className="text-sm font-semibold text-[var(--forest)]/80">{weather.city}{weather.country ? `, ${weather.country}` : ""}</div>
                <div className="mt-1 flex items-center gap-2 text-3xl font-black text-[var(--forest)]"><Thermometer className="h-7 w-7" />{Math.round(weather.temperature)}°C</div>
                <div className="text-sm capitalize text-[var(--ink)]/80">{weather.description} · feels like {Math.round(weather.feelsLike)}°C</div>
                <div className="mt-4 grid gap-2 sm:grid-cols-4 text-sm">
                  <Mini icon={<Droplets size={16} />} label="Humidity" value={`${weather.humidity}%`} />
                  <Mini icon={<CloudRain size={16} />} label="Rainfall (1h)" value={typeof weather.rainMm === "number" ? `${weather.rainMm} mm` : "–"} />
                  <Mini icon={<Wind size={16} />} label="Wind speed" value={weather.windSpeed != null ? `${weather.windSpeed} m/s` : "–"} />
                  <Mini icon={<Cloud size={16} />} label="Pressure" value={weather.pressure != null ? `${weather.pressure} hPa` : "–"} />
                </div>
                <div className="mt-2 text-xs text-[var(--ink)]/60">Last updated: {new Date(weather.fetchedAt || nowMs).toLocaleString()}</div>
              </div>
            </div>
          ) : (
            <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">Weather data not available.</p>
          )}
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <div className="card p-6">
            <h3 className="text-lg font-black text-[var(--forest)]">Forecast (temperature trend)</h3>
            {forecast.length === 0 ? (
              <p className="mt-3 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">{forecastReason}</p>
            ) : (
              <div className="mt-3"><TrendChart points={tempPoints} from={from} to={to} unit="°C" label="Forecast temperature" color="#8b5a2b" emptyText="No forecast data to plot." /></div>
            )}
          </div>
          <div className="card p-6">
            <h3 className="text-lg font-black text-[var(--forest)]">Forecast rainfall / precipitation chance</h3>
            {forecast.length === 0 ? (
              <p className="mt-3 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">{forecastReason}</p>
            ) : (
              <div className="mt-3"><TrendChart points={rainPoints} from={from} to={to} unit="" label="Rainfall / chance" color="#2f80ed" yMin={0} emptyText="No forecast data to plot." /></div>
            )}
          </div>
        </div>

        {forecast.length > 0 && (
          <div className="card p-6 overflow-x-auto">
            <h3 className="text-lg font-black text-[var(--forest)]">Forecast details</h3>
            <table className="mt-3 min-w-full text-sm"><thead><tr className="border-b text-left text-[var(--forest)]"><th className="py-2 pr-3">Time</th><th className="py-2 pr-3">Condition</th><th className="py-2 pr-3">Temp</th><th className="py-2 pr-3">Humidity</th><th className="py-2 pr-3">Rain chance</th><th className="py-2 pr-3">Rainfall</th></tr></thead>
              <tbody>{forecast.map((f, i) => (<tr key={f.dt || i} className="border-b"><td className="py-2 pr-3">{new Date(f.dtTxt || (f.dt || 0) * 1000).toLocaleString()}</td><td className="py-2 pr-3 capitalize">{f.description || "–"}</td><td className="py-2 pr-3">{Math.round(f.temp)}°C</td><td className="py-2 pr-3">{f.humidity}%</td><td className="py-2 pr-3">{Math.round((f.pop || 0) * 100)}%</td><td className="py-2 pr-3">{f.rainMm != null ? `${f.rainMm} mm` : "–"}</td></tr>))}</tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}
function Mini({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) { return <div className="rounded-xl bg-white/70 p-3"><div className="flex items-center gap-1 text-[var(--forest)]">{icon}<span className="text-xs font-semibold">{label}</span></div><div className="mt-1 font-bold text-[var(--forest)]">{value}</div></div>; }
