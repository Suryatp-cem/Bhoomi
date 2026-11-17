"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";

type Summary = {
  level?: "low" | "ok" | "high" | "unknown";
  latest?: { moisture?: { value: number | null } | null };
  advisory?: { code?: string; moisture?: number | null; rainChance?: number | null };
  ideal?: { min: number; max: number };
  rain?: { chancePercent?: number } | null;
};
type FarmPrediction = {
  farmId: number;
  farmRecordId?: number;
  farmName: string;
  cropName?: string | null;
  location?: string | null;
  status: "ok" | "unavailable" | "error";
  dataAvailable: boolean;
  prediction: { value: number | string; irrigation_needed: boolean; label: string; probabilities?: Record<string, number> | null; label_rule?: string } | null;
  confidence: number | null;
  missingFeatures: string[];
  availableInputs?: Record<string, number | null>;
  error?: string | null;
  provisional_label?: boolean;
  note?: string;
};
type MlResponse = { ok?: boolean; farms?: FarmPrediction[]; provisional_label?: boolean; note?: string; error?: string };
type ScheduleItem = { id: string; farm: string; frequency: "daily" | "weekly"; timesPerDay: number; days: string[]; time: string; durationMin: number; quantity: string; notes: string; status: "planned" | "done" };

const DAYS = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const empty = { frequency: "daily" as "daily"|"weekly", timesPerDay: 1, days: ["Mon","Wed","Thu","Fri"], time: "06:00", durationMin: 30, quantity: "", notes: "", status: "planned" as "planned"|"done" };
const PROVISIONAL = "Uses a model trained with a provisional label (not scientifically validated). Predictions are decision support only.";

