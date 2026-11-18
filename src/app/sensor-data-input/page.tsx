"use client";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";

export default function SensorDataInputPage() { return <SessionGuard><Page /></SessionGuard>; }

type FarmRecord = { id: number; farm_name?: string; crop_name?: string; location?: string };
type FieldErrors = Record<string, string>;
const FIELD_LABEL: Record<string, string> = {
  sensor_id: "Sensor ID",
  moisture: "Soil moisture",
  soil_temperature: "Soil temperature",
  temperature: "Air temperature",
  humidity: "Humidity",
  water_level: "Water level",
  rainfall: "Rainfall",
  recorded_at: "Recorded time",
};

function Page() {
  const [farmRecords, setFarmRecords] = useState<FarmRecord[]>([]);
  const [selectedRecordId, setSelectedRecordId] = useState<number | "">("");
  const [form, setForm] = useState({ sensor_id: "SENSOR-001", moisture: "", soil_temperature: "", temperature: "", humidity: "", water_level: "", rainfall: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [generalErrors, setGeneralErrors] = useState<string[]>([]);

  useEffect(() => {
    fetch("/api/crop-history", { cache: "no-store" }).then((r) => r.json()).then((j) => {
      const recs: FarmRecord[] = j?.ok && Array.isArray(j.crops) ? j.crops : [];
      setFarmRecords(recs);
      if (recs.length === 1) setSelectedRecordId(recs[0].id);
    }).catch(() => {});
  }, []);

  const set = (k: keyof typeof form, v: string) => {
    setForm((p) => ({ ...p, [k]: v }));
    setMsg(null);
    setFieldErrors((p) => { const n = { ...p }; delete n[k]; return n; });
    setGeneralErrors([]);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setFieldErrors({});
    setGeneralErrors([]);
    if (farmRecords.length > 1 && selectedRecordId === "") {
      setGeneralErrors(["Select a farm record before submitting readings."]);
      setMsg({ type: "err", text: "Select a farm record before submitting readings." });
      return;
    }
    const body: Record<string, unknown> = { sensor_id: form.sensor_id.trim(), farmRecordId: selectedRecordId || undefined };
    const localErrors: FieldErrors = {};
    if (!form.sensor_id.trim()) localErrors.sensor_id = "Sensor ID is required.";
    const map: Record<string, string> = {
      moisture: "soil_moisture",
      soil_temperature: "soil_temperature",
      temperature: "air_temperature",
      humidity: "humidity",
      water_level: "water_level",
      rainfall: "rainfall",
    };
    (Object.keys(map) as Array<keyof typeof form>).forEach((k) => {
      const v = form[k].trim();
      if (v === "") return;
      const n = Number(v);
      if (!Number.isFinite(n)) localErrors[k] = `${FIELD_LABEL[k]} must be a valid number.`; else body[map[k]] = n;
    });
    if (!("soil_moisture" in body || "soil_temperature" in body || "air_temperature" in body || "humidity" in body || "water_level" in body || "rainfall" in body)) {
      setGeneralErrors(["Enter at least one measurement value."]);
      setMsg({ type: "err", text: "Enter at least one measurement value." });
      return;
    }
    if (Object.keys(localErrors).length) {
      setFieldErrors(localErrors);
      setMsg({ type: "err", text: "Please fix the highlighted field(s) and try again." });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/sensors/readings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.ok) {
        const fe: FieldErrors = {};
        const ge: string[] = [];
        const errs = Array.isArray(j.errors) ? j.errors : [];
        for (const e of errs) {
          if (e && typeof e === "object" && typeof e.field === "string" && typeof e.message === "string") {
            const key = e.field === "soil_moisture" ? "moisture" : e.field === "air_temperature" ? "temperature" : e.field;
            fe[key] = e.message;
          } else if (typeof e === "string") {
            ge.push(e);
          }
        }
        const msgText = typeof j.error === "string" ? j.error : "Failed to submit reading.";
        if (msgText && ge.length === 0 && Object.keys(fe).length === 0) ge.push(msgText);
        setFieldErrors(fe);
        setGeneralErrors(ge);
        setMsg({ type: "err", text: ge[0] || "Invalid value(s). See the highlighted field(s) below." });
        return;
      }
      setMsg({ type: "ok", text: "Reading submitted successfully for the selected farm record. Stored values will appear in Field Monitoring and Sensor History." });
      setForm((p) => ({ ...p, moisture: "", soil_temperature: "", temperature: "", humidity: "", water_level: "", rainfall: "" }));
    } catch {
      setMsg({ type: "err", text: "Network/server error." });
    } finally { setBusy(false); }
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="card p-6">
          <h2 className="text-xl font-black text-[var(--forest)]">Submit sensor reading</h2>
          <p className="mt-1 text-sm text-[var(--ink)]/70">Select the farm record and enter measured values. Readings are stored for the selected farm record only. Leave a field blank if not recorded.</p>
          <form onSubmit={submit} className="mt-5 grid gap-4 sm:grid-cols-2">
            {farmRecords.length > 1 && (
              <label className="sm:col-span-2 text-sm"><span className="label">Farm record</span>
                <select className="field" value={selectedRecordId} onChange={(e) => setSelectedRecordId(e.target.value ? Number(e.target.value) : "")}>
                  <option value="">Select farm record...</option>
                  {farmRecords.map((r) => <option key={r.id} value={r.id}>{r.farm_name || "Farm"}{r.location ? ` — ${r.location}` : ""}{r.crop_name ? ` (${r.crop_name})` : ""}</option>)}
                </select>
              </label>
            )}
            {farmRecords.length <= 1 && farmRecords[0] && (
              <div className="sm:col-span-2 text-sm rounded-lg bg-[var(--cream)] p-3"><b>Farm record:</b> {farmRecords[0].farm_name || "Farm"}{farmRecords[0].location ? ` · ${farmRecords[0].location}` : ""}</div>
            )}
            <label className="sm:col-span-2 text-sm"><span className="label">Sensor ID</span><input className={`field ${fieldErrors.sensor_id ? "border-red-500" : ""}`} value={form.sensor_id} onChange={(e)=>set("sensor_id", e.target.value)} placeholder="e.g. SENSOR-001" required />{fieldErrors.sensor_id && <span className="mt-1 block text-xs font-semibold text-red-700">{fieldErrors.sensor_id}</span>}</label>
            <Field label="Soil moisture (%)" value={form.moisture} onChange={(v)=>set("moisture", v)} error={fieldErrors.moisture} />
            <Field label="Soil temperature (°C)" value={form.soil_temperature} onChange={(v)=>set("soil_temperature", v)} error={fieldErrors.soil_temperature} />
            <Field label="Air temperature (°C)" value={form.temperature} onChange={(v)=>set("temperature", v)} error={fieldErrors.temperature || fieldErrors.air_temperature} />
            <Field label="Humidity (%)" value={form.humidity} onChange={(v)=>set("humidity", v)} error={fieldErrors.humidity} />
            <Field label="Water level (%)" value={form.water_level} onChange={(v)=>set("water_level", v)} error={fieldErrors.water_level} />
            <Field label="Rainfall (mm)" value={form.rainfall} onChange={(v)=>set("rainfall", v)} error={fieldErrors.rainfall} />
            {(generalErrors.length > 0 || Object.keys(fieldErrors).length > 0) && msg?.type === "err" && (
              <div className="sm:col-span-2 rounded-xl bg-red-50 p-3 text-sm text-red-800">
                <p className="font-semibold">Could not submit reading:</p>
                <ul className="mt-1 list-disc pl-5 space-y-0.5">
                  {generalErrors.map((e,i)=><li key={i}>{e}</li>)}
                  {Object.entries(fieldErrors).map(([k,v]) => <li key={k}><b>{FIELD_LABEL[k] || k}:</b> {v}</li>)}
                </ul>
              </div>
            )}
            <div className="sm:col-span-2 flex flex-wrap gap-3 items-center">
              <button type="submit" disabled={busy} className="btn-primary disabled:opacity-60">{busy ? "Submitting..." : "Submit reading"}</button>
              {msg?.type === "ok" && <span className="text-sm font-semibold text-green-700">{msg.text}</span>}
            </div>
          </form>
        </div>
      </div>
    </AppShell>
  );
}

function Field({ label, value, onChange, error }: { label: string; value: string; onChange: (v: string) => void; error?: string }) {
  return (
    <label className="text-sm"><span className="label">{label}</span><input className={`field ${error ? "border-red-500" : ""}`} type="number" step="0.1" value={value} onChange={(e)=>onChange(e.target.value)} />{error && <span className="mt-1 block text-xs font-semibold text-red-700">{error}</span>}</label>
  );
}
