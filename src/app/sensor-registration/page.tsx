"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { Brand } from "@/components/Brand";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { useI18n } from "@/lib/i18n";
import { required } from "@/lib/validation";
import { validateAndNormalizeReading } from "@/lib/sensorValidation";
import { getAuthUser, setAuthUser } from "@/lib/demoAuth";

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

let seq = 0;
function newId() { seq += 1; return `s-${Date.now()}-${seq}`; }
function blank(associatedFarm: string): S {
  return { id: newId(), sensorName: "", sensorId: "", sensorType: "soil", associatedFarm, sensorLocation: "", installationDate: "", status: "active", readingValue: "" };
}

function getCtx() {
  if (typeof window === "undefined") return null;
  const reg = sessionStorage.getItem("bhoomi_reg_farmer");
  if (reg) try { return JSON.parse(reg); } catch {}
  return getAuthUser();
}

export default function SensorRegistrationPage() {
  const { t } = useI18n();
  const router = useRouter();
  const [ctx, setCtx] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [farm, setFarm] = useState<any>(null);
  const [sensors, setSensors] = useState<S[]>([]);
  const [errors, setErrors] = useState<Record<string, Record<string, string>>>({});
  const [formError, setFormError] = useState("");
  const [readingErrors, setReadingErrors] = useState<Record<string, { status: string; value: number | null; unit: string; error?: string }>>({});
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const c = getCtx();
    setCtx(c);
    if (c?.farmerId) {
      fetch(`/api/farm?farmerId=${c.farmerId}`)
        .then((r) => r.json())
        .then((d) => {
          setFarm(d.farm);
          setSensors([blank(d.farm?.farm_name || "")]);
        })
        .catch(() => {
          setSensors([blank("")]);
        });
    } else {
      setSensors([blank("")]);
    }
    setLoading(false);
  }, []);

  const update = (id: string, k: keyof S, v: string) =>
    setSensors((p) => p.map((s) => (s.id === id ? { ...s, [k]: v } : s)));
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

    const farmerId = ctx?.farmerId;
    if (!farmerId) {
      setFormError("Session expired. Please register again.");
      return;
    }

    // Validate readings before saving
    const readings = sensors.map((s) => ({ sensorId: s.sensorId, sensorType: s.sensorType, value: s.readingValue }));
    const validationRes = await fetch("/api/sensor-data", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ farmerId, readings }),
    });
    const validationData = await validationRes.json();
    if (!validationRes.ok || !validationData.ok) {
      setFormError("Sensor reading validation failed. Please check your values.");
      return;
    }

    const rev: Record<string, { status: string; value: number | null; unit: string; error?: string }> = {};
    validationData.readings.forEach((r: any) => {
      rev[r.sensorId] = { status: r.status, value: r.value, unit: r.unit, error: r.error };
    });
    setReadingErrors(rev);

    const invalidCount = validationData.readings.filter((r: any) => r.status !== "valid").length;
    if (invalidCount > 0) {
      setFormError(`${invalidCount} sensor reading(s) failed validation. Fix them before registering.`);
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/sensors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ farmerId, sensors }),
      });
      if (!res.ok) {
        setFormError("Could not save sensors. Make sure the server is running.");
        return;
      }
      setAuthUser({ farmerId: ctx.farmerId, name: ctx.name, mobile: ctx.mobile });
      sessionStorage.removeItem("bhoomi_reg_farmer");
      setDone(true);
    } catch {
      setFormError("Network/server error. Make sure the BHOOMI app server is running.");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen grid place-items-center bg-[var(--cream)] text-[var(--forest)] font-semibold">
        Loading…
      </div>
    );
  }

  if (!ctx?.farmerId) {
    return (
      <div className="min-h-screen bg-[var(--cream)] p-8">
        <div className="card mx-auto max-w-lg p-6">
          <p className="font-semibold mb-4">{t.login.notFound}</p>
          <Link href="/register" className="btn-primary">{t.common.register}</Link>
        </div>
      </div>
    );
  }

  if (done) {
    return (
      <div className="min-h-screen bg-[var(--cream)] px-4 py-8">
        <div className="mx-auto max-w-4xl">
          <div className="mb-6 flex items-center justify-between">
            <Brand href="/" />
            <LanguageSwitcher onDark={false} />
          </div>
          <div className="card p-6 sm:p-8">
            <p className="text-sm font-bold text-[var(--leaf)]">3 / 3</p>
            <h1 className="mt-1 text-2xl font-black text-[var(--forest)]">{t.sensor.success}</h1>
            <p className="mt-2">{t.sensor.successBody}</p>
            <p className="mt-3 rounded-xl bg-[var(--leaf-light)] p-3 text-sm font-semibold text-[var(--forest)]">
              {t.common.noFakeData}
            </p>
            {farm && (
              <div className="mt-6">
                <h2 className="text-lg font-bold">{t.dashboard.farmDetails}</h2>
                <div className="mt-2 text-sm rounded-lg bg-[var(--cream)] p-3">
                  {farm.farm_name} · {farm.farm_location} · {farm.farm_area} {farm.area_unit}
                </div>
              </div>
            )}
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {sensors.map((s, i) => (
                <div key={s.id} className="rounded-xl border border-[var(--leaf)]/15 p-4">
                  <div className="font-bold text-[var(--forest)]">{t.sensor.card} {i + 1}: {s.sensorName}</div>
                  <div className="text-sm">{s.sensorId} · {s.status === "active" ? t.sensor.active : t.sensor.inactive}</div>
                  {s.readingValue && (
                    <div className="text-sm mt-1">{s.sensorType} reading: {s.readingValue}</div>
                  )}
                </div>
              ))}
            </div>
            <div className="mt-8 flex flex-wrap gap-3">
              <button className="btn-outline" onClick={() => setDone(false)}>{t.sensor.editInfo}</button>
              <button className="btn-primary flex-1" onClick={() => router.replace("/dashboard")}>
                {t.sensor.goDashboard}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--cream)] px-4 py-8">
      <div className="mx-auto max-w-4xl">
        <div className="mb-6 flex items-center justify-between">
          <Brand href="/" />
          <LanguageSwitcher onDark={false} />
        </div>
        <form onSubmit={submit} className="card p-6 sm:p-8">
          <p className="text-sm font-bold text-[var(--leaf)]">3 / 3</p>
          <h1 className="mt-1 text-2xl font-black text-[var(--forest)]">{t.sensor.title}</h1>
          <p className="mt-1 text-sm text-[var(--ink)]/70">{t.sensor.intro}</p>
          {formError && (
            <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{formError}</p>
          )}
          <div className="mt-6 space-y-5">
            {sensors.map((s, i) => {
              const se = errors[s.id] || {};
              const re = readingErrors[s.id];
              return (
                <div key={s.id} className="rounded-2xl border border-[var(--leaf)]/15 bg-white p-4 sm:p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-lg font-bold text-[var(--forest)]">{t.sensor.card} {i + 1}</h2>
                    {sensors.length > 1 && (
                      <button
                        type="button"
                        onClick={() => remove(s.id)}
                        className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-bold text-red-700 hover:bg-red-50 min-h-11"
                      >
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
                        {Object.entries(t.sensor.types).map(([k, v]) => (
                          <option key={k} value={k}>{v}</option>
                        ))}
                      </select>
                    </div>
                    <I label={t.sensor.associatedFarm} value={s.associatedFarm} onChange={(v) => update(s.id, "associatedFarm", v)} err={se.associatedFarm} />
                    <I label={t.sensor.location} value={s.sensorLocation} onChange={(v) => update(s.id, "sensorLocation", v)} err={se.sensorLocation} />
                    <I label={t.sensor.installDate} type="date" value={s.installationDate} onChange={(v) => update(s.id, "installationDate", v)} err={se.installationDate} />
                    <div className="sm:col-span-2">
                      <label className="label">{t.sensor.status}</label>
                      <select className="field" value={s.status} onChange={(e) => update(s.id, "status", e.target.value as any)}>
                        <option value="active">{t.sensor.active}</option>
                        <option value="inactive">{t.sensor.inactive}</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="label">Current Reading Value</label>
                      <input
                        className="field"
                        type="text"
                        value={s.readingValue}
                        onChange={(e) => update(s.id, "readingValue", e.target.value)}
                        placeholder="e.g. 45 for soil moisture %"
                      />
                      {re && re.status !== "valid" && (
                        <p className="err mt-1">{re.error || `Invalid ${s.sensorType} reading`}</p>
                      )}
                      {re && re.status === "valid" && (
                        <p className="err mt-1" style={{ color: "#3d8b40" }}>{`Valid: ${re.value}${re.unit}`}</p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-5">
            <button type="button" onClick={add} className="btn-outline">
              <Plus size={18} />{t.common.addAnother}
            </button>
          </div>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/farm-registration" className="btn-outline">{t.common.back}</Link>
            <button type="submit" disabled={busy} className="btn-primary flex-1 disabled:opacity-60">
              {busy ? "..." : t.common.submit}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function I({
  label, value, onChange, err, type = "text",
}: {
  label: string; value: string; onChange: (v: string) => void; err?: string; type?: string;
}) {
  return (
    <div>
      <label className="label">{label}</label>
      <input className="field" type={type} value={value} onChange={(e) => onChange(e.target.value)} />
      {err && <p className="err">{err}</p>}
    </div>
  );
}
