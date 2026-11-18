"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { useI18n } from "@/lib/i18n";
import { required } from "@/lib/validation";

type FarmRecord = { id: number; farm_name?: string; crop_name?: string; location?: string };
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
  const [farmName, setFarmName] = useState("");
  const [farmRecords, setFarmRecords] = useState<FarmRecord[]>([]);
  const [selectedRecordId, setSelectedRecordId] = useState<number | "">("");
  const [sensors, setSensors] = useState<S[]>([]);
  const [errors, setErrors] = useState<Record<string, Record<string, string>>>({});
  const [formError, setFormError] = useState("");
  const [readingErrors, setReadingErrors] = useState<Record<string, { status: string; value: number | null; unit: string; error?: string }>>({});
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [farmRes, cropsRes] = await Promise.all([
          fetch(`/api/farm`, { cache: "no-store" }),
          fetch(`/api/crop-history`, { cache: "no-store" }),
        ]);
        const fd = await farmRes.json().catch(() => ({}));
        const cd = await cropsRes.json().catch(() => ({}));
        const fName = fd?.farm?.farm_name || "";
        setFarmName(fName);
        const records: FarmRecord[] = cd?.ok && Array.isArray(cd.crops) ? cd.crops : [];
        setFarmRecords(records);
        const initialId = records.length === 1 ? records[0].id : "";
        setSelectedRecordId(initialId);
      } catch {
        setSensors([blank("")]);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const selectedRecord = useMemo(() => farmRecords.find((r) => r.id === selectedRecordId) || null, [farmRecords, selectedRecordId]);
  const needsSelection = farmRecords.length > 1 && selectedRecordId === "";
  const visibleSensors = needsSelection ? [] : sensors;

  useEffect(() => {
    if (loading) return;
    if (needsSelection) return;
    const q = selectedRecordId ? `?farmRecordId=${selectedRecordId}` : "";
    (async () => {
      try {
        const res = await fetch(`/api/sensors${q}`, { cache: "no-store" });
        const sd = await res.json().catch(() => ({}));
        const name = selectedRecord?.farm_name || farmName;
        const existing: ExistingSensor[] = Array.isArray(sd?.sensors) ? sd.sensors : [];
        setSensors(existing.length > 0 ? existing.map((s) => fromExisting(s, name)) : [blank(name)]);
      } catch {
        setSensors([blank(selectedRecord?.farm_name || farmName)]);
      }
    })();
  }, [selectedRecordId, needsSelection, loading, farmName, selectedRecord?.farm_name]);

  const update = (id: string, k: keyof S, v: string) => setSensors((p) => p.map((s) => (s.id === id ? { ...s, [k]: v } : s)));
  const add = () => setSensors((p) => [...p, blank(selectedRecord?.farm_name || farmName)]);
  const remove = (id: string) => setSensors((p) => (p.length > 1 ? p.filter((s) => s.id !== id) : p));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    setReadingErrors({});
    if (needsSelection) {
      setFormError("Select a farm record before registering sensors.");
      return;
    }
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

    const readingsToValidate = sensors
      .filter((s) => s.readingValue.trim() !== "")
      .map((s) => ({ sensorId: s.sensorId, sensorType: s.sensorType, value: s.readingValue }));
    if (readingsToValidate.length > 0) {
      try {
        const validationRes = await fetch("/api/sensor-data", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ readings: readingsToValidate, farmRecordId: selectedRecordId || undefined }),
        });
        const validationData = await validationRes.json().catch(() => ({}));
        if (!validationRes.ok || !validationData.ok) {
          setFormError(validationData.error || "Sensor reading validation failed. Please check your values.");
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
        body: JSON.stringify({ sensors, farmRecordId: selectedRecordId || undefined }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.ok) {
        setFormError(j.error || "Could not save sensors. Make sure the server is running.");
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
          {selectedRecord && <div className="mt-4 text-sm rounded-lg bg-[var(--cream)] p-3"><b>Farm record:</b> {selectedRecord.farm_name || farmName}{selectedRecord.location ? ` · ${selectedRecord.location}` : ""}{selectedRecord.crop_name ? ` · ${selectedRecord.crop_name}` : ""}</div>}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {visibleSensors.map((s, i) => (
              <div key={s.id} className="rounded-xl border border-[var(--leaf)]/15 p-4">
                <div className="font-bold text-[var(--forest)]">{t.sensor.card} {i + 1}: {s.sensorName}</div>
                <div className="text-sm">{s.sensorId} · {s.status === "active" ? t.sensor.active : t.sensor.inactive}</div>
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
          <p className="mt-2 text-xs text-amber-900 bg-amber-50 rounded-lg p-2">Select the specific farm record to register sensors for. Each farm record keeps its own sensors and readings. Saving stores the full sensor set shown for the selected farm record.</p>
          {farmRecords.length > 1 && (
            <div className="mt-4">
              <label className="label">Farm record</label>
              <select className="field" value={selectedRecordId} onChange={(e) => setSelectedRecordId(e.target.value ? Number(e.target.value) : "")}>
                <option value="">Select farm record...</option>
                {farmRecords.map((r) => (
                  <option key={r.id} value={r.id}>{r.farm_name || "Farm"}{r.location ? ` — ${r.location}` : ""}{r.crop_name ? ` (${r.crop_name})` : ""}</option>
                ))}
              </select>
            </div>
          )}
          {farmRecords.length <= 1 && farmRecords[0] && (
            <div className="mt-3 text-sm rounded-lg bg-[var(--cream)] p-3"><b>Farm record:</b> {farmRecords[0].farm_name || farmName}{farmRecords[0].location ? ` · ${farmRecords[0].location}` : ""}</div>
          )}
          {formError && <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{formError}</p>}

          {(farmRecords.length <= 1 || selectedRecordId !== "") && (
            <>
              <div className="mt-6 space-y-5">
                {visibleSensors.map((s, i) => {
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
                          <label className="label">Current Reading Value (optional, validated if provided)</label>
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
            </>
          )}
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
