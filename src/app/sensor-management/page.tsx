"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";

type FarmRecord = { id: number; farm_name?: string; crop_name?: string; location?: string };
type Sensor = { id: number; sensor_id: string; sensor_name: string; sensor_type: string; associated_farm?: string; sensor_location?: string; installation_date?: string; status?: string };
type HistorySensor = { sensor_id: string; first_seen?: string; last_seen?: string; reading_count?: number };

type Row = {
  key: string;
  sensor_id: string;
  sensor_name: string;
  sensor_type: string;
  associated_farm: string;
  sensor_location: string;
  installation_date: string;
  status: string;
  last_received: string;
  reading_count?: number;
};

export default function SensorManagementPage() { return <SessionGuard><Page /></SessionGuard>; }
function Page() {
  const [farmRecords, setFarmRecords] = useState<FarmRecord[]>([]);
  const [selectedRecordId, setSelectedRecordId] = useState<number | "">("");
  const [sensors, setSensors] = useState<Sensor[]>([]);
  const [history, setHistory] = useState<HistorySensor[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/crop-history", { cache: "no-store" }).then((r) => r.json()).then((j) => {
      const recs: FarmRecord[] = j?.ok && Array.isArray(j.crops) ? j.crops : [];
      setFarmRecords(recs);
      if (recs.length === 1) setSelectedRecordId(recs[0].id);
    }).catch(() => {});
  }, []);

  const needsSelection = farmRecords.length > 1 && selectedRecordId === "";

  useEffect(() => {
    if (needsSelection) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const q = selectedRecordId !== "" ? `?farmRecordId=${selectedRecordId}` : "";
        const s = await fetch(`/api/sensors${q}`, { cache: "no-store" });
        const sj = await s.json().catch(() => null);
        if (cancelled) return;
        setSensors(Array.isArray(sj?.sensors) ? (sj.sensors as Sensor[]) : []);
        setHistory(Array.isArray(sj?.history) ? (sj.history as HistorySensor[]) : []);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [selectedRecordId, needsSelection]);

  const selected = farmRecords.find((r) => r.id === selectedRecordId) || farmRecords[0] || null;
  const displaySensors = needsSelection ? [] : sensors;
  const displayHistory = needsSelection ? [] : history;
  const displayLoading = needsSelection ? false : loading;

  const rows = useMemo<Row[]>(() => {
    const byId = new Map<string, HistorySensor>();
    displayHistory.forEach((h) => { if (h?.sensor_id) byId.set(String(h.sensor_id), h); });
    const out: Row[] = displaySensors.map((s) => {
      const h = byId.get(s.sensor_id);
      return {
        key: `reg-${s.id}`,
        sensor_id: s.sensor_id,
        sensor_name: s.sensor_name || "–",
        sensor_type: s.sensor_type || "–",
        associated_farm: s.associated_farm || selected?.farm_name || "–",
        sensor_location: s.sensor_location || "–",
        installation_date: s.installation_date || "–",
        status: s.status || "active",
        last_received: h?.last_seen ? new Date(h.last_seen).toLocaleString() : "–",
        reading_count: h?.reading_count,
      };
    });
    const registeredIds = new Set(displaySensors.map((s) => s.sensor_id));
    displayHistory.forEach((h) => {
      if (!h?.sensor_id || registeredIds.has(h.sensor_id)) return;
      out.push({
        key: `hist-${h.sensor_id}`,
        sensor_id: h.sensor_id,
        sensor_name: "–",
        sensor_type: "–",
        associated_farm: selected?.farm_name || "–",
        sensor_location: "–",
        installation_date: h.first_seen ? new Date(h.first_seen).toLocaleDateString() : "–",
        status: "previous",
        last_received: h.last_seen ? new Date(h.last_seen).toLocaleString() : "–",
        reading_count: h.reading_count,
      });
    });
    return out;
  }, [displaySensors, displayHistory, selected]);

  return (
    <AppShell>
      <div className="card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex-1">
            <h2 className="text-xl font-black text-[var(--forest)]">Sensors</h2>
            <p className="text-sm text-[var(--ink)]/70">Sensors for the selected farm record, including currently registered sensors and sensors with previous recorded readings for that farm.</p>
            {farmRecords.length > 1 && (
              <div className="mt-3 max-w-md">
                <label className="label">Farm record</label>
                <select className="field" value={selectedRecordId} onChange={(e) => setSelectedRecordId(e.target.value ? Number(e.target.value) : "")}>
                  <option value="">Select farm record...</option>
                  {farmRecords.map((r) => <option key={r.id} value={r.id}>{r.farm_name || "Farm"}{r.location ? ` — ${r.location}` : ""}{r.crop_name ? ` (${r.crop_name})` : ""}</option>)}
                </select>
              </div>
            )}
          </div>
          <div className="flex gap-2">
            <Link href="/sensor-registration" className="btn-primary">Add / Register Sensors</Link>
            <Link href="/sensor-data-input" className="btn-outline">Sensor Data Input</Link>
          </div>
        </div>

        {needsSelection ? (
          <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">Select a farm record to view its sensors.</p>
        ) : displayLoading ? <p className="mt-4 text-sm">Loading...</p> : rows.length === 0 ? (
          <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">No sensors or sensor readings found for this farm record. Use <b>Add / Register Sensors</b> to register sensors, or submit readings in Sensor Data Input for the selected farm.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead><tr className="border-b text-left text-[var(--forest)]"><th className="py-2 pr-3">Sensor ID</th><th className="py-2 pr-3">Sensor name</th><th className="py-2 pr-3">Type</th><th className="py-2 pr-3">Associated farm</th><th className="py-2 pr-3">Location</th><th className="py-2 pr-3">Registration/First seen</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">Last received reading</th><th className="py-2 pr-3">Readings</th></tr></thead>
              <tbody>{rows.map((s) => (
                <tr key={s.key} className="border-b">
                  <td className="py-2 pr-3 font-medium">{s.sensor_id}</td>
                  <td className="py-2 pr-3">{s.sensor_name}</td>
                  <td className="py-2 pr-3">{s.sensor_type}</td>
                  <td className="py-2 pr-3">{s.associated_farm}</td>
                  <td className="py-2 pr-3">{s.sensor_location}</td>
                  <td className="py-2 pr-3">{s.installation_date}</td>
                  <td className="py-2 pr-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${s.status === "active" ? "bg-green-100 text-green-800" : s.status === "previous" ? "bg-blue-100 text-blue-800" : "bg-gray-100 text-gray-700"}`}>
                      {s.status === "previous" ? "previously recorded" : s.status}
                    </span>
                  </td>
                  <td className="py-2 pr-3">{s.last_received}</td>
                  <td className="py-2 pr-3">{s.reading_count ?? "–"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}
