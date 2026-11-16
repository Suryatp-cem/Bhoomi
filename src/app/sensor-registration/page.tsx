"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { useI18n } from "@/lib/i18n";
import { required } from "@/lib/validation";

type S = {
  id: string;
  sensorName: string;
  sensorId: string;
  sensorType: string;
  associatedFarm: string;
  sensorLocation: string;
  installationDate: string;
  status: "active" | "inactive";
  readingValue: string;
};
type FarmInfo = { farm_name?: string; farm_location?: string; farm_area?: string | number; area_unit?: string } | null;
type ExistingSensor = { id?: number; sensor_name?: string; sensor_id?: string; sensor_type?: string; associated_farm?: string; sensor_location?: string; installation_date?: string; status?: string };

let seq = 0;
function newId() { seq += 1; return `s-${Date.now()}-${seq}`; }
function blank(associatedFarm: string): S {
  return { id: newId(), sensorName: "", sensorId: "", sensorType: "soil", associatedFarm, sensorLocation: "", installationDate: "", status: "active", readingValue: "" };
}
function fromExisting(s: ExistingSensor, farmName: string): S {
  return {
    id: newId(),
    sensorName: s.sensor_name || "",
    sensorId: s.sensor_id || "",
    sensorType: s.sensor_type || "soil",
    associatedFarm: s.associated_farm || farmName,
    sensorLocation: s.sensor_location || "",
    installationDate: s.installation_date || "",
    status: s.status === "inactive" ? "inactive" : "active",
    readingValue: "",
  };
}

export default function SensorRegistrationPage() {
  return <SessionGuard><Page /></SessionGuard>;
}

