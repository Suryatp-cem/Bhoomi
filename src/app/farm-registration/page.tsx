"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Brand } from "@/components/Brand";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { useI18n } from "@/lib/i18n";
import { isPositive, required } from "@/lib/validation";
import { getAuthUser } from "@/lib/demoAuth";

function getCtx() {
  if (typeof window === "undefined") return null;
  const reg = sessionStorage.getItem("bhoomi_reg_farmer");
  if (reg) try { return JSON.parse(reg); } catch {}
  return getAuthUser();
}

export default function FarmRegistrationPage() {
  const { t } = useI18n();
  const router = useRouter();
  const [ctx, setCtx] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [f, setF] = useState({
    farmName: "", farmLocation: "", village: "", district: "",
    farmArea: "", areaUnit: "acres", soilType: "loamy",
    cropName: "rice", plantingDate: "", growthStage: "newly",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    const c = getCtx();
    setCtx(c);
    setLoading(false);
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    const err: Record<string, string> = {};
    (["farmName", "farmLocation", "village", "district", "farmArea", "plantingDate"] as const).forEach((k) => {
      if (!required(f[k])) err[k] = t.common.required;
    });
    if (f.farmArea && !isPositive(f.farmArea)) err.farmArea = t.common.required;
    setErrors(err);
    if (Object.keys(err).length) return;

    const farmerId = ctx?.farmerId;
    if (!farmerId) {
      setFormError("Session expired. Please register again.");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/farm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ farmerId, ...f }),
      });
      let data: any = {};
      try { data = await res.json(); } catch {}
      if (!res.ok) {
        setFormError("Could not save farm details. Make sure the server is running.");
        return;
      }
      router.push("/sensor-registration");
    } catch {
      setFormError("Network/server error. Make sure the BHOOMI app server is running.");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen grid place-items-center bg-[var(--cream)] text-[var(--forest)] font-semibold">
        ...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--cream)] px-4 py-8">
      <div className="mx-auto max-w-3xl">
        <div className="mb-6 flex items-center justify-between">
          <Brand href="/" />
          <LanguageSwitcher onDark={false} />
        </div>
        {!ctx?.farmerId ? (
          <div className="card p-6">
            <p className="font-semibold">{t.login.notFound}</p>
            <Link href="/register" className="btn-primary mt-4 inline-flex">{t.common.register}</Link>
          </div>
        ) : (
          <div className="card p-6 sm:p-8">
            <p className="text-sm font-bold text-[var(--leaf)]">2 / 3</p>
            <h1 className="mt-1 text-2xl font-black text-[var(--forest)]">{t.farm.title}</h1>
            <p className="mt-1 text-sm text-[var(--ink)]/70">{t.farm.intro}</p>
            {formError && (
              <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{formError}</p>
            )}
            <form onSubmit={submit} className="mt-6 grid gap-4 sm:grid-cols-2">
              <Field label={t.farm.farmName} value={f.farmName} onChange={(v) => set("farmName", v)} err={errors.farmName} span />
              <Field label={t.farm.location} value={f.farmLocation} onChange={(v) => set("farmLocation", v)} err={errors.farmLocation} span />
              <Field label={t.farm.village} value={f.village} onChange={(v) => set("village", v)} err={errors.village} />
              <Field label={t.farm.district} value={f.district} onChange={(v) => set("district", v)} err={errors.district} />
              <Field label={t.farm.area} value={f.farmArea} onChange={(v) => set("farmArea", v)} err={errors.farmArea} type="number" />
              <div>
                <label className="label">{t.farm.unit}</label>
                <select className="field" value={f.areaUnit} onChange={(e) => set("areaUnit", e.target.value)}>
                  <option value="acres">{t.farm.acres}</option>
                  <option value="hectares">{t.farm.hectares}</option>
                  <option value="cents">{(t.farm as any).cents || "Cents"}</option>
                </select>
              </div>
              <div>
                <label className="label">{t.farm.soil}</label>
                <select className="field" value={f.soilType} onChange={(e) => set("soilType", e.target.value)}>
                  {Object.entries(t.farm.soilOptions).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">{t.farm.crop}</label>
                <select className="field" value={f.cropName} onChange={(e) => set("cropName", e.target.value)}>
                  {Object.entries(t.farm.cropOptions).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
              <Field label={t.farm.plantingDate} value={f.plantingDate} onChange={(v) => set("plantingDate", v)} err={errors.plantingDate} type="date" />
              <div>
                <label className="label">{t.farm.stage}</label>
                <select className="field" value={f.growthStage} onChange={(e) => set("growthStage", e.target.value)}>
                  {Object.entries(t.farm.stageOptions).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2 mt-2 flex flex-wrap gap-3">
                <Link href="/register" className="btn-outline">{t.common.back}</Link>
                <button type="submit" disabled={busy} className="btn-primary flex-1 disabled:opacity-60">
                  {busy ? "..." : t.common.continue}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

function Field({
  label, value, onChange, err, type = "text", span,
}: {
  label: string; value: string; onChange: (v: string) => void; err?: string; type?: string; span?: boolean;
}) {
  return (
    <div className={span ? "sm:col-span-2" : ""}>
      <label className="label">{label}</label>
      <input className="field" type={type} value={value} onChange={(e) => onChange(e.target.value)} />
      {err && <p className="err">{err}</p>}
    </div>
  );
}
