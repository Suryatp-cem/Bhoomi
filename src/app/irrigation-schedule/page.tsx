"use client";

import { useCallback, useEffect, useMemo, useState, FormEvent } from "react";
import { Calendar, Clock, CheckCircle2, Download, Edit2, Plus, Trash2, X, ChevronLeft, ChevronRight } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { FarmSelector } from "@/components/FarmSelector";

type ScheduleRow = {
  id: number; farmer_id: number; farm_id: number | null; farm_record_id: number | null;
  crop_name: string | null; growth_stage: string | null; status: string; suggested_at: string;
  scheduled_date: string | null; scheduled_time: string | null; confirmed_at: string | null;
  completed_at: string | null; prediction_id: string | null; soil_moisture_at_prediction: number | null;
  irrigation_amount_mm: number | null; water_litres: number | null; irrigation_probability: number | null;
  notes: string | null; created_at: string; updated_at: string;
};

type FarmRecord = { id: number; farm_name: string | null; crop_name: string | null; location: string | null };
type ViewMode = "calendar" | "weekly" | "list";
type FilterStatus = "all" | "suggested" | "scheduled" | "confirmed" | "completed" | "cancelled" | "skipped";

export default function IrrigationSchedulePage() {
  return (<SessionGuard><SchedulePage /></SessionGuard>);
}

