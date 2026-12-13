"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { Brand } from "@/components/Brand";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { SessionGuard } from "@/components/SessionGuard";
import { useActiveFarm } from "@/lib/farmContext";
import { useI18n } from "@/lib/i18n";
import { isPositive, required } from "@/lib/validation";

export default function FarmRegistrationPage() {
  return (
    <SessionGuard>
      <Suspense fallback={<AppShell><div className="card p-6">Loading...</div></AppShell>}>
        <Page />
      </Suspense>
    </SessionGuard>
  );
}

function Page() {
  const { t } = useI18n();
  const { refreshFarms } = useActiveFarm();
  const searchParams = useSearchParams();
  const isNew = searchParams.get("new") === "1";
  const isOnboarding = searchParams.get("onboarding") === "1";
  const recordIdParam = searchParams.get("recordId") || "";
  const recordId = recordIdParam && /^\d+$/.test(recordIdParam) ? recordIdParam : "";
  const [loading, setLoading] = useState(true);
  const [f, setF] = useState({
    farmName: "", farmLocation: "", village: "", district: "", state: "",
    farmArea: "", areaUnit: "acres", soilType: "loamy",
    cropName: "rice", plantingDate: "", growthStage: "newly",
    latitude: "", longitude: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => {
    setF((p) => ({ ...p, [k]: v }));
    setSuccess("");
  };

  useEffect(() => {
    (async () => {
      try {
        if (!isNew) {
          const q = recordId ? `?farmRecordId=${recordId}` : "";
          const res = await fetch(`/api/farm${q}`, { cache: "no-store" });
          const data = await res.json().catch(() => null);
          const farm = data?.farm;
          if (farm) {
            setF({
              farmName: farm.farm_name || "",
              farmLocation: farm.farm_location || "",
              village: farm.village || "",
              district: farm.district || "",
              state: farm.state || "",
              farmArea: farm.farm_area || "",
              areaUnit: farm.area_unit || "acres",
              soilType: farm.soil_type || "loamy",
              cropName: farm.crop_name || "rice",
              plantingDate: farm.planting_date || "",
              growthStage: farm.growth_stage || "newly",
              latitude: farm.latitude == null ? "" : String(farm.latitude),
              longitude: farm.longitude == null ? "" : String(farm.longitude),
            });
          }
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [isNew, recordId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    setSuccess("");
    const err: Record<string, string> = {};
    (["farmName", "farmLocation", "village", "district", "farmArea", "plantingDate"] as const).forEach((k) => {
      if (!required(f[k])) err[k] = t.common.required;
    });
    if (f.farmArea && !isPositive(f.farmArea)) err.farmArea = t.common.required;
    const lat = f.latitude.trim(), lon = f.longitude.trim();
    if ((lat && !lon) || (!lat && lon)) err.latitude = "Provide both latitude and longitude, or leave both empty for auto-detect.";
    if (lat && lon && (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon)))) err.latitude = "Latitude/longitude must be valid numbers.";
    setErrors(err);
    if (Object.keys(err).length) return;
    setBusy(true);
    try {
      const res = await fetch("/api/farm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...f, state: f.state || f.district || "", ...(recordId ? { farmRecordId: recordId } : {}) }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError("Could not save farm details. Make sure the server is running.");
        return;
      }
      if (isOnboarding) {
        window.location.replace("/sensor-registration?onboarding=1");
        return;
      }
      setSuccess(j.geocoded ? "Farm details saved and location coordinates resolved for weather." : "Farm details saved successfully. If weather cannot detect your location automatically, enter latitude/longitude below.");
      await refreshFarms(recordId ? Number(recordId) : undefined);
    } catch {
      setFormError("Network/server error. Make sure the BHOOMI app server is running.");
    } finally {
      setBusy(false);
    }
  };

  const formBody = (
    <div className="mx-auto max-w-3xl">
      <div className="card p-6 sm:p-8">
        {isOnboarding && (
          <div className="mb-3 inline-flex items-center rounded-full bg-[var(--leaf-light)] px-3 py-1 text-xs font-extrabold tracking-wide text-[var(--leaf)]">2 / 3</div>
        )}
        <h2 className="text-xl font-black text-[var(--forest)]">{isNew ? "Register Farm" : recordId ? "Update Farm/Crop Record" : t.farm.title}</h2>
        <p className="mt-1 text-sm text-[var(--ink)]/70">{isNew || isOnboarding ? "Enter your farm details below." : recordId ? "Update details (including farm area) for this selected farm/crop record. Changes are saved to this record and used in calculations." : t.farm.intro}</p>
        {loading ? (
          <p className="mt-4 rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">Loading farm details...</p>
        ) : (
          <>
            {formError && <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{formError}</p>}
            {success && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-800">{success}</p>}
            <form onSubmit={submit} className="mt-6 grid gap-4 sm:grid-cols-2">
              <Field label={t.farm.farmName} value={f.farmName} onChange={(v) => set("farmName", v)} err={errors.farmName} span />
              <Field label={t.farm.location} value={f.farmLocation} onChange={(v) => set("farmLocation", v)} err={errors.farmLocation} span />
              <Field label={t.farm.village} value={f.village} onChange={(v) => set("village", v)} err={errors.village} />
              <Field label={t.farm.district} value={f.district} onChange={(v) => set("district", v)} err={errors.district} />
              <Field label={t.register.state} value={f.state} onChange={(v) => set("state", v)} />
              <Field label={t.farm.area} value={f.farmArea} onChange={(v) => set("farmArea", v)} err={errors.farmArea} type="number" />
              <div>
                <label className="label">{t.farm.unit}</label>
                <select className="field" value={f.areaUnit} onChange={(e) => set("areaUnit", e.target.value)}>
                  <option value="acres">{t.farm.acres}</option>
                  <option value="hectares">{t.farm.hectares}</option>
                  <option value="cents">{(t.farm as unknown as Record<string, string>).cents || "Cents"}</option>
                </select>
              </div>
              <div>
                <label className="label">{t.farm.soil}</label>
                <select className="field" value={f.soilType} onChange={(e) => set("soilType", e.target.value)}>
                  {Object.entries(t.farm.soilOptions).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div>
                <label className="label">{t.farm.crop}</label>
                <select className="field" value={f.cropName} onChange={(e) => set("cropName", e.target.value)}>
                  {Object.entries(t.farm.cropOptions).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <Field label={t.farm.plantingDate} value={f.plantingDate} onChange={(v) => set("plantingDate", v)} err={errors.plantingDate} type="date" />
              <div>
                <label className="label">{t.farm.stage}</label>
                <select className="field" value={f.growthStage} onChange={(e) => set("growthStage", e.target.value)}>
                  {Object.entries(t.farm.stageOptions).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div className="sm:col-span-2 mt-2 flex flex-wrap gap-3">
                <button type="submit" disabled={busy} className="btn-primary flex-1 disabled:opacity-60">
                  {busy ? "..." : isOnboarding ? t.common.continue : t.common.save}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );

  if (isOnboarding) {
    return (
      <div className="min-h-screen bg-[var(--cream)] px-4 py-8 sm:py-10">
        <div className="mx-auto max-w-3xl">
          <div className="mb-6 flex items-center justify-between">
            <Brand href="/" />
            <LanguageSwitcher onDark={false} />
          </div>
          {formBody}
        </div>
      </div>
    );
  }

  return (
    <AppShell title={isNew ? "Register Farm" : recordId ? "Update Farm/Crop Record" : "Update Farm Details"}>
      {formBody}
    </AppShell>
  );
}

function Field({ label, value, onChange, err, type = "text", span }: { label: string; value: string; onChange: (v: string) => void; err?: string; type?: string; span?: boolean }) {
  return (
    <div className={span ? "sm:col-span-2" : ""}>
      <label className="label">{label}</label>
      <input className="field" type={type} value={value} onChange={(e) => onChange(e.target.value)} />
      {err && <p className="err">{err}</p>}
    </div>
  );
}
