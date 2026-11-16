"use client";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";

type Me = { farm?: { crop_name?: string; growth_stage?: string; soil_type?: string } | null } | null;
type Summary = { ideal?: { min: number; max: number; isDefault?: boolean }; latest?: { moisture?: { value?: number } }; advisory?: { code?: string }; rain?: { chancePercent?: number } } | null;

export default function WaterRequirementPage() { return <SessionGuard><Page/></SessionGuard>; }
function Page(){
  const [me,setMe]=useState<Me>(null); const [sum,setSum]=useState<Summary>(null);
  useEffect(()=>{ Promise.all([fetch('/api/me',{cache:'no-store'}),fetch('/api/sensors/summary?range=7d',{cache:'no-store'})]).then(async([a,b])=>{setMe(await a.json().catch(()=>null)); const sj=await b.json().catch(()=>null); setSum(sj?.ok?sj:null);}); },[]);
  const farm=me?.farm; const ideal=sum?.ideal; const moisture=sum?.latest?.moisture?.value;
  return <AppShell><div className="card p-6"><h2 className="text-xl font-black text-[var(--forest)]">Water requirement analysis</h2><p className="mt-2 text-sm text-[var(--ink)]/70">Based on available farm/crop context and latest sensor/weather-derived insights from existing APIs. No fabricated calculations are shown.</p>
    {!farm ? <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">Register a farm to view analysis inputs.</p> : <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">{[["Crop", farm.crop_name||'–'],["Growth stage", farm.growth_stage||'–'],["Soil type", farm.soil_type||'–'],["Current soil moisture", moisture==null?'No reading':`${moisture}%`],["Ideal moisture range", ideal?`${ideal.min}%–${ideal.max}%${ideal.isDefault?' (general)':''}`:'–'],["Advisory (rule-based)", sum?.advisory?.code?String(sum.advisory.code).replace(/_/g,' '):'Not available'],["Rain chance (24h)", sum?.rain?.chancePercent!=null?`${sum.rain.chancePercent}%`:'Not available'],["Weather", 'See Weather module for forecast details']].map(([k,v])=> <div key={String(k)} className="rounded-xl bg-[var(--cream)] p-4"><dt className="font-bold text-[var(--forest)]">{k}</dt><dd className="mt-1">{String(v)}</dd></div>)}</dl>}
  </div></AppShell>;
}
