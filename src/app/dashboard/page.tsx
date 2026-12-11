"use client";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Calendar, CheckCircle2, Cloud, Droplets, Leaf, Radio, Thermometer, Tractor, Activity } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { FarmSelector } from "@/components/FarmSelector";
import { SarvamSpeakButton } from "@/components/SarvamVoiceControls";
import { useI18n } from "@/lib/i18n";

type Sensor = { id: number | string; sensor_name?: string; sensor_id?: string; sensor_type?: string; status?: string };
type Farm = { id?: number; farm_name?: string; crop_name?: string; soil_type?: string; farm_location?: string; village?: string; district?: string; state?: string; farm_area?: string | number; area_unit?: string; growth_stage?: string; planting_date?: string };
type CropRecord = { id: number; farm_name?: string; crop_name?: string; planting_date?: string; growth_stage?: string; soil_type?: string; farm_area?: string; area_unit?: string; location?: string };
type MeData = { farmer?: { name?: string }; farm?: Farm | null; sensors?: Sensor[] } | null;
type SummaryData = { latest?: { moisture?: { value?: number }; air_temperature?: { value?: number }; soil_temperature?: { value?: number }; humidity?: { value?: number } }; level?: string; counts?: { lastReadingAt?: string } } | null;
type OverdueSession = { id: number; farm_record_id?: number | null; farm_name?: string | null; crop_name?: string | null; scheduled_date: string; scheduled_time: string; water_litres?: number; next_action?: string | null };

function farmKey(r: { farm_name?: string; location?: string; crop_name?: string; soil_type?: string; planting_date?: string; growth_stage?: string }) {
  return [r.farm_name, r.location, r.crop_name, r.soil_type, r.planting_date, r.growth_stage].map((v) => (v || "").trim().toLowerCase()).join("|");
}

export default function DashboardPage() { return <SessionGuard><Dash /></SessionGuard>; }

