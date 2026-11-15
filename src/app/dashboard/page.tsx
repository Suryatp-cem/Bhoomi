"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Cloud, CloudRain, Droplets, LogOut, PlusCircle, Radio, RefreshCw, Thermometer, Tractor, Wind } from "lucide-react";
import { Brand } from "@/components/Brand";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { SessionGuard } from "@/components/SessionGuard";
import { useI18n } from "@/lib/i18n";
import { clearAuth } from "@/lib/demoAuth";

type WeatherPayload = {
  city: string;
  country: string;
  temperature: number;
  feelsLike: number;
  humidity: number;
  pressure: number;
  windSpeed: number;
  description: string;
  icon: string;
  fetchedAt: string;
};

type ForecastItem = {
  dt: number;
  dtTxt: string;
  temp: number;
  humidity: number;
  description: string;
  pop: number;
};

export default function DashboardPage() { return <SessionGuard><Dash /></SessionGuard>; }

function Dash() {
  const { t } = useI18n();
  const router = useRouter();
  const [data, setData] = useState<any>(null);
  const [dataLoading, setDataLoading] = useState(true);
  const [weather, setWeather] = useState<WeatherPayload | null>(null);
  const [forecast, setForecast] = useState<ForecastItem[]>([]);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);

  const fetchWeather = useCallback(async () => {
    setWeatherLoading(true);
    try {
      const [wRes, fRes] = await Promise.all([
        fetch("/api/weather", { cache: "no-store" }),
        fetch("/api/weather?forecast=true", { cache: "no-store" }),
      ]);
      const wJson = await wRes.json().catch(() => ({}));
      const fJson = await fRes.json().catch(() => ({}));
      if (!wRes.ok || !wJson?.ok) {
        setWeather(null);
        setWeatherError(wJson?.error || "Unable to load weather right now.");
      } else {
        setWeather(wJson.weather as WeatherPayload);
        setWeatherError(null);
      }
      if (fRes.ok && fJson?.ok && Array.isArray(fJson.forecast?.list)) {
        setForecast((fJson.forecast.list as ForecastItem[]).slice(0, 4));
      } else {
        setForecast([]);
      }
    } catch {
      setWeather(null);
      setForecast([]);
      setWeatherError("Weather service unavailable. Please check your connection and try again.");
    } finally {
      setWeatherLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch("/api/me", { cache: "no-store" });
        const d = await r.json().catch(() => null);
        if (cancelled) return;
        setData(d);
        if (d?.farm?.id) {
          await fetchWeather();
        }
      } catch {
        if (!cancelled) setData(null);
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [fetchWeather]);

  const logout = async () => {
    await fetch("/api/logout", { method: "POST" });
    clearAuth();
    router.replace("/");
  };
  const farmer = data?.farmer;
  const farm = data?.farm;
  const sensors = data?.sensors || [];

  return (
    <div className="min-h-screen bg-[var(--cream)]">
      <header className="bg-[var(--forest)] text-white"><div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
        <Brand light href="/dashboard" />
        <div className="flex items-center gap-2"><LanguageSwitcher /><button onClick={logout} className="inline-flex items-center gap-2 rounded-xl border border-white/25 px-4 py-2.5 text-sm font-bold hover:bg-white/10 min-h-11"><LogOut size={16}/>{t.common.logout}</button></div>
      </div></header>
      <main className="mx-auto max-w-7xl px-4 py-8">
        <div className="card p-6">
          <h1 className="text-2xl font-black text-[var(--forest)] md:text-3xl">{t.dashboard.welcome}, {farmer?.name || "Farmer"}</h1>
          <p className="mt-1 text-sm text-[var(--ink)]/70">{t.common.noFakeData}</p>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <Stat label={t.dashboard.sensorCount} value={dataLoading ? "…" : String(sensors.length)} icon={<Radio className="h-6 w-6"/>} />
            <Stat label={t.dashboard.farmDetails} value={dataLoading ? "…" : (farm ? "1" : "0")} icon={<Tractor className="h-6 w-6"/>} />
            <div className="flex flex-col gap-2"><Link href="/farm-registration" className="btn-outline justify-center"><PlusCircle size={18}/>{t.dashboard.addFarm}</Link><Link href="/sensor-registration" className="btn-primary justify-center"><PlusCircle size={18}/>{t.dashboard.registerSensor}</Link></div>
          </div>
        </div>

        <section className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="card p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xl font-black text-[var(--forest)] flex items-center gap-2"><Cloud className="h-5 w-5"/>Weather (Farm Location)</h2>
              {farm?.id && (
                <button onClick={() => fetchWeather()} disabled={weatherLoading} className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--forest)]/20 px-3 py-2 text-sm font-semibold text-[var(--forest)] hover:bg-[var(--leaf-light)] min-h-10 disabled:opacity-60" aria-label="Refresh weather">
                  <RefreshCw size={15} className={weatherLoading ? "animate-spin" : ""}/>Refresh
                </button>
              )}
            </div>
            <div className="mt-3 min-h-[260px]">
              {dataLoading ? (
                <p className="rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">Loading...</p>
              ) : !farm ? (
                <p className="rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">Register a farm to view weather for its location.</p>
              ) : weatherLoading && !weather ? (
                <p className="rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">Loading weather for your farm location...</p>
              ) : weatherError && !weather ? (
                <div className="rounded-xl bg-red-50 p-4 text-sm text-red-800">
                  <p className="font-semibold">Weather unavailable</p>
                  <p className="mt-1">{weatherError}</p>
                  <p className="mt-2 text-xs text-red-700">Location used: {[farm.farm_location, farm.village, farm.district, farm.state].filter(Boolean).join(", ") || "Not set"}</p>
                </div>
              ) : weather ? (
                <div>
                  {weatherError && (
                    <p className="mb-3 rounded-lg bg-amber-50 p-2 text-xs font-semibold text-amber-900">Could not refresh: {weatherError}</p>
                  )}
                  <div className="rounded-2xl bg-[var(--leaf-light)] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-[var(--forest)]/80">{weather.city}{weather.country ? `, ${weather.country}` : ""}</div>
                        <div className="text-3xl font-black text-[var(--forest)] flex items-center gap-2"><Thermometer className="h-7 w-7"/>{Math.round(weather.temperature)}°C</div>
                        <div className="text-sm capitalize text-[var(--ink)]/80">{weather.description} · feels like {Math.round(weather.feelsLike)}°C</div>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-sm">
                        <MiniStat icon={<Droplets size={16}/>} label="Humidity" value={`${weather.humidity}%`} />
                        <MiniStat icon={<Wind size={16}/>} label="Wind" value={`${weather.windSpeed} m/s`} />
                        <MiniStat icon={<CloudRain size={16}/>} label="Pressure" value={`${weather.pressure} hPa`} />
                      </div>
                    </div>
                    <div className="mt-2 text-xs text-[var(--ink)]/60">Updated: {new Date(weather.fetchedAt).toLocaleString()}</div>
                  </div>
                  {forecast.length > 0 && (
                    <div className="mt-4">
                      <h3 className="text-sm font-bold text-[var(--forest)] mb-2">Upcoming forecast</h3>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {forecast.map((f) => (
                          <div key={f.dt} className="rounded-xl border border-[var(--leaf)]/15 p-3 text-sm">
                            <div className="font-semibold text-[var(--forest)]">{new Date(f.dtTxt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div>
                            <div className="capitalize">{f.description}</div>
                            <div className="text-[var(--ink)]/80">{Math.round(f.temp)}°C · Humidity {f.humidity}% · Rain {Math.round((f.pop || 0) * 100)}%</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">Weather data not available for this farm yet.</p>
              )}
            </div>
          </div>

          <div className="card p-6"><h2 className="text-xl font-black text-[var(--forest)]">{t.dashboard.farmDetails}</h2>
            <div className="mt-3 min-h-[180px]">
              {dataLoading ? (
                <p className="rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">Loading...</p>
              ) : !farm ? (
                <p className="rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">{t.dashboard.noFarm}</p>
              ) : (
                <dl className="grid gap-2 text-sm sm:grid-cols-2">{[
                  [t.farm.farmName,farm.farm_name],[t.farm.location,farm.farm_location],[t.farm.area,`${farm.farm_area} ${farm.area_unit}`],[t.farm.crop,farm.crop_name],[t.farm.soil,farm.soil_type],[t.farm.plantingDate,farm.planting_date],[t.farm.stage,farm.growth_stage],
                ].map(([k,v])=><div key={String(k)} className="rounded-lg bg-[var(--cream)] p-3"><dt className="font-bold text-[var(--forest)]">{k}</dt><dd>{String(v)}</dd></div>)}</dl>
              )}
            </div>
          </div>

          <div className="card p-6 lg:col-span-2"><h2 className="text-xl font-black text-[var(--forest)]">{t.dashboard.sensors}</h2>
            <div className="mt-3 min-h-[100px]">
              {dataLoading ? (
                <p className="rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">Loading...</p>
              ) : sensors.length===0 ? (
                <p className="rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">{t.dashboard.noSensors}</p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">{sensors.map((s:any)=>(<div key={s.id} className="rounded-xl border border-[var(--leaf)]/15 p-4"><div className="flex items-start justify-between gap-2"><div><div className="font-bold">{s.sensor_name}</div><div className="text-sm text-[var(--ink)]/70">{s.sensor_id} · {s.sensor_type}</div></div><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${s.status==='active'?'bg-green-100 text-green-800':'bg-gray-100 text-gray-700'}`}>{s.status==='active'?t.sensor.active:t.sensor.inactive}</span></div><div className="mt-2 text-sm">{t.sensor.location}: {s.sensor_location} · {t.sensor.installDate}: {s.installation_date}</div></div>))}</div>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
function Stat({ label, value, icon }: { label:string; value:string; icon: React.ReactNode }) { return <div className="rounded-2xl bg-[var(--leaf-light)] p-4 text-[var(--forest)]"><div className="flex items-center gap-2 font-bold"><span>{icon}</span><span className="text-sm">{label}</span></div><div className="mt-2 text-3xl font-black">{value}</div></div>; }
function MiniStat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) { return <div className="rounded-xl bg-white/70 p-2 text-center"><div className="flex items-center justify-center gap-1 text-[var(--forest)]">{icon}<span className="text-xs font-semibold">{label}</span></div><div className="font-bold text-[var(--forest)]">{value}</div></div>; }
