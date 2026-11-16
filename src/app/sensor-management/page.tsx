"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";

type Sensor = { id: number; sensor_id: string; sensor_name: string; sensor_type: string; associated_farm?: string; sensor_location?: string; installation_date?: string; status?: string };
type Reading = { sensor_id: string; recorded_at: string };

export default function SensorManagementPage() { return <SessionGuard><Page /></SessionGuard>; }
function Page() {
  const [sensors, setSensors] = useState<Sensor[]>([]);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [farm, setFarm] = useState<{ farm_name?: string } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [me, s, r] = await Promise.all([
          fetch("/api/me", { cache: "no-store" }),
          fetch("/api/sensors", { cache: "no-store" }),
          fetch("/api/sensors/readings?limit=100", { cache: "no-store" }),
        ]);
        const [mj, sj, rj] = await Promise.all([me.json(), s.json(), r.json()]);
        setFarm((mj?.farm as { farm_name?: string }) || null);
        setSensors(Array.isArray(sj?.sensors) ? (sj.sensors as Sensor[]) : []);
        setReadings(Array.isArray(rj?.readings) ? (rj.readings as Reading[]) : []);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const showExample = !loading && sensors.length === 0;
  const displaySensors: Sensor[] = showExample
    ? [
        { id: -1, sensor_id: "SENSOR-001", sensor_name: "North Field Moisture", sensor_type: "Soil moisture", associated_farm: farm?.farm_name || "Example Farm", sensor_location: "North plot", installation_date: "2026-10-01", status: "active" },
        { id: -2, sensor_id: "SENSOR-002", sensor_name: "Weather Node", sensor_type: "Temperature & Humidity", associated_farm: farm?.farm_name || "Example Farm", sensor_location: "Field center", installation_date: "2026-10-02", status: "active" },
      ]
    : sensors;
  const lastReading = (id: string) => readings.find((r) => r.sensor_id === id);

  return (
    <AppShell>
      <div className="card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-black text-[var(--forest)]">Registered sensors</h2>
            <p className="text-sm text-[var(--ink)]/70">Sensors associated with your farm. Registration replaces the current sensor set (backend behavior).</p>
          </div>
          <div className="flex gap-2">
            <Link href="/sensor-registration" className="btn-primary">Add / Register Sensors</Link>
            <Link href="/sensor-data-input" className="btn-outline">Sensor Data Input</Link>
          </div>
        </div>
        {showExample && (
          <div className="mt-4 rounded-xl border border-dashed border-[var(--leaf)]/40 bg-[var(--leaf-light)] p-4 text-sm text-[var(--forest)]">
            <p className="font-bold">Example sensors shown (to illustrate the layout)</p>
            <p className="mt-1">No sensors registered yet. Use <b>Add / Register Sensors</b> to register real sensors (e.g. ID <code>SENSOR-001</code>, type Soil moisture). Once registered and sending data, last received readings will appear here.</p>
          </div>
        )}
        {loading ? <p className="mt-4 text-sm">Loading...</p> : (
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead><tr className="border-b text-left text-[var(--forest)]"><th className="py-2 pr-3">Sensor ID</th><th className="py-2 pr-3">Sensor name</th><th className="py-2 pr-3">Type</th><th className="py-2 pr-3">Associated farm</th><th className="py-2 pr-3">Location</th><th className="py-2 pr-3">Registration/Install date</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">Last received reading</th></tr></thead>
              <tbody>{displaySensors.map((s) => {
                const lr = showExample ? (s.sensor_id === "SENSOR-001" ? { recorded_at: new Date().toISOString() } : null) : lastReading(s.sensor_id);
                return (
                  <tr key={s.id} className="border-b">
                    <td className="py-2 pr-3 font-medium">{s.sensor_id}</td>
                    <td className="py-2 pr-3">{s.sensor_name}</td>
                    <td className="py-2 pr-3">{s.sensor_type}</td>
                    <td className="py-2 pr-3">{s.associated_farm || farm?.farm_name || "–"}</td>
                    <td className="py-2 pr-3">{s.sensor_location || "–"}</td>
                    <td className="py-2 pr-3">{s.installation_date || "–"}</td>
                    <td className="py-2 pr-3"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${s.status === "active" ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-700"}`}>{s.status}</span></td>
                    <td className="py-2 pr-3">{lr ? new Date(lr.recorded_at).toLocaleString() : "–"}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        )}
        {!showExample && sensors.length > 0 && <p className="mt-4 text-xs text-[var(--ink)]/60">Use &quot;Add / Register Sensors&quot; to update sensor records. View details in table and history pages.</p>}
      </div>
    </AppShell>
  );
}