function Dash() {
  const { t, lang } = useI18n();
  const [data, setData] = useState<MeData>(null);
  const [dataLoading, setDataLoading] = useState(true);
  const [summary, setSummary] = useState<SummaryData>(null);
  const [farmRecords, setFarmRecords] = useState<CropRecord[]>([]);
  const [selectedRecordId, setSelectedRecordId] = useState<number | "">("");
  const [overdueSessions, setOverdueSessions] = useState<OverdueSession[]>([]);
  const [completingOverdueId, setCompletingOverdueId] = useState<number | null>(null);

  const needsSelection = farmRecords.length > 1 && selectedRecordId === "";

  const loadDashboard = useCallback(async (cancelledRef?: { current: boolean }, showLoading = false) => {
    if (showLoading) { setDataLoading(true); }
    try {
      const qp = selectedRecordId !== "" ? `?farmRecordId=${selectedRecordId}` : "";
      const q = selectedRecordId !== "" ? `&farmRecordId=${selectedRecordId}` : "";
      const [meRes, sumRes, sensRes, cropRes, overdueRes] = await Promise.all([
        fetch("/api/me", { cache: "no-store" }),
        needsSelection ? Promise.resolve(null) : fetch(`/api/sensors/summary?range=24h${q}`, { cache: "no-store" }),
        needsSelection ? Promise.resolve(null) : fetch(`/api/sensors${qp}`, { cache: "no-store" }),
        fetch("/api/crop-history", { cache: "no-store" }),
        fetch(`/api/irrigation-schedule/overdue${qp}`, { cache: "no-store" }),
      ]);
      const d = await meRes.json().catch(() => null);
      const s = await sumRes?.json().catch(() => null);
      const sr = await sensRes?.json().catch(() => null);
      const c = await cropRes.json().catch(() => null);
      const ov = await overdueRes.json().catch(() => null);
      if (cancelledRef?.current) return;
      const sensors = Array.isArray(sr?.sensors) ? sr.sensors : (Array.isArray(d?.sensors) ? d.sensors : []);
      setData({ ...(d || {}), sensors, farm: d?.farm ?? null });
      const recs: CropRecord[] = c?.ok && Array.isArray(c.crops) ? c.crops : [];
      setFarmRecords(recs);
      setSelectedRecordId((prev) => (prev === "" && recs.length === 1 ? recs[0].id : prev));
      setSummary(s?.ok ? s : null);
      setOverdueSessions(ov?.ok && Array.isArray(ov.overdue) ? ov.overdue : []);
    } catch { if (!cancelledRef?.current) { setData(null); setFarmRecords([]); setOverdueSessions([]); } }
    finally { if (!cancelledRef?.current) { setDataLoading(false); } }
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
          <div className="flex items-center gap-3 mb-2">
            <div className="h-8 w-8 rounded-md bg-[var(--gold)]/20 flex items-center justify-center">
              <Leaf className="h-5 w-5 text-[var(--gold)]" />
            </div>
            <h2 className="text-2xl font-black text-[var(--text-primary)] md:text-3xl">{t.dashboard.welcome}, {farmer?.name || "Farmer"}</h2>
          </div>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{a.dash.overview}</p>
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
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
        {needsSelection && <p className="rounded-md bg-[var(--gold)]/10 p-4 text-sm font-semibold text-[var(--gold)] border border-[var(--gold)]/30">Select a farm above to view its dashboard data.</p>}

        {overdueSessions.length > 0 && (
          <div className="rounded-md border border-[var(--gold)]/30 bg-[var(--gold)]/10 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-medium text-[var(--gold)] text-sm">
                <AlertTriangle className="h-4 w-4 text-[var(--gold)]" />
                <span>{overdueSessions.length} Overdue / Missed Irrigation Session(s)</span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <SarvamSpeakButton
                  text={`Alert: ${overdueSessions.length} overdue irrigation sessions. ${overdueSessions.slice(0, 3).map((ov) => `${ov.crop_name ?? "Crop"} scheduled on ${ov.scheduled_date} at ${String(ov.scheduled_time ?? "").slice(0, 5)} for ${ov.water_litres ? Math.round(ov.water_litres) + " litres" : "irrigation"}`).join(". ")}.`}
                  language={lang}
                  label="Listen Alert"
                  compact
                />
                <a href="/irrigation-prediction" className="text-xs font-bold text-[var(--gold)] hover:text-[var(--leaf)] underline">
                  Open Irrigation Management →
                </a>
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {overdueSessions.slice(0, 6).map((ov) => (
                <div key={ov.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--obsidian-border)] bg-[var(--obsidian-card-hi)] p-3 text-xs">
                  <div>
                    <div className="font-bold text-[var(--text-primary)]">
                      {ov.crop_name ?? "Crop"}{ov.farm_name ? ` · ${ov.farm_name}` : ""}
                    </div>
                    <div className="text-[var(--text-secondary)]/75 mt-0.5">
                      {ov.scheduled_date} {String(ov.scheduled_time ?? "").slice(0, 5)}
                      {ov.water_litres ? ` · ${Math.round(ov.water_litres).toLocaleString("en-IN")} L` : ""}
                    </div>
                    {ov.next_action && <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{ov.next_action}</div>}
                  </div>
                  <button
                    type="button"
                    disabled={completingOverdueId === ov.id}
                    onClick={() => void markOverdueComplete(ov.id)}
                    className="rounded-md bg-[var(--gold)] px-2.5 py-1 text-[11px] font-bold text-[#17191B] hover:bg-[var(--leaf)] disabled:opacity-50"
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
            <h3 className="text-lg font-bold text-[var(--text-primary)]">{a.dash.farmOverview}</h3>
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
                if (dataLoading) return <p className="rounded-md bg-[var(--obsidian-card-hi)] p-4 text-sm font-semibold text-[var(--text-secondary)]">{a.dash.loading}</p>;
                if (!viewFarm) return <p className="text-sm text-[var(--text-secondary)]">No farm registered yet.</p>;
                return (
                  <dl className="grid gap-2 text-sm sm:grid-cols-2">
                    {([[a.labels.farm, viewFarm.farm_name],[a.labels.crop, viewFarm.crop_name],[a.labels.soilType, viewFarm.soil_type],[a.labels.location, viewFarm.location],[a.labels.area, `${viewFarm.farm_area || "–"} ${viewFarm.area_unit || ""}`.trim()],[a.labels.growthStage, viewFarm.growth_stage || "–"]] as [string,string][]).map(([k, v]) => (
                      <div key={k} className="rounded-md bg-[var(--obsidian-card-hi)] p-3"><dt className="font-bold text-[var(--text-secondary)]">{k}</dt><dd className="text-[var(--text-primary)]/90">{String(v || "–")}</dd></div>
                    ))}
                  </dl>
                );
              })()}
            </div>
          </div>

          <div className="card p-6">
            <h3 className="text-lg font-bold text-[var(--text-primary)]">{a.dash.sensorMonitoring}</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 text-sm">
              <Info label={a.dash.latestMoisture} value={moistureNow == null ? "–" : `${moistureNow}%`} />
              <Info label={a.dash.latestTemp} value={tempNow == null ? "–" : `${tempNow}°C`} />
              <Info label={a.dash.latestHumidity} value={humidityNow == null ? "–" : `${humidityNow}%`} />
              <Info label={a.dash.lastReading} value={summary?.counts?.lastReadingAt ? new Date(summary.counts.lastReadingAt).toLocaleString() : "–"} />
            </div>
            {sensors.length > 0 && <div className="mt-4"><h4 className="text-sm font-bold text-[var(--text-secondary)] mb-2">{a.dash.registeredSensors} ({sensors.length})</h4><div className="grid gap-2">{sensors.slice(0, 6).map((s) => (<div key={s.id} className="flex items-center justify-between rounded-md border border-[var(--obsidian-border)] p-3 text-sm"><div><div className="font-semibold text-[var(--text-primary)]">{s.sensor_name}</div><div className="text-[var(--text-secondary)]/80">{s.sensor_id} · {s.sensor_type}</div></div><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${s.status === "active" ? "bg-[var(--sage)]/20 text-[var(--sage)] border border-[var(--sage)]/40" : "bg-[var(--obsidian-card-hi)] text-[var(--text-muted)]"}`}>{s.status}</span></div>))}</div></div>}
          </div>

          <div className="card p-6 lg:col-span-2">
            <h3 className="text-lg font-bold text-[var(--text-primary)]">{a.dash.irrigationOverview}</h3>
            <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
              <Info label={a.dash.soilMoisture} value={moistureLevel} />
              <Info label={a.dash.waterReq} value={waterReq} />
              <div className="rounded-md bg-[var(--gold)]/10 p-4 space-y-2 border border-[var(--gold)]/20">
                <div className="text-xs font-bold text-[var(--text-secondary)] tracking-tight uppercase">{a.dash.recommendation}</div>
                <div className="font-bold text-[var(--text-primary)]">{rec}</div>
                <SarvamSpeakButton
                  text={`Irrigation recommendation: ${rec}. Soil moisture status: ${moistureLevel}. Water requirement: ${waterReq}.`}
                  language={lang}
                  label="Listen"
                  compact
                />
              </div>
              <div className="rounded-md bg-[var(--obsidian-card-hi)] p-4 border border-[var(--obsidian-border)]">
                <div className="text-xs font-bold text-[var(--text-secondary)] tracking-tight uppercase">Irrigation Prediction</div>
                <div className="mt-1 text-xs font-semibold text-[var(--text-secondary)]">
                  <a href="/irrigation-prediction" className="underline text-[var(--gold)] hover:text-[var(--leaf)]">Open prediction page</a> for the latest ML + recommendation.
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </AppShell>
  );
}

function Stat({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) { return <div className="rounded-md bg-[var(--obsidian-card-hi)] p-4 border border-[var(--obsidian-border)]"><div className="flex items-center gap-2 font-bold"><span className="text-[var(--gold)]">{icon}</span><span className="text-xs font-semibold text-[var(--text-secondary)]">{label}</span></div><div className="mt-2 text-2xl font-bold text-[var(--text-primary)]">{value}</div></div>; }
function Info({ label, value }: { label: string; value: string }) { return <div className="rounded-md bg-[var(--obsidian-card-hi)] p-3 border border-[var(--obsidian-border)]"><div className="text-xs font-bold text-[var(--text-secondary)] tracking-tight uppercase">{label}</div><div className="mt-1 font-bold text-[var(--text-primary)]">{value}</div></div>; }
