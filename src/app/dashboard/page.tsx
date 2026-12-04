"use client";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Calendar, CheckCircle2, Cloud, Droplets, Radio, Thermometer, Tractor, Activity } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { DashboardExtras } from "@/components/DashboardExtras";
import { FarmSelector } from "@/components/FarmSelector";
import { SarvamSpeakButton } from "@/components/SarvamVoiceControls";
import { useI18n } from "@/lib/i18n";

type Sensor = { id: number | string; sensor_name?: string; sensor_id?: string; sensor_type?: string; status?: string };
type Farm = { id?: number; farm_name?: string; crop_name?: string; soil_type?: string; farm_location?: string; village?: string; district?: string; state?: string; farm_area?: string | number; area_unit?: string; growth_stage?: string; planting_date?: string };
type CropRecord = { id: number; farm_name?: string; crop_name?: string; planting_date?: string; growth_stage?: string; soil_type?: string; farm_area?: string; area_unit?: string; location?: string };
type MeData = { farmer?: { name?: string }; farm?: Farm | null; sensors?: Sensor[] } | null;
type SummaryData = { latest?: { moisture?: { value?: number }; air_temperature?: { value?: number }; soil_temperature?: { value?: number }; humidity?: { value?: number } }; level?: string; counts?: { lastReadingAt?: string } } | null;
type HistoryReading = { id: number | string; sensor_id?: string; moisture?: number | null; air_temperature?: number | null; temperature?: number | null; humidity?: number | null; recorded_at: string; source?: string };
type OverdueSession = { id: number; farm_record_id?: number | null; farm_name?: string | null; crop_name?: string | null; scheduled_date: string; scheduled_time: string; water_litres?: number; next_action?: string | null };

