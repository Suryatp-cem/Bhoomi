"use client";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { extraDicts, fmt } from "@/translations/dashboardExtras";
import { useI18n } from "@/lib/i18n";

export default function IrrigationRecommendationsPage() { return <SessionGuard><Page/></SessionGuard>; }
function Page(){
  const { lang } = useI18n();
  const x = extraDicts[lang];
  const [sum,setSum]=useState<{ advisory?: { code?: string; moisture?: number | null; rainChance?: number | null }; ideal?: { min: number; max: number } } | null>(null);
  useEffect(()=>{ fetch('/api/sensors/summary?range=24h',{cache:'no-store'}).then(r=>r.json()).then(j=>setSum(j?.ok?j:null)).catch(()=>setSum(null)); },[]);
  const advisory = sum?.advisory;
  const code = advisory?.code || "";
  const text = advisory ? fmt((x.advisory.codes as Record<string,string>)[code] || code || "No recommendation available.", { moisture: advisory.moisture ?? '', chance: advisory.rainChance ?? '' }) : null;
  return <AppShell><div className="card p-6 max-w-3xl"><h2 className="text-xl font-black text-[var(--forest)]">Recommendations</h2><p className="mt-1 text-sm text-[var(--ink)]/70">Farmer-friendly guidance from available rule-based insights. Not AI-generated predictions.</p>
    {!sum || !advisory ? <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">No recommendation available yet. Register a farm and collect sensor readings to receive rule-based guidance.</p> : <div className="mt-4 space-y-3"><div className="rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--ink)]">{text}</div><div className="rounded-xl bg-[var(--cream)] p-4 text-sm"><div><span className="font-bold text-[var(--forest)]">Ideal moisture:</span> {sum.ideal ? `${sum.ideal.min}%–${sum.ideal.max}%` : '–'}</div><div><span className="font-bold text-[var(--forest)]">Current moisture:</span> {advisory.moisture==null?'No data':`${advisory.moisture}%`}</div><div><span className="font-bold text-[var(--forest)]">Rain chance (24h):</span> {advisory.rainChance==null?'Not available':`${advisory.rainChance}%`}</div></div><p className="text-xs text-[var(--ink)]/60">Badge: {x.advisory.badge}</p></div>}
  </div></AppShell>;
}
