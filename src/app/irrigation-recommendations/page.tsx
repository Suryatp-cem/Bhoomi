"use client";
import { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { FarmSelector } from "@/components/FarmSelector";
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
  prediction: { irrigation_needed: boolean; label: string; amount_mm?: number | null; water_litres?: number | null } | null;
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
    if (needsSelection) return;
    let cancelled = false;
    const q = selected !== "" ? `&farmRecordId=${selected}` : "";
    fetch(`/api/sensors/summary?range=24h${q}`,{cache:'no-store'})
      .then(r=>r.json())
      .then(j=>{ if (!cancelled) setSum(j?.ok?j:null); })
      .catch(()=>{ if (!cancelled) setSum(null); });
    return () => { cancelled = true; };
  },[selected, needsSelection]);

  useEffect(()=>{
    if (needsSelection) return;
    let cancelled = false;
    (async () => {
      setMlLoading(true);
      try {
        const recQ = selected !== "" ? `?farmRecordId=${selected}` : "";
        const recRes = await fetch(`/api/irrigation-recommend${recQ}`, { cache: "no-store" });
        const recJson = await recRes.json().catch(() => ({}));
        if (cancelled) return;
        if (recRes.ok && recJson?.ok && recJson?.ml?.available) {
          const targetId = selected !== "" ? Number(selected) : records[0]?.id;
          setMl({
            note: "Model estimate from LightGBM classifier + Extra Trees regressor. Use as decision support only.",
            farms: [
              {
                farmRecordId: targetId,
                farmName: recJson?.farm?.name ?? undefined,
                status: "ok",
                prediction: {
                  irrigation_needed: Boolean(recJson.ml.irrigation_required),
                  label: recJson.ml.irrigation_required ? "Irrigation needed" : "Irrigation not needed",
                  amount_mm: recJson.ml.irrigation_amount_mm ?? null,
                  water_litres: recJson.ml.water_litres ?? null,
                },
                confidence: recJson.ml.irrigation_probability ?? null,
                missingFeatures: Array.isArray(recJson.ml.warnings) ? recJson.ml.warnings : [],
                error: null,
                note: recJson.summary,
              },
            ],
          });
          return;
        }
        const r = await fetch(`/api/ml/predict${recQ}`, { cache: "no-store" });
        const j = await r.json().catch(() => ({}));
        if (!cancelled) {
          const fallbackErr = typeof recJson?.ml?.error === "string" ? recJson.ml.error : null;
          if (fallbackErr && Array.isArray(j?.farms)) {
            j.farms = j.farms.map((f: MlFarm) => ({ ...f, status: "unavailable", error: fallbackErr }));
          }
          setMl(j as MlResponse);
        }
      } catch {
        if (!cancelled) setMl(null);
      } finally {
        if (!cancelled) setMlLoading(false);
      }
    })();
    return () => { cancelled = true; };
  },[selected, needsSelection, records]);

  const activeSum = needsSelection ? null : sum;
  const activeMl = needsSelection ? null : ml;

  const advisory = activeSum?.advisory;
  const code = advisory?.code || "";
  const ruleText = advisory ? fmt((x.advisory.codes as Record<string,string>)[code] || code || "No recommendation available.", { moisture: advisory.moisture ?? '', chance: advisory.rainChance ?? '' }) : null;
  const mlFarm = useMemo(() => {
    const farms = activeMl?.farms || [];
    if (selected !== "") return farms.find((f) => f.farmRecordId === selected) || null;
    if (farms.length === 1) return farms[0];
    return null;
  }, [activeMl, selected]);
  const selectedRecord = records.find((r)=>r.id===selected) || (records.length===1 ? records[0] : null);
  const rainChance = advisory?.rainChance ?? activeSum?.rain?.chancePercent ?? null;
  const rainMm = activeSum?.rain?.mm ?? null;

  return <AppShell><div className="space-y-6 max-w-5xl">
    <div className="card p-6">
      <h2 className="text-xl font-black text-[var(--forest)]">Recommendations</h2>
      <p className="mt-1 text-sm text-[var(--ink)]/70">Farmer-friendly guidance for the selected farm record. <b>Rule-based advice</b> (moisture/rain thresholds from available sensor and weather data) is shown separately from the <b>prediction result</b> (provisional estimate). They are independent decision-support signals, not guarantees.</p>
    </div>
    {records.length > 0 && (
      <FarmSelector
        farms={records}
        selectedFarmId={selected}
        onSelect={(id) => setSelected(id ?? "")}
      />
    )}

    <div className="card p-6 space-y-4">
    {needsSelection ? <p className="rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">Select a farm above to view its recommendations.</p> : (
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-[var(--leaf)]/20 bg-[var(--obsidian-card-hi)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-black text-[var(--forest)]">Rule-based advice</h3>
            <span className="rounded-full bg-[var(--leaf-light)] px-2.5 py-1 text-[11px] font-bold text-[var(--forest)]">Rule-based only</span>
          </div>
          <p className="mt-1 text-xs text-[var(--ink)]/60">Derived from available stored sensor readings and weather/rain information for this farm record using fixed agronomic thresholds (and crop-appropriate moisture range when configured).</p>
          {!activeSum || !advisory ? (
            <p className="mt-3 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">No rule-based recommendation available yet for this farm record. Register sensors and collect readings for it to receive guidance.</p>
          ) : (
            <div className="mt-3 space-y-3">
              <div className="rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--ink)]">{ruleText}</div>
              <div className="rounded-xl bg-[var(--cream)] p-4 text-sm space-y-1">
                <div><span className="font-bold text-[var(--forest)]">Crop / stage:</span> {[selectedRecord?.crop_name || activeSum.farm?.crop, activeSum.farm?.stage].filter(Boolean).join(" · ") || "Not available"}</div>
                <div><span className="font-bold text-[var(--forest)]">Ideal moisture range:</span> {activeSum.ideal ? `${activeSum.ideal.min}%–${activeSum.ideal.max}%${activeSum.ideal.isDefault ? " (default)" : ""}` : "–"}</div>
                <div><span className="font-bold text-[var(--forest)]">Current moisture:</span> {advisory.moisture==null?"No data":`${advisory.moisture}%`}</div>
                <div><span className="font-bold text-[var(--forest)]">Rain chance (24h):</span> {rainChance==null?"Not available":`${rainChance}%`}{rainMm!=null?` (${rainMm} mm forecast)`:''}</div>
              </div>
              <p className="text-xs text-[var(--ink)]/60">Basis: {x.advisory.badge} (fixed threshold rules).</p>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[var(--leaf)]/20 bg-[var(--obsidian-card-hi)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-black text-[var(--forest)]">Prediction</h3>
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900">Provisional estimate</span>
          </div>
          <p className="mt-1 text-xs text-[var(--ink)]/60">Separate from rule-based advice. Generated from that farm record’s available stored sensor/weather inputs. Shown only when real data is available; no fake data is used.</p>
          {mlLoading ? (
            <p className="mt-3 rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">Loading prediction...</p>
          ) : !mlFarm ? (
            <p className="mt-3 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">No prediction available for this farm record.</p>
          ) : mlFarm.status === "ok" && mlFarm.prediction ? (
            <div className="mt-3 space-y-3">
              <div className={`rounded-xl p-4 text-sm ${mlFarm.prediction.irrigation_needed ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-800"}`}>
                <div className="font-bold">{mlFarm.prediction.label}</div>
                <div className="mt-1">Probability / Confidence: <b>{mlFarm.confidence == null ? "Not available" : `${Math.round(mlFarm.confidence * 100)}%`}</b></div>
                {mlFarm.prediction.water_litres != null && mlFarm.prediction.water_litres > 0 && (
                  <div className="mt-1">Estimated Water: <b>{Math.round(mlFarm.prediction.water_litres).toLocaleString("en-IN")} L</b>{mlFarm.prediction.amount_mm != null ? ` (${mlFarm.prediction.amount_mm.toFixed(1)} mm)` : ""}</div>
                )}
              </div>
              <div className="rounded-xl bg-[var(--cream)] p-3 text-xs text-[var(--ink)]/80"><b>Missing inputs:</b> {mlFarm.missingFeatures && mlFarm.missingFeatures.length ? mlFarm.missingFeatures.join(", ") : "None reported"}</div>
              <p className="text-[11px] text-amber-900"><b>Provisional estimate:</b> {mlFarm.note || ml?.note || "This is a provisional estimate (not scientifically validated). Decision support only."}</p>
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                <p className="font-bold">Prediction unavailable</p>
                <p className="mt-1">{mlFarm.error || "Insufficient stored sensor/weather data for this farm record. No prediction generated."}</p>
              </div>
              <p className="text-[11px] text-amber-900"><b>Provisional estimate:</b> {mlFarm.note || ml?.note || "This is a provisional estimate (not scientifically validated). Decision support only."}</p>
            </div>
          )}
        </section>
      </div>
    )}
    </div>
  </div></AppShell>;
}