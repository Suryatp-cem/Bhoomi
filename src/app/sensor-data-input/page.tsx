"use client";
import { useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";

export default function SensorDataInputPage() { return <SessionGuard><Page /></SessionGuard>; }

function Page() {
  const [form, setForm] = useState({ sensor_id: "SENSOR-001", moisture: "42", temperature: "29", humidity: "68", water_level: "55", rainfall: "0" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const set = (k: keyof typeof form, v: string) => { setForm((p) => ({ ...p, [k]: v })); setMsg(null); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setBusy(true);
    try {
      const body: Record<string, unknown> = { sensor_id: form.sensor_id.trim(), sensor_type: "soil" };
      (["moisture","temperature","humidity","water_level","rainfall"] as const).forEach((k) => {
        const v = form[k].trim();
        if (v !== "") body[k] = Number(v);
      });
      const res = await fetch("/api/sensors/readings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.ok) { setMsg({ type: "err", text: (j.error as string) || "Failed to submit reading." }); return; }
      setMsg({ type: "ok", text: "Reading submitted successfully. It will appear in Field Monitoring and Sensor History." });
    } catch {
      setMsg({ type: "err", text: "Network/server error." });
    } finally { setBusy(false); }
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="rounded-xl border border-dashed border-[var(--leaf)]/40 bg-[var(--leaf-light)] p-4 text-sm text-[var(--forest)]">
          <p className="font-bold">Example / test input</p>
          <p className="mt-1">This form submits a real reading to <code>/api/sensors/readings</code> for your logged-in farm. Sample values are prefilled (e.g. Sensor ID <code>SENSOR-001</code>, Moisture 42%, Temp 29°C, Humidity 68%). Change them and submit to verify the system end-to-end.</p>
        </div>
        <div className="card p-6">
          <h2 className="text-xl font-black text-[var(--forest)]">Submit sensor reading</h2>
          <form onSubmit={submit} className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="sm:col-span-2 text-sm"><span className="label">Sensor ID</span><input className="field" value={form.sensor_id} onChange={(e)=>set("sensor_id", e.target.value)} placeholder="e.g. SENSOR-001" required /></label>
            <label className="text-sm"><span className="label">Soil moisture (%)</span><input className="field" type="number" step="0.1" value={form.moisture} onChange={(e)=>set("moisture", e.target.value)} /></label>
            <label className="text-sm"><span className="label">Air temperature (°C)</span><input className="field" type="number" step="0.1" value={form.temperature} onChange={(e)=>set("temperature", e.target.value)} /></label>
            <label className="text-sm"><span className="label">Humidity (%)</span><input className="field" type="number" step="0.1" value={form.humidity} onChange={(e)=>set("humidity", e.target.value)} /></label>
            <label className="text-sm"><span className="label">Water level (%)</span><input className="field" type="number" step="0.1" value={form.water_level} onChange={(e)=>set("water_level", e.target.value)} /></label>
            <label className="text-sm"><span className="label">Rainfall (mm)</span><input className="field" type="number" step="0.1" value={form.rainfall} onChange={(e)=>set("rainfall", e.target.value)} /></label>
            <div className="sm:col-span-2 flex flex-wrap gap-3 items-center">
              <button type="submit" disabled={busy} className="btn-primary disabled:opacity-60">{busy ? "Submitting..." : "Submit reading"}</button>
              {msg && <span className={`text-sm font-semibold ${msg.type === "ok" ? "text-green-700" : "text-red-700"}`}>{msg.text}</span>}
            </div>
          </form>
        </div>
      </div>
    </AppShell>
  );
}
