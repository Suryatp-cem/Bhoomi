"use client";
import { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { extraDicts, fmt } from "@/translations/dashboardExtras";
import { useI18n } from "@/lib/i18n";

export default function IrrigationRecommendationsPage() { return <SessionGuard><Page/></SessionGuard>; }

type FarmRecord = { id: number; farm_name?: string; crop_name?: string; location?: string };
type Summary = {
  advisory?: { code?: string; moisture?: number | null; rainChance?: number | null; min?: number; max?: number };
  ideal?: { min: number; max: number; isDefault?: boolean };
  latest?: Record<string, { value: number; at: string } | null>;
  rain?: { chancePercent: number; mm: number | null } | null;
  farm?: { crop?: string; stage?: string };
};
type MlFarm = {
  farmRecordId?: number;
  farmName?: string;
  status: "ok" | "unavailable" | "error";
  prediction: { irrigation_needed: boolean; label: string } | null;
  confidence: number | null;
  missingFeatures?: string[];
  error?: string | null;
  note?: string;
};
type MlResponse = { farms?: MlFarm[]; note?: string };

function Page(){
  const { lang } = useI18n();
  const x = extraDicts[lang];
  const [records, setRecords] = useState<FarmRecord[]>([]);
  const [selected, setSelected] = useState<number | "">("");
  const [sum,setSum]=useState<Summary | null>(null);
  const [ml,setMl]=useState<MlResponse | null>(null);
  const [mlLoading,setMlLoading]=useState(false);
  const needsSelection = records.length > 1 && selected === "";

  useEffect(()=>{ fetch('/api/crop-history',{cache:'no-store'}).then(r=>r.json()).then(j=>{ const recs: FarmRecord[] = j?.ok&&Array.isArray(j.crops)?j.crops:[]; setRecords(recs); if (recs.length===1) setSelected(recs[0].id); }).catch(()=>{}); },[]);
  useEffect(()=>{
    if (needsSelection) { setSum(null); return; }
    const q = selected !== "" ? `&farmRecordId=${selected}` : "";
    fetch(`/api/sensors/summary?range=24h${q}`,{cache:'no-store'}).then(r=>r.json()).then(j=>setSum(j?.ok?j:null)).catch(()=>setSum(null));
  },[selected, needsSelection]);

  useEffect(()=>{
    if (needsSelection) { setMl(null); return; }
    setMlLoading(true);
    fetch('/api/ml/predict',{cache:'no-store'}).then(r=>r.json()).then(j=>setMl(j as MlResponse)).catch(()=>setMl(null)).finally(()=>setMlLoading(false));
  },[selected, needsSelection]);

  const advisory = sum?.advisory;
  const code = advisory?.code || "";
  const ruleText = advisory ? fmt((x.advisory.codes as Record<string,string>)[code] || code || "No recommendation available.", { moisture: advisory.moisture ?? '', chance: advisory.rainChance ?? '' }) : null;
  const mlFarm = useMemo(() => {
    const farms = ml?.farms || [];
    if (selected !== "") return farms.find((f) => f.farmRecordId === selected) || null;
    if (farms.length === 1) return farms[0];
    return null;
  }, [ml, selected]);
  const selectedRecord = records.find((r)=>r.id===selected) || (records.length===1 ? records[0] : null);
  const rainChance = advisory?.rainChance ?? sum?.rain?.chancePercent ?? null;
  const rainMm = sum?.rain?.mm ?? null;

  return <AppShell><div className="card p-6 max-w-4xl space-y-4">
    <div>
      <h2 className="text-xl font-black text-[var(--forest)]">Recommendations</h2>
      <p className="mt-1 text-sm text-[var(--ink)]/70">Farmer-friendly guidance for the selected farm record. <b>Rule-based advice</b> (moisture/rain thresholds from available sensor and weather data) is shown separately from the <b>ML prediction</b> (provisional trained model). They are independent decision-support signals, not guarantees.</p>
    </div>
    {records.length > 1 && (
      <div className="max-w-md">
        <label className="label">Farm record</label>
        <select className="field" value={selected} onChange={(e)=>setSelected(e.target.value?Number(e.target.value):"")}>
          <option value="">Select farm record...</option>
          {records.map((r)=><option key={r.id} value={r.id}>{r.farm_name||"Farm"}{r.location?` — ${r.location}`:""}{r.crop_name?` (${r.crop_name})`:""}</option>)}
        </select>
      </div>
    )}

    {needsSelection ? <p className="rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">Select a farm record to view its recommendations.</p> : (
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-[var(--leaf)]/20 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-black text-[var(--forest)]">Rule-based advice</h3>
            <span className="rounded-full bg-[var(--leaf-light)] px-2.5 py-1 text-[11px] font-bold text-[var(--forest)]">Not an ML prediction</span>
          </div>
          <p className="mt-1 text-xs text-[var(--ink)]/60">Derived from available stored sensor readings and weather/rain information for this farm record using fixed agronomic thresholds (and crop-appropriate moisture range when configured).</p>
          {!sum || !advisory ? (
            <p className="mt-3 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">No rule-based recommendation available yet for this farm record. Register sensors and collect readings for it to receive guidance.</p>
          ) : (
            <div className="mt-3 space-y-3">
              <div className="rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--ink)]">{ruleText}</div>
              <div className="rounded-xl bg-[var(--cream)] p-4 text-sm space-y-1">
                <div><span className="font-bold text-[var(--forest)]">Crop / stage:</span> {[selectedRecord?.crop_name || sum.farm?.crop, sum.farm?.stage].filter(Boolean).join(" · ") || "Not available"}</div>
                <div><span className="font-bold text-[var(--forest)]">Ideal moisture range:</span> {sum.ideal ? `${sum.ideal.min}%–${sum.ideal.max}%${sum.ideal.isDefault ? " (default)" : ""}` : "–"}</div>
                <div><span className="font-bold text-[var(--forest)]">Current moisture:</span> {advisory.moisture==null?"No data":`${advisory.moisture}%`}</div>
                <div><span className="font-bold text-[var(--forest)]">Rain chance (24h):</span> {rainChance==null?"Not available":`${rainChance}%`}{rainMm!=null?` (${rainMm} mm forecast)`:''}</div>
              </div>
              <p className="text-xs text-[var(--ink)]/60">Basis: {x.advisory.badge} (threshold rules, no learned model).</p>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[var(--leaf)]/20 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-black text-[var(--forest)]">ML prediction</h3>
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900">Provisional ML model</span>
          </div>
          <p className="mt-1 text-xs text-[var(--ink)]/60">Separate from rule-based advice. Generated by the irrigation ML service from that farm record’s available stored sensor/weather inputs. Shown only when real data is available; no fake data is used.</p>
          {mlLoading ? (
            <p className="mt-3 rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">Loading ML prediction...</p>
          ) : !mlFarm ? (
            <p className="mt-3 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">No ML prediction available for this farm record.</p>
          ) : mlFarm.status === "ok" && mlFarm.prediction ? (
            <div className="mt-3 space-y-3">
              <div className={`rounded-xl p-4 text-sm ${mlFarm.prediction.irrigation_needed ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800"}`}>
                <div className="font-bold">{mlFarm.prediction.label}</div>
                <div className="mt-1">Confidence: <b>{mlFarm.confidence == null ? "Not available" : `${Math.round(mlFarm.confidence * 100)}%`}</b></div>
              </div>
              <div className="rounded-xl bg-[var(--cream)] p-3 text-xs text-[var(--ink)]/80"><b>Missing model features:</b> {mlFarm.missingFeatures && mlFarm.missingFeatures.length ? mlFarm.missingFeatures.join(", ") : "None reported"}</div>
              <p className="text-[11px] text-amber-900"><b>Provisional model:</b> {mlFarm.note || ml?.note || "Uses a model trained with a provisional label (not scientifically validated). Decision support only."}</p>
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                <p className="font-bold">ML prediction unavailable</p>
                <p className="mt-1">{mlFarm.error || "Insufficient stored sensor/weather data for this farm record. No prediction generated."}</p>
              </div>
              <p className="text-[11px] text-amber-900"><b>Provisional model:</b> {mlFarm.note || ml?.note || "Uses a model trained with a provisional label (not scientifically validated). Decision support only."}</p>
            </div>
          )}
        </section>
      </div>
    )}
  </div></AppShell>;
}