function SchedulePage() {
  const [schedules, setSchedules] = useState<ScheduleRow[]>([]);
  const [farmRecords, setFarmRecords] = useState<FarmRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [statusFilter, setStatusFilter] = useState<FilterStatus>("all");
  const [selectedRecordId, setSelectedRecordId] = useState<number | "">("");
  const [openModal, setOpenModal] = useState(false);
  const [modalMode, setModalMode] = useState<"create" | "edit">("create");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [completingId, setCompletingId] = useState<number | null>(null);

  const [form, setForm] = useState({
    farm_record_id: "", crop_name: "", growth_stage: "", status: "suggested",
    scheduled_date: "", scheduled_time: "06:00", soil_moisture_at_prediction: "",
    irrigation_amount_mm: "", water_litres: "", irrigation_probability: "", notes: "",
  });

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

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    let cancelled = false;
    try {
      const q = selectedRecordId !== "" ? `&farmRecordId=${selectedRecordId}` : "";
      const res = await fetch(`/api/irrigation-schedule?limit=50${q}`, { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      const all: ScheduleRow[] = Array.isArray(j.schedules) ? j.schedules : [];
      if (cancelled) return;
      setSchedules(all.filter((s) => !["completed", "cancelled", "skipped"].includes(s.status)));
    } catch { if (!cancelled) setError("Failed to load schedules."); }
    finally { if (!cancelled) setLoading(false); }
    return () => { cancelled = true; };
  }, [selectedRecordId]);

  useEffect(() => {
    const t = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(t);
  }, [load]);

  const filtered = useMemo(() => {
    return schedules.filter((s) => statusFilter === "all" || s.status === statusFilter);
  }, [schedules, statusFilter]);

  const upcoming = filtered.filter((s) => !["completed", "cancelled", "skipped"].includes(s.status));
  const completed = filtered.filter((s) => s.status === "completed");
  const missed = filtered.filter((s) => s.status === "skipped");

  const completeSchedule = async (id: number, action: "completed" | "cannot") => {
    setCompletingId(id);
    try {
      const body: Record<string, unknown> = { action };
      const res = await fetch(`/api/irrigation-schedule/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok && j.ok) {
        load();
      } else {
        alert(j.error || "Could not update.");
      }
    } finally { setCompletingId(null); }
  };

  const createSchedule = async () => {
    setSaving(true);
    try {
      const body = {
        farm_record_id: selectedRecordId !== "" ? selectedRecordId : undefined,
        crop_name: form.crop_name,
        growth_stage: form.growth_stage,
        status: form.status,
        scheduled_date: form.scheduled_date || null,
        scheduled_time: form.scheduled_time || null,
        soil_moisture_at_prediction: form.soil_moisture_at_prediction ? parseFloat(form.soil_moisture_at_prediction) : null,
        irrigation_amount_mm: form.irrigation_amount_mm ? parseFloat(form.irrigation_amount_mm) : null,
        water_litres: form.water_litres ? parseFloat(form.water_litres) : null,
        irrigation_probability: form.irrigation_probability ? parseFloat(form.irrigation_probability) : null,
        notes: form.notes || null,
      };
      const res = await fetch("/api/irrigation-schedule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok && j.ok) {
        setOpenModal(false);
        setForm({
          farm_record_id: "", crop_name: "", growth_stage: "", status: "suggested",
          scheduled_date: "", scheduled_time: "06:00", soil_moisture_at_prediction: "",
          irrigation_amount_mm: "", water_litres: "", irrigation_probability: "", notes: "",
        });
        load();
      } else {
        alert(j.error || "Could not save schedule.");
      }
    } finally { setSaving(false); }
  };

  const updateSchedule = async (id: number, updates: Record<string, unknown>) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/irrigation-schedule/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok && j.ok) {
        setOpenModal(false);
        load();
      } else {
        alert(j.error || "Could not update.");
      }
    } finally { setSaving(false); }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (modalMode === "create") createSchedule();
    else updateSchedule(editingId!, { status: form.status, scheduled_date: form.scheduled_date, scheduled_time: form.scheduled_time, notes: form.notes, irrigation_amount_mm: form.irrigation_amount_mm ? parseFloat(form.irrigation_amount_mm) : null, water_litres: form.water_litres ? parseFloat(form.water_litres) : null });
  };
  const deleteSchedule = async (id: number) => {
    if (!window.confirm("Delete this irrigation schedule?")) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/irrigation-schedule/${id}`, { method: "DELETE" });
      if (res.ok) load();
      else alert("Could not delete.");
    } finally { setSaving(false); }
  };

  const fmtDate = (iso: string | null) => {
    if (!iso) return "—";
    try { return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }); } catch { return iso; }
  };
  const fmtTime = (iso: string | null) => {
    if (!iso) return "";
    try { return new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }); } catch { return ""; }
  };
  const todayStr = new Date().toISOString().split("T")[0];

  const statusColor = (s: string) => {
    if (s === "completed") return "bg-green-50 text-green-700 border-green-200";
    if (s === "cancelled" || s === "skipped") return "bg-gray-50 text-gray-500 border-gray-200";
    if (s === "confirmed") return "bg-blue-50 text-blue-700 border-blue-200";
    if (s === "scheduled") return "bg-amber-50 text-amber-700 border-amber-200";
    return "bg-orange-50 text-orange-700 border-orange-200";
  };
  const statusLabel = (s: string) => {
    return ({ suggested: "Suggested", scheduled: "Scheduled", confirmed: "Confirmed", completed: "✓ Done", cancelled: "Cancelled", skipped: "Could Not Do" } as Record<string, string>)[s] || s;
  };

  const recordLabels: Record<string, string> = {};
  farmRecords.forEach((r) => { recordLabels[String(r.id)] = r.farm_name || `Farm #${r.id}`; });

  return (
    <AppShell title="Irrigation Schedule">
      <div className="space-y-6">
        {farmRecords.length > 0 && (
          <FarmSelector
            farms={farmRecords}
            selectedFarmId={selectedRecordId}
            onSelect={(id) => setSelectedRecordId(id ?? "")}
          />
        )}

        {loading ? (
          <div className="card p-6 flex items-center gap-2 text-sm font-semibold text-[var(--forest)]">
            <svg className="animate-spin h-5 w-5 text-[var(--forest)]" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg> Loading schedule…
          </div>
        ) : needsSelection ? (
          <div className="card p-6">
            <p className="rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">Select a farm above to view or manage its irrigation schedules.</p>
          </div>
        ) : !schedules.length ? (
          <div className="card p-8 text-center">
            <svg className="mx-auto h-10 w-10 text-[var(--forest)]/30 mb-3" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7V3a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-7"></path></svg>
            <p className="font-bold text-lg">No irrigation scheduled</p>
            <p className="mt-1 text-sm text-[var(--ink)]/60">Go to &quot;Irrigation Management&quot; to generate a schedule for this farm, or add one here.</p>
          </div>
        ) : (
        <div className="card p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-xl font-black text-[var(--forest)]">Irrigation Schedule</h2>
              <p className="mt-1 text-sm text-[var(--ink)]/70">Manage irrigation schedules for <b>{selectedRecordId !== "" ? recordLabels[String(selectedRecordId)] || "the selected farm" : "the selected farm"}</b>. Create, edit, complete, or cancel irrigation events.</p>
            </div>
            <div className="flex gap-1">
              <button type="button" onClick={() => { setModalMode("create"); setEditingId(null); setForm({ farm_record_id: String(selectedRecordId), crop_name: "", growth_stage: "", status: "suggested", scheduled_date: "", scheduled_time: "06:00", soil_moisture_at_prediction: "", irrigation_amount_mm: "", water_litres: "", irrigation_probability: "", notes: "" }); setOpenModal(true); }} className="btn-primary flex items-center gap-2">
                <Plus size={16} /> Add Irrigation Event
              </button>
            </div>
          </div>
          <div className="flex gap-1 rounded-lg border border-[var(--forest)]/10 p-1">
            {["calendar", "weekly", "list"].map((key) => {
              const label = key.charAt(0).toUpperCase() + key.slice(1);
              const cn = `px-3 py-1.5 text-sm rounded-md transition-colors ${viewMode === key ? "bg-[var(--forest)] text-white" : "text-[var(--ink)]/60 hover:bg-[var(--cream)]/30"}`;
              return (
                <button key={key} type="button" onClick={() => setViewMode(key as ViewMode)} className={cn}>{label}</button>
              );
            })}
          </div>
          <div className="mt-3 flex gap-2">
            {["all", "suggested", "scheduled", "confirmed", "completed", "cancelled", "skipped"].map((key) => {
              const label = key.charAt(0).toUpperCase() + key.slice(1);
              const cn = `px-3 py-1.5 rounded-md text-sm transition-colors ${statusFilter === key ? "bg-[var(--forest)] text-white" : "text-[var(--ink)]/60 hover:bg-[var(--cream)]/30 border border-[var(--forest)]/10"}`;
              return (
                <button key={key} type="button" onClick={() => setStatusFilter(key as FilterStatus)} className={cn}>{label}</button>
              );
            })}
          </div>
          {error && <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-[var(--leaf-light)] p-4"><p className="text-xs font-bold text-[var(--forest)]/60 uppercase">Upcoming</p><p className="text-2xl font-black text-[var(--forest)]">{upcoming.length}</p></div>
            <div className="rounded-xl bg-[var(--cream)] p-4"><p className="text-xs font-bold text-[var(--ink)]/60 uppercase">Completed</p><p className="text-2xl font-black text-[var(--ink)]">{completed.length}</p></div>
            <div className="rounded-xl bg-red-50 p-4"><p className="text-xs font-bold text-red-700/60 uppercase">Missed</p><p className="text-2xl font-black text-red-700">{missed.length}</p></div>
          </div>

          {viewMode === "list" && (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead><tr className="border-b border-[var(--forest)]/10 text-left text-[var(--forest)]"><th className="py-3 pr-4 font-bold">Date</th><th className="py-3 pr-4 font-bold">Time</th><th className="py-3 pr-4 font-bold">Crop</th><th className="py-3 pr-4 font-bold">Status</th><th className="py-3 pr-4 font-bold">Amount (mm)</th><th className="py-3 pr-4 font-bold text-right">Actions</th></tr></thead>
                <tbody>
                  {filtered.length === 0 ? (<tr><td colSpan={6} className="py-8 text-center text-[var(--ink)]/50">No irrigation schedules found.</td></tr>) : (
                    filtered.map((s) => (
                      <tr key={s.id} className="border-b border-[var(--forest)]/5 hover:bg-[var(--cream)]/30">
                        <td className="py-3 pr-4 text-[var(--ink)]">{fmtDate(s.scheduled_date)}</td>
                        <td className="py-3 pr-4 text-[var(--ink)]">{fmtTime(s.scheduled_time)}</td>
                        <td className="py-3 pr-4">{s.crop_name ?? "—"}</td>
                        <td className="py-3 pr-4"><span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold border ${statusColor(s.status)}`}>{statusLabel(s.status)}</span></td>
                        <td className="py-3 pr-4 text-[var(--ink)]">{s.irrigation_amount_mm != null ? s.irrigation_amount_mm.toFixed(1) : "—"}</td>
                        <td className="py-3 pr-4 text-right"><div className="flex items-center gap-1"><button type="button" onClick={() => { setForm({ farm_record_id: String(s.farm_record_id), crop_name: s.crop_name ?? "", growth_stage: s.growth_stage ?? "", status: s.status, scheduled_date: s.scheduled_date ?? "", scheduled_time: s.scheduled_time ?? "", soil_moisture_at_prediction: String(s.soil_moisture_at_prediction ?? ""), irrigation_amount_mm: String(s.irrigation_amount_mm ?? ""), water_litres: String(s.water_litres ?? ""), irrigation_probability: String(s.irrigation_probability ?? ""), notes: s.notes ?? "" }); setEditingId(s.id); setModalMode("edit"); setOpenModal(true); }} className="text-[var(--ink)]/60 hover:text-[var(--forest)]" title="Edit"><Edit2 size={14} /></button>{s.status === "suggested" || s.status === "scheduled" ? (<><button type="button" onClick={() => completeSchedule(s.id, "completed")} className="text-green-600/70 hover:text-green-600" title="Mark completed"><CheckCircle2 size={14} /></button><button type="button" onClick={() => completeSchedule(s.id, "cannot")} className="text-gray-500 hover:text-gray-600" title="Cannot irrigate"><X size={14} /></button></>) : null}<button type="button" onClick={() => deleteSchedule(s.id)} className="text-red-500/60 hover:text-red-500" title="Delete"><Trash2 size={14} /></button></div></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {viewMode === "calendar" && (
            <div className="card p-4"><h3 className="text-lg font-black text-[var(--forest)] mb-4">Calendar View</h3><div className="overflow-x-auto"><div className="min-w-[700px]"><div className="flex items-center justify-between mb-3"><h4 className="font-bold text-[var(--ink)]">{new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" })}</h4><div className="flex gap-1"><button type="button" className="btn-outline px-3 py-1 text-sm"><ChevronLeft size={14} /></button><button type="button" className="btn-outline px-3 py-1 text-sm"><ChevronRight size={14} /></button></div></div><div className="grid grid-cols-7 border border-[var(--forest)]/10">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (<div key={day} className="p-2 text-xs font-bold text-center text-[var(--forest)]/60 border-b border-[var(--forest)]/10">{day}</div>))}{[...Array(35)].map((_, i) => (<div key={i} className="p-2 min-h-[80px] border-b border-[var(--forest)]/5 text-xs">{filtered.some((s) => s.scheduled_date === new Date(Date.now() + i * 86400000).toISOString().split("T")[0]) && (<div className="mb-1 rounded-full bg-[var(--forest)] text-white text-[10px] font-bold px-1.5 py-0.5">{1}</div>)}</div>))}</div></div></div></div>
          )}

          {viewMode === "weekly" && (
            <div className="card p-4"><h3 className="text-lg font-black text-[var(--forest)] mb-4">Weekly Schedule</h3><div className="space-y-2">{upcoming.slice(0, 7).map((s) => (
              <div key={s.id} className="flex items-center gap-3 p-3 rounded-xl border border-[var(--forest)]/10 bg-white"><div className="w-16"><div className="text-xs font-bold text-[var(--forest)]">{new Date(s.scheduled_date!).toLocaleDateString("en-US", { weekday: "short" })}</div><div className="text-lg font-black">{new Date(s.scheduled_date!).getDate()}</div></div><div className="flex-1"><div className="font-semibold text-[var(--ink)]">{s.crop_name ?? "Irrigation"}</div><div className="text-xs text-[var(--ink)]/60">{fmtTime(s.scheduled_time)} · {statusLabel(s.status)}</div>{s.irrigation_amount_mm != null && <div className="text-xs text-[var(--ink)]/60">{s.irrigation_amount_mm.toFixed(1)} mm</div>}</div><div className="text-right"><span className={`inline-block rounded-full px-2 py-0.5 text-xs font-bold border ${statusColor(s.status)}`}>{statusLabel(s.status)}</span></div></div>
            ))}{upcoming.length === 0 && <p className="text-center text-[var(--ink)]/50 py-4">No upcoming irrigation events.</p>}</div></div>
          )}
        </div>
        )}

        {openModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setOpenModal(false)} />
            <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between mb-4"><h3 className="text-lg font-bold text-[var(--forest)]">{modalMode === "create" ? "Schedule Irrigation" : "Edit Irrigation"}</h3><button type="button" onClick={() => setOpenModal(false)} className="text-[var(--ink)]/50 hover:text-[var(--forest)]"><X size={20} /></button></div>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div><label className="block text-xs font-semibold text-[var(--ink)] mb-1">Farm record</label><select className="field w-full" value={form.farm_record_id} onChange={(e) => setForm({ ...form, farm_record_id: e.target.value })}><option value="">Select farm record</option>{farmRecords.map((r) => <option key={r.id} value={String(r.id)}>{r.farm_name || `Farm #${r.id}`}</option>)}</select></div>
                <button type="submit" disabled={saving} className="flex-1 btn-primary disabled:opacity-60">{saving ? "Saving…" : "Save"}</button>
              </form>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
