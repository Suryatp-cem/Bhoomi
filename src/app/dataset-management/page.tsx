"use client";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";

type Dataset = { id: number; name: string; source?: string; rows?: number; labelled?: number; rejectedRows?: number; importedAt?: string; isSynthetic?: boolean; train?: number; validation?: number; test?: number; irrigationNeeded?: number };

export default function DatasetManagementPage() { return <SessionGuard><Page /></SessionGuard>; }
function Page() {
  const [ml, setMl] = useState<{ migrated?: boolean; datasets?: Dataset[]; bhoomi?: { usableRows?: number; days?: number } } | null>(null);
  const [preview, setPreview] = useState<{ rows?: Record<string, unknown>[] } | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(()=>{ (async()=>{
    try {
      const [s,p] = await Promise.all([fetch('/api/ml/dataset-summary',{cache:'no-store'}), fetch('/api/ml/training-data?page=1&pageSize=20',{cache:'no-store'})]);
      const sj = await s.json().catch(()=>null); const pj = await p.json().catch(()=>null);
      setMl(sj?.ok ? sj : null); setPreview(pj?.ok ? pj : null);
    } finally { setLoading(false); }
  })(); },[]);

  const datasets = ml?.datasets || [];
  const rows = preview?.rows || [];
  const columns = rows[0] ? Object.keys(rows[0]) : [];

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="card p-6">
          <h2 className="text-xl font-black text-[var(--forest)]">Dataset status</h2>
          <p className="mt-1 text-sm text-[var(--ink)]/70">Connected to existing dataset APIs/tables when available. No hardcoded dataset statistics are shown.</p>
          {loading ? <p className="mt-4 text-sm">Loading...</p> : ml && !ml.migrated ? <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">Dataset schema not migrated yet. Run <code>npm run migrate</code> to enable dataset tables.</p> : datasets.length === 0 ? <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">No dataset imported yet. Use dataset import scripts/APIs to populate prepared records.</p> : (
            <div className="mt-4 grid gap-4">
              {datasets.map((d)=> (
                <div key={d.id} className="rounded-xl border border-[var(--leaf)]/15 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2"><div><div className="text-lg font-bold text-[var(--forest)]">{d.name}</div><div className="text-sm text-[var(--ink)]/70">Source: {d.source || '–'}</div></div><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${d.isSynthetic?'bg-amber-100 text-amber-900':'bg-green-100 text-green-800'}`}>{d.isSynthetic ? 'Synthetic' : 'Real/application'}</span></div>
                  <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
                    {([
                      ['Records', d.rows ?? '–'],
                      ['Features', columns.length || '–'],
                      ['Labelled rows', d.labelled ?? '–'],
                      ['Rejected rows', d.rejectedRows ?? 0],
                      ['Preprocessing status', (d.rows ?? 0) > 0 ? 'Imported/prepared' : 'Not prepared'],
                      ['Import status', (d.rows ?? 0) > 0 ? 'Imported' : 'Pending'],
                      ['Last updated', d.importedAt ? new Date(d.importedAt).toLocaleString() : '–'],
                      ['Split', `${d.train ?? 0} train / ${d.validation ?? 0} val / ${d.test ?? 0} test`],
                    ] as [string, string|number][]).map(([k,v])=> <div key={k} className="rounded-lg bg-[var(--cream)] p-3"><dt className="font-semibold text-[var(--forest)]">{k}</dt><dd>{String(v)}</dd></div>)}
                  </dl>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card p-6 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-lg font-black text-[var(--forest)]">Prepared dataset preview</h3><a className="btn-outline" href="/api/ml/training-data?export=csv" onClick={(e)=>{ if(!ml?.migrated||datasets.length===0){e.preventDefault();} }}>Download CSV (if available)</a></div>
          {!ml?.migrated || datasets.length===0 ? <p className="mt-3 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">No prepared CSV/records available to preview or download.</p> : rows.length===0 ? <p className="mt-3 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">Dataset exists but preview rows are not available from this API response.</p> : (
            <div className="mt-3 overflow-x-auto"><table className="min-w-full text-xs sm:text-sm"><thead><tr className="border-b text-left text-[var(--forest)]">{columns.slice(0,12).map(c=><th key={c} className="py-2 pr-3 font-bold whitespace-nowrap">{c}</th>)}</tr></thead><tbody>{rows.slice(0,20).map((r,i)=><tr key={i} className="border-b">{columns.slice(0,12).map(c=><td key={c} className="py-2 pr-3 whitespace-nowrap">{r[c]==null?'–':String(r[c])}</td>)}</tr>)}</tbody></table></div>
          )}
          {ml?.bhoomi && <p className="mt-3 text-sm text-[var(--ink)]/70">BHOOMI readings usable for training (from API): {ml.bhoomi.usableRows ?? 0} rows across {ml.bhoomi.days ?? 0} days.</p>}
        </div>
      </div>
    </AppShell>
  );
}