function Page() {
  const { t } = useI18n();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [farm, setFarm] = useState<FarmInfo>(null);
  const [sensors, setSensors] = useState<S[]>([]);
  const [errors, setErrors] = useState<Record<string, Record<string, string>>>({});
  const [formError, setFormError] = useState("");
  const [readingErrors, setReadingErrors] = useState<Record<string, { status: string; value: number | null; unit: string; error?: string }>>({});
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [farmRes, sensorsRes] = await Promise.all([
          fetch(`/api/farm`, { cache: "no-store" }),
          fetch(`/api/sensors`, { cache: "no-store" }),
        ]);
        const fd = await farmRes.json().catch(() => ({}));
        const sd = await sensorsRes.json().catch(() => ({}));
        const f = (fd.farm || null) as FarmInfo;
        const farmName = f?.farm_name || "";
        setFarm(f);
        const existing: ExistingSensor[] = Array.isArray(sd?.sensors) ? sd.sensors : [];
        if (existing.length > 0) {
          setSensors(existing.map((s) => fromExisting(s, farmName)));
        } else {
          setSensors([blank(farmName)]);
        }
      } catch {
        setSensors([blank("")]);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const update = (id: string, k: keyof S, v: string) => setSensors((p) => p.map((s) => (s.id === id ? { ...s, [k]: v } : s)));
  const add = () => setSensors((p) => [...p, blank(farm?.farm_name || "")]);
  const remove = (id: string) => setSensors((p) => (p.length > 1 ? p.filter((s) => s.id !== id) : p));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    setReadingErrors({});
    const er: Record<string, Record<string, string>> = {};
    sensors.forEach((s) => {
      const se: Record<string, string> = {};
      (["sensorName", "sensorId", "associatedFarm", "sensorLocation", "installationDate"] as const).forEach((k) => {
        if (!required(s[k])) se[k] = t.common.required;
      });
      if (Object.keys(se).length) er[s.id] = se;
    });
    setErrors(er);
    if (Object.keys(er).length) return;

    // Validate/store only readings that were provided now; existing sensors can be saved without a new reading.
    const readingsToValidate = sensors
      .filter((s) => s.readingValue.trim() !== "")
      .map((s) => ({ sensorId: s.sensorId, sensorType: s.sensorType, value: s.readingValue }));
    if (readingsToValidate.length > 0) {
      try {
        const validationRes = await fetch("/api/sensor-data", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ readings: readingsToValidate }),
        });
        const validationData = await validationRes.json().catch(() => ({}));
        if (!validationRes.ok || !validationData.ok) {
          setFormError("Sensor reading validation failed. Please check your values.");
          return;
        }
        const rev: Record<string, { status: string; value: number | null; unit: string; error?: string }> = {};
        (validationData.readings || []).forEach((r: { sensorId: string; status: string; value: number | null; unit: string; error?: string }) => {
          rev[r.sensorId] = { status: r.status, value: r.value, unit: r.unit, error: r.error };
        });
        setReadingErrors(rev);
        const invalidCount = (validationData.readings || []).filter((r: { status: string }) => r.status !== "valid").length;
        if (invalidCount > 0) {
          setFormError(`${invalidCount} sensor reading(s) failed validation. Fix them before saving.`);
          return;
        }
      } catch {
        setFormError("Could not validate readings. Make sure the server is running.");
        return;
      }
    }

    setBusy(true);
    try {
      const res = await fetch("/api/sensors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sensors }),
      });
      if (!res.ok) {
        setFormError("Could not save sensors. Make sure the server is running.");
        return;
      }
      setDone(true);
    } catch {
      setFormError("Network/server error. Make sure the BHOOMI app server is running.");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <AppShell><div className="card p-6">Loading...</div></AppShell>;
  }

  if (done) {
    return (
      <AppShell title="Sensor Registration">
        <div className="mx-auto max-w-4xl card p-6 sm:p-8">
          <h2 className="text-2xl font-black text-[var(--forest)]">{t.sensor.success}</h2>
          <p className="mt-2">{t.sensor.successBody}</p>
          <p className="mt-3 rounded-xl bg-[var(--leaf-light)] p-3 text-sm font-semibold text-[var(--forest)]">{t.common.noFakeData}</p>
          {farm && <div className="mt-6"><h3 className="text-lg font-bold">{t.dashboard.farmDetails}</h3><div className="mt-2 text-sm rounded-lg bg-[var(--cream)] p-3">{farm.farm_name} · {farm.farm_location} · {farm.farm_area} {farm.area_unit}</div></div>}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {sensors.map((s, i) => (
              <div key={s.id} className="rounded-xl border border-[var(--leaf)]/15 p-4">
                <div className="font-bold text-[var(--forest)]">{t.sensor.card} {i + 1}: {s.sensorName}</div>
                <div className="text-sm">{s.sensorId} · {s.status === "active" ? t.sensor.active : t.sensor.inactive}</div>
                {s.readingValue && <div className="text-sm mt-1">{s.sensorType} reading: {s.readingValue}</div>}
              </div>
            ))}
          </div>
          <div className="mt-8 flex flex-wrap gap-3">
            <button className="btn-outline" onClick={() => setDone(false)}>{t.sensor.editInfo}</button>
            <button className="btn-primary flex-1" onClick={() => router.replace("/dashboard")}>{t.sensor.goDashboard}</button>
          </div>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title="Sensor Registration">
      <div className="mx-auto max-w-4xl">
        <form onSubmit={submit} className="card p-6 sm:p-8">
          <h2 className="text-xl font-black text-[var(--forest)]">{t.sensor.title}</h2>
          <p className="mt-1 text-sm text-[var(--ink)]/70">{t.sensor.intro}</p>
          <p className="mt-2 text-xs text-amber-900 bg-amber-50 rounded-lg p-2">Existing sensors for this farm are loaded below. You can add new sensors or edit details; saving stores the full sensor set shown here. Enter a current reading value only for sensors you want to validate and record now (optional for existing sensors).</p>
          {formError && <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{formError}</p>}
          <div className="mt-6 space-y-5">
            {sensors.map((s, i) => {
              const se = errors[s.id] || {};
              const re = readingErrors[s.sensorId];
              return (
                <div key={s.id} className="rounded-2xl border border-[var(--leaf)]/15 bg-white p-4 sm:p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-lg font-bold text-[var(--forest)]">{t.sensor.card} {i + 1}</h3>
                    {sensors.length > 1 && (
                      <button type="button" onClick={() => remove(s.id)} className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-bold text-red-700 hover:bg-red-50 min-h-11">
                        <Trash2 size={16} />{t.common.remove}
                      </button>
                    )}
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <I label={t.sensor.sensorName} value={s.sensorName} onChange={(v) => update(s.id, "sensorName", v)} err={se.sensorName} />
                    <I label={t.sensor.sensorId} value={s.sensorId} onChange={(v) => update(s.id, "sensorId", v)} err={se.sensorId} />
                    <div>
                      <label className="label">{t.sensor.sensorType}</label>
                      <select className="field" value={s.sensorType} onChange={(e) => update(s.id, "sensorType", e.target.value)}>
                        {Object.entries(t.sensor.types).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    </div>
                    <I label={t.sensor.associatedFarm} value={s.associatedFarm} onChange={(v) => update(s.id, "associatedFarm", v)} err={se.associatedFarm} />
                    <I label={t.sensor.location} value={s.sensorLocation} onChange={(v) => update(s.id, "sensorLocation", v)} err={se.sensorLocation} />
                    <I label={t.sensor.installDate} type="date" value={s.installationDate} onChange={(v) => update(s.id, "installationDate", v)} err={se.installationDate} />
                    <div className="sm:col-span-2">
                      <label className="label">{t.sensor.status}</label>
                      <select className="field" value={s.status} onChange={(e) => update(s.id, "status", e.target.value as "active" | "inactive")}>
                        <option value="active">{t.sensor.active}</option>
                        <option value="inactive">{t.sensor.inactive}</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="label">Current Reading Value</label>
                      <input className="field" type="text" value={s.readingValue} onChange={(e) => update(s.id, "readingValue", e.target.value)} placeholder="e.g. 45 for soil moisture %" />
                      {re && re.status !== "valid" && <p className="err mt-1">{re.error || `Invalid ${s.sensorType} reading`}</p>}
                      {re && re.status === "valid" && <p className="mt-1 text-sm font-semibold text-green-700">{`Valid: ${re.value}${re.unit}`}</p>}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-5"><button type="button" onClick={add} className="btn-outline"><Plus size={18} />{t.common.addAnother}</button></div>
          <div className="mt-8 flex flex-wrap gap-3"><button type="submit" disabled={busy} className="btn-primary flex-1 disabled:opacity-60">{busy ? "..." : t.common.submit}</button></div>
        </form>
      </div>
    </AppShell>
  );
}

function I({ label, value, onChange, err, type = "text" }: { label: string; value: string; onChange: (v: string) => void; err?: string; type?: string }) {
  return (
    <div>
      <label className="label">{label}</label>
      <input className="field" type={type} value={value} onChange={(e) => onChange(e.target.value)} />
      {err && <p className="err">{err}</p>}
    </div>
  );
}
