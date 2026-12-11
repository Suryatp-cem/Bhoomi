"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Cloud, CloudRain, Droplets, MapPin, RefreshCw, Thermometer, Wind } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { FarmSelector, FarmSelectorOption } from "@/components/FarmSelector";
import { TrendChart } from "@/components/TrendChart";

type WeatherNow = {
  city?: string; country?: string; temperature: number; feelsLike: number; humidity: number;
  pressure?: number; windSpeed?: number; description?: string; fetchedAt?: string; rainMm?: number;
};
type ForecastItem = { dt?: number; dtTxt?: string; temp: number; humidity?: number; description?: string; pop?: number; rainMm?: number };
type Farm = { farm_name?: string; farm_location?: string; village?: string; district?: string; state?: string; crop_name?: string; planting_date?: string };
type CropRecord = { id: number; farm_name?: string; crop_name?: string; location?: string; planting_date?: string; growth_stage?: string; soil_type?: string };

type WeatherState = { loading: boolean; weather: WeatherNow | null; forecast: ForecastItem[]; error: string | null; stale: boolean; savedAt: string | null; resolved?: string };

function normLoc(parts: (string | undefined | null)[]) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const t = (p || "").trim();
    if (!t) continue;
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out.join(", ");
}

export default function WeatherPage() { return <SessionGuard><Page /></SessionGuard>; }
function Page() {
  const [farm, setFarm] = useState<Farm | null>(null);
  const [crops, setCrops] = useState<CropRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [states, setStates] = useState<Record<string, WeatherState>>({});
  const [requested, setRequested] = useState<Record<string, boolean>>({});
  const [nowMs] = useState(() => Date.now());

  const sections = useMemo(() => {
    const currentLocation = farm ? normLoc([farm.farm_location, farm.village, farm.district, farm.state]) : "";
    const recordSig = (r: { farm_name?: string; location?: string; crop_name?: string; planting_date?: string }) =>
      [r.farm_name, r.location, r.crop_name, r.planting_date].map((v) => (v || "").trim().toLowerCase()).join("||");
    const list: Array<{ key: string; title: string; location: string; subtitle: string; isCurrent: boolean; recordId?: number }> = [];
    const currentSig = farm ? recordSig({ farm_name: farm.farm_name, location: currentLocation, crop_name: farm.crop_name, planting_date: farm.planting_date }) : "";
    if (farm) {
      list.push({
        key: "current-farm",
        title: farm.farm_name || "Current farm",
        location: currentLocation,
        subtitle: [farm.crop_name, farm.planting_date].filter(Boolean).join(" · ") + (currentLocation ? " · Current saved location" : ""),
        isCurrent: true,
      });
    }
    for (const r of crops) {
      const loc = normLoc([(r.location || "").trim() ? r.location : undefined]);
      const sig = recordSig({ farm_name: r.farm_name, location: loc, crop_name: r.crop_name, planting_date: r.planting_date });
      if (farm && sig && sig === currentSig) continue;
      list.push({
        key: `hist-${r.id}-${sig}`,
        title: r.farm_name || farm?.farm_name || "Farm record",
        location: loc,
        subtitle: [r.crop_name, r.planting_date, r.growth_stage].filter(Boolean).join(" · ") + (loc ? " · Saved record location" : ""),
        isCurrent: false,
        recordId: r.id,
      });
    }
    const seen = new Set<string>();
    return list.filter((s) => {
      if (seen.has(s.key)) return false;
      seen.add(s.key);
      return true;
    });
  }, [farm, crops]);

  const loadWeather = useCallback(async (key: string, location: string, isCurrent: boolean, refresh = false, recordId?: number) => {
    setRequested((p) => ({ ...p, [key]: true }));
    setStates((p) => ({ ...p, [key]: { ...(p[key] || { weather: null, forecast: [], error: null, stale: false, savedAt: null }), loading: true } }));
    try {
      let wUrl: string; let fUrl: string;
      if (isCurrent) {
        const q = refresh ? "refresh=true" : "";
        wUrl = `/api/weather?${q}`; fUrl = `/api/weather?forecast=true&${q}`;
      } else if (recordId != null) {
        const q = `farmRecordId=${recordId}${refresh ? "&refresh=true" : ""}`;
        wUrl = `/api/weather?${q}`; fUrl = `/api/weather?forecast=true&${q}`;
      } else {
        const loc = encodeURIComponent(location || "");
        if (!loc) {
          setStates((p) => ({ ...p, [key]: { loading: false, weather: null, forecast: [], error: "No location saved for this record.", stale: false, savedAt: null } }));
          return;
        }
        wUrl = `/api/weather?location=${loc}`; fUrl = `/api/weather?forecast=true&location=${loc}`;
      }
      const [wRes, fRes] = await Promise.all([fetch(wUrl, { cache: "no-store" }), fetch(fUrl, { cache: "no-store" })]);
      const w = await wRes.json().catch(() => ({}));
      const f = await fRes.json().catch(() => ({}));
      if (!wRes.ok || !w.ok) {
        setStates((p) => ({ ...p, [key]: { loading: false, weather: null, forecast: [], error: typeof w?.error === "string" ? w.error : "Unable to load weather for this location.", stale: false, savedAt: null } }));
      } else {
        const staleMsg = w.stale && typeof w.staleReason === "string" ? w.staleReason : (w.stale ? "Showing last saved weather." : null);
        setStates((p) => ({ ...p, [key]: { loading: false, weather: w.weather as WeatherNow, forecast: f?.ok && Array.isArray(f?.forecast?.list) ? (f.forecast.list as ForecastItem[]) : [], error: staleMsg, stale: !!w.stale, savedAt: w.savedAt ? String(w.savedAt) : null, resolved: typeof w.resolvedLocation === "string" ? w.resolvedLocation : undefined } }));
      }
    } catch {
      setStates((p) => ({ ...p, [key]: { loading: false, weather: null, forecast: [], error: "Weather service unavailable. Check connection and try again.", stale: false, savedAt: null } }));
    }
  }, []);

  const loadBase = useCallback(async () => {
    setLoading(true);
    try {
      const [me, ch] = await Promise.all([fetch("/api/me", { cache: "no-store" }), fetch("/api/crop-history", { cache: "no-store" })]);
      const meJ = await me.json().catch(() => null);
      const chJ = await ch.json().catch(() => null);
      setFarm((meJ?.farm as Farm) || null);
      setCrops(chJ?.ok && Array.isArray(chJ.crops) ? (chJ.crops as CropRecord[]) : []);
    } catch {
      setFarm(null); setCrops([]);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { const t = setTimeout(() => { void loadBase(); }, 0); return () => clearTimeout(t); }, [loadBase]);

  const activeOpenId = openId && sections.some((s) => s.key === openId) ? openId : (sections[0]?.key ?? null);

  useEffect(() => {
    if (!activeOpenId) return;
    const sec = sections.find((s) => s.key === activeOpenId);
    if (!sec || requested[activeOpenId]) return;
    const t = setTimeout(() => { void loadWeather(sec.key, sec.location, sec.isCurrent, sec.isCurrent, sec.recordId); }, 0);
    return () => clearTimeout(t);
  }, [activeOpenId, sections, requested, loadWeather]);

  const selectorOptions: FarmSelectorOption[] = useMemo(
    () =>
      sections.map((s) => ({
        id: s.key,
        farm_name: s.title,
        crop_name: s.isCurrent ? `${farm?.crop_name || "Current farm"}` : (crops.find((c) => c.id === s.recordId)?.crop_name || "Saved record"),
        location: s.location || null,
      })),
    [sections, farm?.crop_name, crops],
  );

  const selectedSection = sections.find((s) => s.key === activeOpenId) || null;
  const st = selectedSection ? states[selectedSection.key] : undefined;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="card p-6">
          <h2 className="text-xl font-bold text-[var(--text-primary)]">Weather information</h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">Select a farm below to view weather for that farm record’s saved location. Weather area/city name comes from the weather provider and may differ slightly from the place name you entered.</p>
        </div>

        {loading && <p className="rounded-md bg-[var(--obsidian-card-hi)] p-4 text-sm font-semibold text-[var(--text-secondary)] border border-[var(--obsidian-border)]">Loading farms...</p>}
        {!loading && sections.length === 0 && (
          <p className="rounded-md bg-[var(--gold)]/10 p-4 text-sm font-semibold text-[var(--gold)] border border-[var(--gold)]/30">Register a farm to view weather information.</p>
        )}

        {!loading && sections.length > 0 && (
          <>
            <FarmSelector
              farms={selectorOptions}
              selectedFarmId={activeOpenId}
              allowDeselect={false}
              onSelect={(id) => {
                if (id != null) setOpenId(String(id));
              }}
            />

            {selectedSection && (
              <div className="card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--obsidian-border)] p-5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-lg font-bold text-[var(--text-primary)]">
                      <MapPin size={18} />
                      {selectedSection.title}
                      {selectedSection.isCurrent ? (
                        <span className="rounded-full bg-[var(--gold)]/20 px-2 py-0.5 text-xs font-bold text-[var(--gold)]">Current farm</span>
                      ) : (
                        <span className="rounded-full bg-[var(--obsidian-card-hi)] px-2 py-0.5 text-xs font-bold text-[var(--text-secondary)]">Saved record</span>
                      )}
                    </div>
                    <div className="mt-1 text-sm text-[var(--text-secondary)]">
                      <span className="font-semibold">Saved location:</span> {selectedSection.location || "No location saved"}
                    </div>
                    {selectedSection.subtitle ? <div className="mt-0.5 text-xs text-[var(--text-muted)]">{selectedSection.subtitle}</div> : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadWeather(selectedSection.key, selectedSection.location, selectedSection.isCurrent, true, selectedSection.recordId)}
                    className="btn-outline inline-flex min-h-9 items-center gap-1 px-3 py-1.5 text-xs shrink-0"
                  >
                    <RefreshCw size={14} className={st?.loading ? "animate-spin" : ""} />Refresh
                  </button>
                </div>
                <div className="p-5 pt-4">
                  {!selectedSection.location ? (
                    <p className="rounded-md bg-[var(--gold)]/10 p-4 text-sm font-semibold text-[var(--gold)] border border-[var(--gold)]/30">This record has no saved location. Update farm/location details and save to fetch weather.</p>
                  ) : st?.loading || !st ? (
                    <p className="rounded-md bg-[var(--obsidian-card-hi)] p-4 text-sm font-semibold text-[var(--text-secondary)] border border-[var(--obsidian-border)]">Loading weather for “{selectedSection.location}”...</p>
                  ) : st.error && !st.weather ? (
                    <div className="rounded-md border border-[var(--gold)]/30 bg-[var(--gold)]/10 p-4 text-sm text-[var(--gold)]">
                      <p className="font-semibold">{st.error}</p>
                      <p className="mt-1 text-[var(--text-secondary)]">Saved location: {selectedSection.location}. Check spelling/details, ensure weather API is configured, and refresh.</p>
                    </div>
                  ) : st.weather ? (
                    <WeatherDetail savedLocation={selectedSection.location} weather={st.weather} forecast={st.forecast} error={st.error} stale={st.stale} savedAt={st.savedAt} resolved={st.resolved} nowMs={nowMs} />
                  ) : (
                    <p className="rounded-md bg-[var(--gold)]/10 p-4 text-sm font-semibold text-[var(--gold)] border border-[var(--gold)]/30">Weather data not available for this location.</p>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}

function WeatherDetail({ savedLocation, weather, forecast, error, stale, savedAt, resolved, nowMs }: { savedLocation: string; weather: WeatherNow; forecast: ForecastItem[]; error: string | null; stale: boolean; savedAt: string | null; resolved?: string; nowMs: number }) {
  const tempPoints = forecast.map((f) => ({ t: f.dtTxt || new Date((f.dt || 0) * 1000).toISOString(), value: typeof f.temp === "number" ? f.temp : null }));
  const rainPoints = forecast.map((f) => ({ t: f.dtTxt || new Date((f.dt || 0) * 1000).toISOString(), value: typeof f.rainMm === "number" ? f.rainMm : (typeof f.pop === "number" ? Math.round(f.pop * 100) / 10 : null) }));
  const from = tempPoints.length ? new Date(tempPoints[0].t).getTime() : nowMs;
  const to = tempPoints.length ? new Date(tempPoints[tempPoints.length - 1].t).getTime() : nowMs + 86400000;
  const weatherArea = resolved || [weather.city, weather.country].filter(Boolean).join(", ");
  return (
    <div className="space-y-4">
      {stale && (error || savedAt) && (
        <p className="rounded-md bg-[var(--gold)]/10 p-3 text-xs font-semibold text-[var(--gold)] border border-[var(--gold)]/30">
          {error || "Showing last saved weather."}{savedAt ? ` (saved ${new Date(savedAt).toLocaleString()})` : ""} Refresh to fetch latest for this location.
        </p>
      )}
      <div className="rounded-2xl bg-[var(--obsidian-card-hi)] p-5 border border-[var(--obsidian-border)]">
        <div className="text-sm font-bold text-[var(--text-secondary)]">Saved location: {savedLocation}</div>
        {weatherArea && weatherArea.toLowerCase() !== savedLocation.toLowerCase() && (
          <div className="mt-0.5 text-xs text-[var(--text-muted)]">Weather provider area: {weatherArea}</div>
        )}
        <div className="mt-2 flex items-center gap-2 text-3xl font-bold text-[var(--text-primary)]"><Thermometer className="h-7 w-7" />{Math.round(weather.temperature)}°C</div>
        <div className="text-sm capitalize text-[var(--text-secondary)]">{weather.description} · feels like {Math.round(weather.feelsLike)}°C</div>
        <div className="mt-4 grid gap-2 sm:grid-cols-4 text-sm">
          <Mini icon={<Droplets size={16} />} label="Humidity" value={`${weather.humidity}%`} />
          <Mini icon={<CloudRain size={16} />} label="Rainfall (1h)" value={typeof weather.rainMm === "number" ? `${weather.rainMm} mm` : "–"} />
          <Mini icon={<Wind size={16} />} label="Wind speed" value={weather.windSpeed != null ? `${weather.windSpeed} m/s` : "–"} />
          <Mini icon={<Cloud size={16} />} label="Pressure" value={weather.pressure != null ? `${weather.pressure} hPa` : "–"} />
        </div>
        <div className="mt-2 text-xs text-[var(--text-muted)]">Last updated: {new Date(weather.fetchedAt || nowMs).toLocaleString()}</div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-md border border-[var(--obsidian-border)] p-4">
          <h4 className="font-bold text-[var(--text-primary)]">Forecast (temperature trend)</h4>
          {forecast.length === 0 ? <p className="mt-2 text-sm text-[var(--text-secondary)] bg-[var(--obsidian-card-hi)] rounded-lg p-3">Forecast not available for this location.</p> : <div className="mt-2"><TrendChart points={tempPoints} from={from} to={to} unit="°C" label="Forecast temperature" color="var(--gold)" emptyText="No forecast data to plot." /></div>}
        </div>
        <div className="rounded-md border border-[var(--obsidian-border)] p-4">
          <h4 className="font-bold text-[var(--text-primary)]">Forecast rainfall / precipitation chance</h4>
          {forecast.length === 0 ? <p className="mt-2 text-sm text-[var(--text-secondary)] bg-[var(--obsidian-card-hi)] rounded-lg p-3">Forecast not available for this location.</p> : <div className="mt-2"><TrendChart points={rainPoints} from={from} to={to} unit="" label="Rainfall / chance" color="var(--sage)" yMin={0} emptyText="No forecast data to plot." /></div>}
        </div>
      </div>
      {forecast.length > 0 && (
        <div className="overflow-x-auto rounded-md border border-[var(--obsidian-border)] p-4">
          <h4 className="font-bold text-[var(--text-primary)]">Forecast details</h4>
          <table className="mt-2 min-w-full text-sm"><thead><tr className="border-b text-left text-[var(--text-secondary)]"><th className="py-2 pr-3">Time</th><th className="py-2 pr-3">Condition</th><th className="py-2 pr-3">Temp</th><th className="py-2 pr-3">Humidity</th><th className="py-2 pr-3">Rain chance</th><th className="py-2 pr-3">Rainfall</th></tr></thead>
            <tbody>{forecast.map((f, i) => (<tr key={f.dt || i} className="border-b border-[var(--obsidian-border)]"><td className="py-2 pr-3">{new Date(f.dtTxt || (f.dt || 0) * 1000).toLocaleString()}</td><td className="py-2 pr-3 capitalize">{f.description || "–"}</td><td className="py-2 pr-3">{Math.round(f.temp)}°C</td><td className="py-2 pr-3">{f.humidity}%</td><td className="py-2 pr-3">{Math.round((f.pop || 0) * 100)}%</td><td className="py-2 pr-3">{f.rainMm != null ? `${f.rainMm} mm` : "–"}</td></tr>))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Mini({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) { return <div className="rounded-md bg-[var(--obsidian-card-hi)] p-3 border border-[var(--obsidian-border)]"><div className="flex items-center gap-1 text-[var(--text-secondary)]">{icon}<span className="text-xs font-semibold">{label}</span></div><div className="mt-1 font-bold text-[var(--text-primary)]">{value}</div></div>; }