function farmKey(r: { farm_name?: string; location?: string; crop_name?: string; soil_type?: string; planting_date?: string; growth_stage?: string }) {
  return [r.farm_name, r.location, r.crop_name, r.soil_type, r.planting_date, r.growth_stage].map((v) => (v || "").trim().toLowerCase()).join("|");
}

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
  const [data, setData] = useState<MeData>(null);
  const [dataLoading, setDataLoading] = useState(true);
  const [summary, setSummary] = useState<SummaryData>(null);
  const [history, setHistory] = useState<HistoryReading[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [farmRecords, setFarmRecords] = useState<CropRecord[]>([]);
  const [selectedRecordId, setSelectedRecordId] = useState<number | "">("");
  const [overdueSessions, setOverdueSessions] = useState<OverdueSession[]>([]);
  const [completingOverdueId, setCompletingOverdueId] = useState<number | null>(null);

  const needsSelection = farmRecords.length > 1 && selectedRecordId === "";

  const loadDashboard = useCallback(async (cancelledRef?: { current: boolean }, showLoading = false) => {
    if (showLoading) { setDataLoading(true); setHistoryLoading(true); }
    try {
      const qp = selectedRecordId !== "" ? `?farmRecordId=${selectedRecordId}` : "";
      const q = selectedRecordId !== "" ? `&farmRecordId=${selectedRecordId}` : "";
      const [meRes, sumRes, sensRes, histRes, cropRes, overdueRes] = await Promise.all([
        fetch("/api/me", { cache: "no-store" }),
        needsSelection ? Promise.resolve(null) : fetch(`/api/sensors/summary?range=24h${q}`, { cache: "no-store" }),
        needsSelection ? Promise.resolve(null) : fetch(`/api/sensors${qp}`, { cache: "no-store" }),
        needsSelection ? Promise.resolve(null) : fetch(`/api/sensors/readings?limit=8${qp}`, { cache: "no-store" }),
        fetch("/api/crop-history", { cache: "no-store" }),
        fetch(`/api/irrigation-schedule/overdue${qp}`, { cache: "no-store" }),
      ]);
      const d = await meRes.json().catch(() => null);
      const s = await sumRes?.json().catch(() => null);
      const sr = await sensRes?.json().catch(() => null);
      const h = await histRes?.json().catch(() => null);
      const c = await cropRes.json().catch(() => null);
      const ov = await overdueRes.json().catch(() => null);
      if (cancelledRef?.current) return;
      const sensors = Array.isArray(sr?.sensors) ? sr.sensors : (Array.isArray(d?.sensors) ? d.sensors : []);
      setData({ ...(d || {}), sensors, farm: d?.farm ?? null });
      const recs: CropRecord[] = c?.ok && Array.isArray(c.crops) ? c.crops : [];
      setFarmRecords(recs);
      setSelectedRecordId((prev) => (prev === "" && recs.length === 1 ? recs[0].id : prev));
      setSummary(s?.ok ? s : null);
      setHistory(h?.ok && Array.isArray(h.readings) ? h.readings : []);
      setOverdueSessions(ov?.ok && Array.isArray(ov.overdue) ? ov.overdue : []);
    } catch { if (!cancelledRef?.current) { setData(null); setHistory([]); setFarmRecords([]); setOverdueSessions([]); } }
    finally { if (!cancelledRef?.current) { setDataLoading(false); setHistoryLoading(false); } }
  }, [selectedRecordId, needsSelection, farmRecords.length]);

  const markOverdueComplete = async (id: number) => {
    setCompletingOverdueId(id);
    try {
      const res = await fetch(`/api/irrigation-schedule/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "completed" }),
      });
      if (res.ok) await loadDashboard(undefined, false);
    } finally {
      setCompletingOverdueId(null);
    }
  };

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
  const currentLocation = [...new Set([farm?.farm_location, farm?.village, farm?.district, farm?.state].map((p) => (p || "").trim()).filter(Boolean))].join(", ");
  const currentRecord = farm ? { farm_name: farm.farm_name, crop_name: farm.crop_name, planting_date: (farm as { planting_date?: string }).planting_date, growth_stage: farm.growth_stage, soil_type: farm.soil_type, location: currentLocation } : null;
  let farmCountRows = [...farmRecords];
  if (currentRecord) {
    const ck = farmKey(currentRecord);
    if (!farmCountRows.some((r) => farmKey(r) === ck)) farmCountRows = [currentRecord as CropRecord, ...farmCountRows];
  }
  const seenF = new Set<string>();
  farmCountRows = farmCountRows.filter((r) => { const k = farmKey(r); if (seenF.has(k)) return false; seenF.add(k); return true; });
  const farmCount = dataLoading ? "…" : String(farm ? farmCountRows.length : 0);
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
            <Stat label={a.dash.totalFarms} value={farmCount} icon={<Tractor className="h-5 w-5" />} />
            <Stat label={a.dash.totalSensors} value={dataLoading ? "…" : String(sensors.length)} icon={<Radio className="h-5 w-5" />} />
            <Stat label={a.dash.activeSensors} value={dataLoading ? "…" : String(activeSensors)} icon={<Activity className="h-5 w-5" />} />
            <Stat label={a.dash.avgMoisture} value={dataLoading ? "…" : moistureNow == null ? "–" : `${moistureNow}%`} icon={<Droplets className="h-5 w-5" />} />
            <Stat label={a.dash.currentTemp} value={dataLoading ? "…" : tempNow == null ? "–" : `${tempNow}°C`} icon={<Thermometer className="h-5 w-5" />} />
            <Stat label={a.dash.humidity} value={dataLoading ? "…" : humidityNow == null ? "–" : `${humidityNow}%`} icon={<Cloud className="h-5 w-5" />} />
          </div>
        </div>

        {farmRecords.length > 0 && (
          <FarmSelector
            farms={farmRecords}
            selectedFarmId={selectedRecordId}
            onSelect={(id) => setSelectedRecordId(id ?? "")}
          />
        )}
        {needsSelection && <p className="rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">Select a farm above to view its dashboard data.</p>}

        {overdueSessions.length > 0 && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-red-800 text-sm">
                <AlertTriangle className="h-4 w-4 text-red-700" />
                <span>{overdueSessions.length} Overdue / Missed Irrigation Session(s)</span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <SarvamSpeakButton
                  text={`Alert: ${overdueSessions.length} overdue irrigation sessions. ${overdueSessions.slice(0, 3).map((ov) => `${ov.crop_name ?? "Crop"} scheduled on ${ov.scheduled_date} at ${String(ov.scheduled_time ?? "").slice(0, 5)} for ${ov.water_litres ? Math.round(ov.water_litres) + " litres" : "irrigation"}`).join(". ")}.`}
                  language={lang}
                  label="Listen Alert"
                  compact
                />
                <a href="/irrigation-prediction" className="text-xs font-bold text-[var(--forest)] hover:underline">
                  Open Irrigation Management →
                </a>
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {overdueSessions.slice(0, 6).map((ov) => (
                <div key={ov.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-white p-3 text-xs">
                  <div>
                    <div className="font-bold text-red-800">
                      {ov.crop_name ?? "Crop"}{ov.farm_name ? ` · ${ov.farm_name}` : ""}
                    </div>
                    <div className="text-[var(--ink)]/75 mt-0.5">
                      {ov.scheduled_date} {String(ov.scheduled_time ?? "").slice(0, 5)}
                      {ov.water_litres ? ` · ${Math.round(ov.water_litres).toLocaleString("en-IN")} L` : ""}
                    </div>
                    {ov.next_action && <div className="text-[11px] text-[var(--ink)]/65 mt-0.5">{ov.next_action}</div>}
                  </div>
                  <button
                    type="button"
                    disabled={completingOverdueId === ov.id}
                    onClick={() => void markOverdueComplete(ov.id)}
                    className="rounded-lg bg-green-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-green-800 disabled:opacity-50"
                  >
                    {completingOverdueId === ov.id ? "Saving…" : "Mark Complete"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <section className="grid gap-6 lg:grid-cols-2">
          <div className="card p-6">
            <h3 className="text-lg font-black text-[var(--forest)]">{a.dash.farmOverview}</h3>
            <div className="mt-3">
              {(() => {
                const selectedRec = selectedRecordId !== "" ? farmRecords.find((r) => r.id === selectedRecordId) : null;
                const viewFarm = selectedRec
                  ? {
                      farm_name: selectedRec.farm_name,
                      crop_name: selectedRec.crop_name,
                      soil_type: selectedRec.soil_type,
                      location: selectedRec.location,
                      farm_area: selectedRec.farm_area,
                      area_unit: selectedRec.area_unit,
                      growth_stage: selectedRec.growth_stage,
                    }
                  : farm
                    ? {
                        farm_name: farm.farm_name,
                        crop_name: farm.crop_name,
                        soil_type: farm.soil_type,
                        location: [...new Set([farm.farm_location, farm.village, farm.district, farm.state].map((p) => (p || "").trim()).filter(Boolean))].join(", "),
                        farm_area: farm.farm_area,
                        area_unit: farm.area_unit,
                        growth_stage: farm.growth_stage,
                      }
                    : null;
                if (dataLoading) return <p className="rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">{a.dash.loading}</p>;
                if (!viewFarm) return <p className="text-sm text-[var(--ink)]/70">No farm registered yet.</p>;
                return (
                  <dl className="grid gap-2 text-sm sm:grid-cols-2">
                    {([[a.labels.farm, viewFarm.farm_name],[a.labels.crop, viewFarm.crop_name],[a.labels.soilType, viewFarm.soil_type],[a.labels.location, viewFarm.location],[a.labels.area, `${viewFarm.farm_area || "–"} ${viewFarm.area_unit || ""}`.trim()],[a.labels.growthStage, viewFarm.growth_stage || "–"]] as [string,string][]).map(([k, v]) => (
                      <div key={k} className="rounded-lg bg-[var(--cream)] p-3"><dt className="font-bold text-[var(--forest)]">{k}</dt><dd className="text-[var(--ink)]/85">{String(v || "–")}</dd></div>
                    ))}
                  </dl>
                );
              })()}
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
            {sensors.length > 0 && <div className="mt-4"><h4 className="text-sm font-bold text-[var(--forest)] mb-2">{a.dash.registeredSensors} ({sensors.length})</h4><div className="grid gap-2">{sensors.slice(0, 6).map((s) => (<div key={s.id} className="flex items-center justify-between rounded-xl border border-[var(--leaf)]/15 p-3 text-sm"><div><div className="font-semibold">{s.sensor_name}</div><div className="text-[var(--ink)]/70">{s.sensor_id} · {s.sensor_type}</div></div><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${s.status === "active" ? "bg-amber-100 text-amber-800" : "bg-gray-100 text-gray-700"}`}>{s.status}</span></div>))}</div></div>}
          </div>

          <div className="card p-6 lg:col-span-2">
            <h3 className="text-lg font-black text-[var(--forest)]">{a.dash.irrigationOverview}</h3>
            <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
              <Info label={a.dash.soilMoisture} value={moistureLevel} />
              <Info label={a.dash.waterReq} value={waterReq} />
              <div className="rounded-xl bg-[var(--leaf-light)] p-4 space-y-2">
                <div className="text-xs font-semibold text-[var(--forest)]/80">{a.dash.recommendation}</div>
                <div className="font-bold text-[var(--ink)]">{rec}</div>
                <SarvamSpeakButton
                  text={`Irrigation recommendation: ${rec}. Soil moisture status: ${moistureLevel}. Water requirement: ${waterReq}.`}
                  language={lang}
                  label="Listen"
                  compact
                />
              </div>
              <div className="rounded-xl bg-[var(--cream)] p-4">
                <div className="text-xs font-semibold text-[var(--forest)]/80">Irrigation Prediction</div>
                <div className="mt-1 text-xs font-semibold text-[var(--ink)]/70">
                  <a href="/irrigation-prediction" className="underline text-[var(--forest)]">Open prediction page</a> for the latest ML + recommendation.
                </div>
              </div>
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
                <p className="mt-2 text-xs text-[var(--ink)]/60">{showExample ? "Showing 5 example records." : `Showing ${rows.length} recent record(s). Farms: ${farmCount} · Sensors: ${sensors.length}.`}</p>
              </div>
            );
          })()}
        </div>

        <DashboardExtras hasFarm={!dataLoading && (!!farm || farmRecords.length > 0) && !needsSelection} farmRecordId={selectedRecordId} />
      </div>
    </AppShell>
  );
}

function Stat({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) { return <div className="rounded-2xl bg-[var(--leaf-light)] p-4 text-[var(--forest)]"><div className="flex items-center gap-2 font-bold"><span>{icon}</span><span className="text-xs sm:text-sm">{label}</span></div><div className="mt-2 text-2xl font-black">{value}</div></div>; }
function Info({ label, value }: { label: string; value: string }) { return <div className="rounded-xl bg-[var(--cream)] p-3"><div className="text-xs font-semibold text-[var(--forest)]/80">{label}</div><div className="mt-1 font-bold text-[var(--ink)]">{value}</div></div>; }
