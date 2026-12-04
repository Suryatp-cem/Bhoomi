"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Filter, ChevronRight, X } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { FarmSelector } from "@/components/FarmSelector";

type PredictionRecord = {
  id: string;
  farm_id: number;
  farm_record_id: number | null;
  crop_type: string | null;
  input_features: Record<string, unknown>;
  prediction_value: number | null;
  irrigation_needed: boolean | null;
  prediction_label: string | null;
  confidence: number | null;
  probabilities: Record<string, number> | null;
  missing_features: string[] | null;
  provisional_label: boolean;
  label_rule: string | null;
  note: string | null;
  source: string;
  scenario_name: string | null;
  created_at: string;
};

type FarmRecord = { id: number; farm_name: string | null; crop_name: string | null; location: string | null };

type FilterState = { search: string; farmRecordId: string; status: string; dateFrom: string; dateTo: string };

export default function PredictionHistoryPage() {
  return (<SessionGuard><HistoryPage /></SessionGuard>);
}

function DetailView({ record }: { record: PredictionRecord | null }) {
  if (!record) return null;
  return (
    <div className="space-y-3 text-sm">
      <p><strong>ID:</strong> {record.id}</p>
      <p><strong>Date:</strong> {new Date(record.created_at).toLocaleString()}</p>
      <p><strong>Crop:</strong> {record.crop_type ?? "—"}</p>
      <p><strong>Prediction:</strong> {record.prediction_label ?? "—"}</p>
      <p><strong>Irrigation needed:</strong> {record.irrigation_needed == null ? "—" : record.irrigation_needed ? "Yes" : "No"}</p>
      <p><strong>Confidence:</strong> {record.confidence != null ? `${(record.confidence * 100).toFixed(1)}%` : "—"}</p>
      <p><strong>Source:</strong> {record.source}</p>
      {record.note && <p><strong>Note:</strong> {record.note}</p>}
    </div>
  );
}

