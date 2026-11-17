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
type MlPrediction = {
  ok: boolean;
  error?: string;
  code?: string;
  prediction?: {
    value: number | string;
    irrigation_needed: boolean;
    label: string;
    confidence: number | null;
    probabilities: Record<string, number> | null;
    provisional_label: boolean;
    label_rule?: string;
    note?: string;
  };
  inputs?: {
    features_sent?: Record<string, number | null>;
    missing_features?: string[];
    sources?: Record<string, unknown>;
  };
};
type ScheduleItem = { id: string; farm: string; frequency: "daily" | "weekly"; timesPerDay: number; days: string[]; time: string; durationMin: number; quantity: string; notes: string; status: "planned" | "done" };

const DAYS = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const empty = { frequency: "daily" as "daily"|"weekly", timesPerDay: 1, days: ["Mon","Wed","Thu","Fri"], time: "06:00", durationMin: 30, quantity: "", notes: "", status: "planned" as "planned"|"done" };

export default function IrrigationAndSchedulePage() { return <SessionGuard><Page /></SessionGuard>; }
function Page() {
  const [farm, setFarm] = useState<{ farm_name?: string } | null>(null);
  const [sum, setSum] = useState<Summary | null>(null);
  const [ml, setMl] = useState<MlPrediction | null>(null);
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
      setMl({ ok: !!j?.ok, ...j });
    } catch {
      setMl({ ok: false, error: "Could not reach prediction service." });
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
  const toggleStatus = (id: string) => saveSchedule(schedule.map(s=>s.id===id?{...s,status:s.status==="planned"?"done":"planned"}:s));

  const confPct = ml?.prediction?.confidence != null ? Math.round(ml.prediction.confidence * 100) : null;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="card p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-black text-[var(--forest)]">ML irrigation prediction</h2>
              <p className="mt-1 text-sm text-[var(--ink)]/70">Generated from your stored sensor and weather data via the local ML service. Uses a model with a <b>provisional label</b> (not scientifically validated).</p>
            </div>
            <button type="button" className="btn-outline text-sm" onClick={() => void loadMl()} disabled={mlLoading}>{mlLoading ? "Predicting..." : "Refresh prediction"}</button>
          </div>

          {mlLoading && <p className="mt-4 rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">Generating prediction from available data...</p>}
          {!mlLoading && ml && !ml.ok && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <p className="font-semibold">Prediction unavailable</p>
              <p className="mt-1">{ml.error || "Unable to generate prediction."}</p>
              {ml.code === "ml_unavailable" && <p className="mt-1 text-xs">Start the FastAPI ML service (see README / <code>ml-service</code>) and ensure <code>ML_SERVICE_URL</code> points to it.</p>}
              {ml.code === "no_data" && <p className="mt-1 text-xs">Add sensor readings and/or fetch weather for your farm, then refresh.</p>}
            </div>
          )}
          {!mlLoading && ml?.ok && ml.prediction && (
            <div className="mt-4 space-y-3">
              <div className={`rounded-xl p-4 ${ml.prediction.irrigation_needed ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800"}`}>
                <div className="text-sm font-semibold">Model output</div>
                <div className="mt-1 text-lg font-black">{ml.prediction.label}</div>
                <div className="mt-1 text-sm">Confidence: <b>{confPct == null ? "Not available" : `${confPct}%`}</b>{ml.prediction.probabilities ? <span className="ml-2 text-xs opacity-80">(probabilities: {Object.entries(ml.prediction.probabilities).map(([k,v])=>`${k}: ${Math.round(v*100)}%`).join(", ")})</span> : null}</div>
              </div>
              <p className="text-xs text-[var(--ink)]/70"><b>Note:</b> {ml.prediction.note || "Provisional label model; not scientifically validated."} {ml.prediction.label_rule ? `Label rule used in training: ${ml.prediction.label_rule}.` : ""}</p>
              {Array.isArray(ml.inputs?.missing_features) && ml.inputs!.missing_features!.length > 0 && (
                <details className="rounded-xl bg-[var(--cream)] p-3 text-sm">
                  <summary className="cursor-pointer font-semibold text-[var(--forest)]">Input details & missing features</summary>
                  <p className="mt-2 text-xs text-[var(--ink)]/70">Features not available from stored farm/sensor/weather data were sent as missing and may be imputed by the model pipeline. No fake sensor data was used.</p>
                  <div className="mt-2 text-xs"><b>Missing/imputed:</b> {ml.inputs!.missing_features!.join(", ")}</div>
                </details>
              )}
            </div>
          )}
        </div>

        <div className="card p-6">
          <h2 className="text-xl font-black text-[var(--forest)]">Irrigation guidance (rule-based)</h2>
          <p className="mt-1 text-sm text-[var(--ink)]/70">Based on available sensor readings and farm context (threshold rules), shown alongside the ML prediction for comparison.</p>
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