export default function IrrigationAndSchedulePage() { return <SessionGuard><Page /></SessionGuard>; }
function Page() {
  const [farm, setFarm] = useState<{ farm_name?: string } | null>(null);
  const [sum, setSum] = useState<Summary | null>(null);
  const [ml, setMl] = useState<MlResponse | null>(null);
  const [mlLoading, setMlLoading] = useState(false);
  const [schedule, setSchedule] = useState<ScheduleItem[]>([]);
  const [form, setForm] = useState(empty);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([fetch("/api/me",{cache:"no-store"}), fetch("/api/sensors/summary?range=24h",{cache:"no-store"})]).then(async([a,b])=>{
      const mj = await a.json().catch(()=>null); const sj = await b.json().catch(()=>null);
      setFarm(mj?.farm || null); setSum(sj?.ok ? sj : null);
      const fid = mj?.farm?.id || mj?.farmer?.farmerId || "default";
      try { const raw = localStorage.getItem(`bhoomi_schedule_${fid}`); setSchedule(raw ? JSON.parse(raw) : []); } catch { setSchedule([]); }
    });
  }, []);

  const loadMl = useCallback(async () => {
    setMlLoading(true);
    try {
      const res = await fetch("/api/ml/predict", { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      setMl(j as MlResponse);
    } catch {
      setMl({ ok: false, farms: [], error: "Could not reach prediction service." });
    } finally {
      setMlLoading(false);
    }
  }, []);

  useEffect(() => { const t = setTimeout(() => { void loadMl(); }, 0); return () => clearTimeout(t); }, [loadMl]);

  const farmIdKey = useMemo(() => "bhoomi_schedule_default", []);
  const saveSchedule = (items: ScheduleItem[]) => {
    setSchedule(items);
    try { localStorage.setItem(farmIdKey, JSON.stringify(items)); } catch {}
  };

  const need = sum?.level === "low" ? "Watering needed" : sum?.level === "high" ? "No watering needed (reduce/avoid)" : sum?.level === "ok" ? "No urgent watering needed" : "Insufficient data";
  const needColor = sum?.level === "low" ? "bg-red-50 text-red-800" : sum?.level === "high" ? "bg-blue-50 text-blue-900" : sum?.level === "ok" ? "bg-green-50 text-green-800" : "bg-amber-50 text-amber-900";
  const moisture = sum?.latest?.moisture?.value;
  const rain = sum?.rain?.chancePercent ?? sum?.advisory?.rainChance;

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const item: ScheduleItem = { id: String(Date.now()), farm: farm?.farm_name || "Farm", ...form };
    saveSchedule([item, ...schedule]);
    setForm(empty);
    setMsg("Schedule saved on this device.");
    setTimeout(()=>setMsg(null), 2500);
  };
  const toggleDay = (d: string) => setForm(f => ({ ...f, days: f.days.includes(d) ? f.days.filter(x=>x!==d) : [...f.days, d] }));
  const remove = (id: string) => saveSchedule(schedule.filter(s=>s.id!==id));
  const toggleStatus = (id: string) => saveSchedule(schedule.map(s=>s.id===id?{...s,status:s.status==="done"?"planned":"done"}:s));

  const farms = ml?.farms || [];

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="card p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-black text-[var(--forest)]">ML irrigation predictions (per farm)</h2>
              <p className="mt-1 text-sm text-[var(--ink)]/70">Independent predictions for each registered farm record, generated from that farm’s available stored sensor/weather data via the ML service. No fake sensor data is used.</p>
              <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900"><b>Provisional model warning:</b> {ml?.note || PROVISIONAL}</p>
            </div>
            <button type="button" className="btn-outline text-sm" onClick={() => void loadMl()} disabled={mlLoading}>{mlLoading ? "Predicting..." : "Refresh predictions"}</button>
          </div>

          {mlLoading && <p className="mt-4 rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">Generating predictions from available data...</p>}
          {!mlLoading && ml?.error && farms.length === 0 && (
            <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">{ml.error}</p>
          )}
          {!mlLoading && farms.length === 0 && !ml?.error && (
            <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">No registered farm records found. Add farm details to view predictions.</p>
          )}

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {farms.map((f) => (
              <FarmPredictionCard key={`${f.farmId}-${f.farmRecordId ?? f.farmName}`} farm={f} />
            ))}
          </div>
        </div>

        <div className="card p-6">
          <h2 className="text-xl font-black text-[var(--forest)]">Irrigation guidance (rule-based)</h2>
          <p className="mt-1 text-sm text-[var(--ink)]/70">Based on available sensor readings and farm context (threshold rules), shown alongside ML predictions for comparison.</p>
          <div className={`mt-4 rounded-xl p-4 text-sm font-semibold ${needColor}`}>{need}{sum?.advisory?.code ? ` · ${String(sum.advisory.code).replace(/_/g," ")}` : ""}</div>
          <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">
            {([
              ["Current soil moisture", moisture == null ? "No reading" : `${moisture}%`],
              ["Ideal moisture range", sum?.ideal ? `${sum.ideal.min}%–${sum.ideal.max}%` : "–"],
              ["Rain chance (24h)", rain == null ? "Not available" : `${rain}%`],
              ["Suggestion", sum?.level === "low" ? "Consider watering if rain is unlikely." : sum?.level === "high" ? "Delay watering and check drainage." : sum?.level === "ok" ? "Monitor; water as per crop needs." : "Add sensor readings for guidance."],
            ] as [string,string][]).map(([k,v])=>(
              <div key={k} className="rounded-xl bg-[var(--cream)] p-4"><dt className="font-bold text-[var(--forest)]">{k}</dt><dd className="mt-1">{v}</dd></div>
            ))}
          </dl>
        </div>

        <div className="card p-6">
          <h2 className="text-xl font-black text-[var(--forest)]">Irrigation schedule</h2>
          <p className="mt-1 text-sm text-[var(--ink)]/70">Create a detailed watering plan (saved on this device). Set daily/weekly frequency, times per day, days, time, duration and quantity.</p>
          {msg && <p className="mt-3 rounded-xl bg-green-50 p-3 text-sm font-semibold text-green-800">{msg}</p>}
          <form onSubmit={add} className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-sm"><span className="label">Farm</span><input className="field" value={farm?.farm_name || "Farm"} disabled /></label>
            <label className="text-sm"><span className="label">Frequency</span><select className="field" value={form.frequency} onChange={e=>setForm(f=>({...f, frequency: e.target.value as "daily"|"weekly"}))}><option value="daily">Daily</option><option value="weekly">Weekly (specific days)</option></select></label>
            <label className="text-sm"><span className="label">Times per day</span><input className="field" type="number" min={1} max={10} value={form.timesPerDay} onChange={e=>setForm(f=>({...f,timesPerDay:Number(e.target.value||1)}))} /></label>
            {form.frequency === "weekly" && (
              <div className="text-sm sm:col-span-2 lg:col-span-3"><span className="label">Days of week</span><div className="flex flex-wrap gap-2">{DAYS.map(d=> <button type="button" key={d} onClick={()=>toggleDay(d)} className={`rounded-lg px-3 py-2 text-sm font-semibold border ${form.days.includes(d)?"bg-[var(--leaf)] text-white border-[var(--leaf)]":"bg-white text-[var(--forest)] border-[var(--leaf)]/30"}`}>{d}</button>)}</div></div>
            )}
            <label className="text-sm"><span className="label">Start time</span><input className="field" type="time" value={form.time} onChange={e=>setForm(f=>({...f,time:e.target.value}))} /></label>
            <label className="text-sm"><span className="label">Duration (minutes)</span><input className="field" type="number" min={1} value={form.durationMin} onChange={e=>setForm(f=>({...f,durationMin:Number(e.target.value||0)}))} /></label>
            <label className="text-sm"><span className="label">Water quantity (e.g. L, mm)</span><input className="field" value={form.quantity} onChange={e=>setForm(f=>({...f,quantity:e.target.value}))} placeholder="e.g. 200 L" /></label>
            <label className="text-sm sm:col-span-2 lg:col-span-3"><span className="label">Notes</span><input className="field" value={form.notes} onChange={e=>setForm(f=>({...f,notes:e.target.value}))} placeholder="e.g. drip line, north plot" /></label>
            <div className="sm:col-span-2 lg:col-span-3"><button type="submit" className="btn-primary">Save schedule</button></div>
          </form>
        </div>

        <div className="card p-6 overflow-x-auto">
          <h3 className="text-lg font-black text-[var(--forest)]">Saved schedules</h3>
          {schedule.length === 0 ? <p className="mt-3 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">No schedules saved yet.</p> : (
            <table className="mt-3 min-w-full text-sm">
              <thead><tr className="border-b text-left text-[var(--forest)]"><th className="py-2 pr-3">Farm</th><th className="py-2 pr-3">Frequency</th><th className="py-2 pr-3">Times/day</th><th className="py-2 pr-3">Days/Time</th><th className="py-2 pr-3">Duration</th><th className="py-2 pr-3">Quantity</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">Actions</th></tr></thead>
              <tbody>{schedule.map(s=>(
                <tr key={s.id} className="border-b align-top">
                  <td className="py-2 pr-3 font-medium">{s.farm}</td>
                  <td className="py-2 pr-3">{s.frequency === "daily" ? "Daily" : "Weekly"}</td>
                  <td className="py-2 pr-3">{s.timesPerDay}</td>
                  <td className="py-2 pr-3">{s.frequency === "weekly" ? s.days.join(", ") : "Every day"} · {s.time}</td>
                  <td className="py-2 pr-3">{s.durationMin} min</td>
                  <td className="py-2 pr-3">{s.quantity || "–"}</td>
                  <td className="py-2 pr-3"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${s.status==="done"?"bg-green-100 text-green-800":"bg-amber-100 text-amber-900"}`}>{s.status}</span></td>
                  <td className="py-2 pr-3"><div className="flex gap-2 flex-wrap"><button className="btn-outline !px-2 !py-1 !min-h-0 text-xs" onClick={()=>toggleStatus(s.id)}>{s.status==="done"?"Mark planned":"Mark done"}</button><button className="btn-outline !px-2 !py-1 !min-h-0 text-xs !text-red-700" onClick={()=>remove(s.id)}>Remove</button></div></td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      </div>
    </AppShell>
  );
}

function FarmPredictionCard({ farm: f }: { farm: FarmPrediction }) {
  const confPct = f.confidence != null ? Math.round(f.confidence * 100) : null;
  return (
    <div className="rounded-xl border border-[var(--leaf)]/20 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-[var(--ink)]/60">Farm ID: {f.farmId}{f.farmRecordId ? ` · Record #${f.farmRecordId}` : ""}</div>
          <h3 className="text-lg font-black text-[var(--forest)]">{f.farmName}</h3>
          <p className="text-xs text-[var(--ink)]/70">{[f.cropName, f.location].filter(Boolean).join(" · ") || "No additional farm details"}</p>
        </div>
        {f.status === "ok" && f.prediction ? (
          <span className={`rounded-full px-3 py-1 text-xs font-bold ${f.prediction.irrigation_needed ? "bg-red-100 text-red-800" : "bg-green-100 text-green-800"}`}>{f.prediction.irrigation_needed ? "Needs irrigation" : "No irrigation needed"}</span>
        ) : (
          <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">Data unavailable</span>
        )}
      </div>

      {f.status === "ok" && f.prediction ? (
        <div className={`mt-3 rounded-xl p-3 text-sm ${f.prediction.irrigation_needed ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800"}`}>
          <div className="font-bold">{f.prediction.label}</div>
          <div className="mt-1">Confidence: <b>{confPct == null ? "Not available" : `${confPct}%`}</b></div>
          {f.prediction.probabilities && <div className="mt-1 text-xs opacity-80">Probabilities: {Object.entries(f.prediction.probabilities).map(([k,v])=>`${k}: ${Math.round(v*100)}%`).join(", ")}</div>}
        </div>
      ) : (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-bold">Data unavailable</p>
          <p className="mt-1">{f.error || "Insufficient sensor or weather data for this farm. No prediction generated."}</p>
        </div>
      )}

      <div className="mt-3 rounded-xl bg-[var(--cream)] p-3 text-xs text-[var(--ink)]/80">
        <div><b>Available inputs:</b> {f.availableInputs ? Object.entries(f.availableInputs).filter(([,v])=>v!=null).map(([k,v])=>`${k}=${v}`).join(", ") || "None" : "–"}</div>
        <div className="mt-1"><b>Missing features:</b> {f.missingFeatures && f.missingFeatures.length ? f.missingFeatures.join(", ") : "None reported"}</div>
      </div>
      <p className="mt-2 text-[11px] text-[var(--ink)]/60"><b>Provisional model:</b> {f.note || PROVISIONAL}</p>
    </div>
  );
}