function HistoryPage() {
  const [records, setRecords] = useState<PredictionRecord[]>([]);
  const [farmRecords, setFarmRecords] = useState<FarmRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const limit = 25;
  const [selectedRecordId, setSelectedRecordId] = useState<number | "">("");
  const [filter, setFilter] = useState<FilterState>({
    search: "", farmRecordId: "", status: "all", dateFrom: "", dateTo: "",
  });
  const [detailId, setDetailId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const needsSelection = farmRecords.length > 1 && selectedRecordId === "";

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/crop-history", { cache: "no-store" });
        const j = await res.json().catch(() => ({}));
        if (cancelled) return;
        const recs: FarmRecord[] = j?.ok && Array.isArray(j.crops) ? j.crops : [];
        setFarmRecords(recs);
        if (recs.length === 1) setSelectedRecordId(recs[0].id);
      } catch { if (!cancelled) setFarmRecords([]); }
    })();
    return () => { cancelled = true; };
  }, []);

  const recordLabels: Record<string, string> = {};
  farmRecords.forEach((r) => { recordLabels[String(r.id)] = r.farm_name || `Farm #${r.id}`; });

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    let cancelled = false;
    try {
      const params = new URLSearchParams();
      params.set("limit", String(limit));
      params.set("offset", String((page - 1) * limit));
      if (selectedRecordId !== "") params.set("farmRecordId", String(selectedRecordId));
      if (filter.search) params.set("search", filter.search);
      if (filter.farmRecordId) params.set("farmRecordId", filter.farmRecordId);
      if (filter.status && filter.status !== "all") params.set("status", filter.status);
      if (filter.dateFrom) params.set("dateFrom", filter.dateFrom);
      if (filter.dateTo) params.set("dateTo", filter.dateTo);
      const res = await fetch(`/api/prediction-history?${params.toString()}`, { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      if (cancelled) return;
      if (!res.ok || !j.ok) {
        setRecords([]); setTotal(0);
        setError(typeof j.error === "string" ? j.error : "Failed to load prediction history.");
      } else {
        setRecords(Array.isArray(j.records) ? j.records : []);
        setTotal(Number(j.total ?? j.count ?? 0));
      }
    } catch {
      if (!cancelled) { setRecords([]); setTotal(0); setError("Could not load prediction history."); }
    } finally { if (!cancelled) setLoading(false); }
    return () => { cancelled = true; };
  }, [page, selectedRecordId, filter, limit]);

  useEffect(() => {
    const t = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(t);
  }, [load]);

  const filtered = useMemo(() => {
    const searchLower = filter.search.toLowerCase();
    return records.filter((r) => {
      const labelMatch = (r.prediction_label ?? "").toLowerCase().includes(searchLower);
      const sourceMatch = r.source.toLowerCase().includes(searchLower);
      const cropMatch = (r.crop_type ?? "").toLowerCase().includes(searchLower);
      const statusMatch = filter.status === "all" ||
        (r.irrigation_needed === true && filter.status === "irrigate") ||
        (r.irrigation_needed === false && filter.status === "no_action");
      const dateOk =
        (!filter.dateFrom || new Date(r.created_at) >= new Date(filter.dateFrom)) &&
        (!filter.dateTo || new Date(r.created_at) <= new Date(filter.dateTo));
      return (labelMatch || sourceMatch || cropMatch) && statusMatch && dateOk;
    });
  }, [records, filter]);

  const pages = Math.max(1, Math.ceil(total / limit));
  const selectedFarm = useMemo(() => farmRecords.find((r) => r.id === Number(selectedRecordId)) || null, [farmRecords, selectedRecordId]);

  const exportCsv = () => {
    setExporting(true);
    const headers = ["ID", "Date", "Farm Record", "Crop", "Prediction", "Irrigation Needed", "Confidence", "Source", "Scenario"];
    const rows = filtered.map((r) => [
      r.id, new Date(r.created_at).toLocaleString(), r.farm_record_id ?? "", r.crop_type ?? "",
      r.prediction_label ?? "", r.irrigation_needed == null ? "—" : r.irrigation_needed ? "Yes" : "No",
      r.confidence != null ? `${(r.confidence * 100).toFixed(1)}%` : "—", r.source, r.scenario_name ?? "",
    ]);
    const csv = [headers.join(","), ...rows.map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bhoomi-prediction-history-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setExporting(false);
  };

  return (
    <AppShell title="Prediction History">
      <div className="space-y-6">
        {farmRecords.length > 0 && (
          <FarmSelector
            farms={farmRecords}
            selectedFarmId={selectedRecordId}
            onSelect={(id) => {
              setSelectedRecordId(id ?? "");
              setPage(1);
            }}
          />
        )}

        {loading ? (
          <div className="card p-6 flex items-center justify-center min-h-[240px]">
            <p className="text-sm font-semibold text-[var(--forest)]">Loading prediction history…</p>
          </div>
        ) : needsSelection ? (
          <div className="card p-6">
            <p className="rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">
              Select a farm above to view its prediction history.
            </p>
          </div>
        ) : (
        <div className="card p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-xl font-black text-[var(--forest)]">Irrigation Prediction History</h2>
              <p className="mt-1 text-sm text-[var(--ink)]/70">
                Saved ML predictions and agronomic recommendations for <b>{selectedFarm?.farm_name || "the selected farm"}</b>.
                Predictions are kept separate from actual irrigation events.
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={exportCsv} disabled={exporting || filtered.length === 0} className="flex items-center gap-2 btn-outline disabled:opacity-50">
                <Download size={16} /> Export CSV
              </button>
              <button type="button" onClick={() => setDetailId(null)} className="btn-outline">
                <X size={16} /> Clear detail
              </button>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-4 lg:grid-cols-5 mb-4">
            <div>
              <label className="block text-xs font-semibold text-[var(--ink)]/60 mb-1">Search</label>
              <input type="text" className="field w-full" value={filter.search} onChange={(e) => setFilter({ ...filter, search: e.target.value,  })} placeholder="Crop, prediction, source…" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--ink)]/60 mb-1">Status</label>
              <select className="field w-full" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value,  })}>
                <option value="all">All decisions</option>
                <option value="irrigate">Irrigation needed</option>
                <option value="no_action">No irrigation</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--ink)]/60 mb-1">From date</label>
              <input type="date" className="field w-full" value={filter.dateFrom} onChange={(e) => setFilter({ ...filter, dateFrom: e.target.value,  })} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--ink)]/60 mb-1">To date</label>
              <input type="date" className="field w-full" value={filter.dateTo} onChange={(e) => setFilter({ ...filter, dateTo: e.target.value,  })} />
            </div>
            <div className="flex items-end">
              <button type="button" onClick={load} className="btn-primary w-full"><Filter size={16} /> Apply</button>
            </div>
          </div>
          {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--forest)]/10 text-left text-[var(--forest)]">
                  <th className="py-3 pr-4 font-bold">Date / Time</th>
                  <th className="py-3 pr-4 font-bold">Farm Record</th>
                  <th className="py-3 pr-4 font-bold">Crop</th>
                  <th className="py-3 pr-4 font-bold">Prediction</th>
                  <th className="py-3 pr-4 font-bold">Confidence</th>
                  <th className="py-3 pr-4 font-bold">Source</th>
                  <th className="py-3 pr-4 font-bold text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr><td colSpan={7} className="py-8 text-center text-[var(--ink)]/50">No prediction records found.</td></tr>
                ) : (
                  filtered.map((r) => (
                    <tr key={r.id} className="border-b border-[var(--forest)]/5 hover:bg-[var(--cream)]/30 group cursor-pointer" onClick={() => setDetailId(r.id)}>
                      <td className="py-3 pr-4 whitespace-nowrap text-[var(--ink)]">{new Date(r.created_at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</td>
                      <td className="py-3 pr-4">{recordLabels[String(r.farm_record_id)] || "—"}</td>
                      <td className="py-3 pr-4">{r.crop_type ?? "—"}</td>
                      <td className="py-3 pr-4"><span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${r.irrigation_needed === true ? "bg-red-50 text-red-700 border border-red-100" : r.irrigation_needed === false ? "bg-green-50 text-green-700 border border-green-100" : "bg-gray-50 text-gray-500 border border-gray-100"}`}>{r.prediction_label ?? "—"}</span></td>
                      <td className="py-3 pr-4">{r.confidence != null ? `${(r.confidence * 100).toFixed(0)}%` : "—"}</td>
                      <td className="py-3 pr-4 text-[var(--ink)]/60">{r.source}</td>
                      <td className="py-3 pr-4 text-right">{detailId === r.id ? (<span className="flex items-center justify-end gap-1 text-[var(--forest)]"><svg className="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg></span>) : (<ChevronRight size={14} className="text-[var(--ink)]/40 group-hover:text-[var(--forest)]" />)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
              <div>Page {page} of {pages}</div>
              <div className="flex gap-1">
                <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="btn-outline disabled:opacity-50 min-h-10 px-3">Previous</button>
                <button type="button" disabled={page >= pages} onClick={() => setPage((p) => Math.min(pages, p + 1))} className="btn-outline disabled:opacity-50 min-h-10 px-3">Next</button>
              </div>
            </div>
          )}
        </div>
        )}
        {detailId && (
          <div className="card p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-black text-[var(--forest)]">Prediction Detail</h3>
              <button type="button" onClick={() => setDetailId(null)} className="text-xs text-[var(--ink)]/50 hover:text-[var(--forest)]">Close</button>
            </div>
            <DetailView record={filtered.find((r) => r.id === detailId) ?? null} />
          </div>
        )}
      </div>
    </AppShell>
  );
}
