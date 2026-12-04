"use client";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { FarmSelector } from "@/components/FarmSelector";

type Farm = {
  farm_name?: string; farm_location?: string; village?: string; district?: string; state?: string;
  farm_area?: string; area_unit?: string; soil_type?: string; crop_name?: string; planting_date?: string; growth_stage?: string;
};
type CropHistory = {
  id: number; farm_name: string; crop_name: string; planting_date: string | null;
  harvest_date?: string | null; growth_stage: string; soil_type: string; location: string; created_at: string;
};

const emptyCrop = { farmName: "", cropName: "", plantingDate: "", growthStage: "", soilType: "", location: "" };

export default function CropInformationPage() { return <SessionGuard><Page /></SessionGuard>; }

function Page() {
  const [farm, setFarm] = useState<Farm | null>(null);
  const [history, setHistory] = useState<CropHistory[]>([]);
  const [selectedRecordId, setSelectedRecordId] = useState<number | "">("");
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(emptyCrop);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const [meR, histR] = await Promise.all([
        fetch("/api/me", { cache: "no-store" }),
        fetch("/api/crop-history", { cache: "no-store" }),
      ]);
      const me = await meR.json().catch(() => null);
      const hist = await histR.json().catch(() => null);
      const crops: CropHistory[] = Array.isArray(hist?.crops) ? hist.crops : [];
      setFarm(me?.farm || null);
      setHistory(crops);
      setSelectedRecordId((prev) => (prev !== "" ? prev : crops[0]?.id ?? ""));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const val = (v?: string | null) => (v && String(v).trim() ? String(v) : "–");
  const setField = (k: keyof typeof form, v: string) => { setForm((p) => ({ ...p, [k]: v })); setMsg(null); };

  const submitCrop = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!form.farmName.trim() || !form.cropName.trim()) { setMsg({ type: "err", text: "Farm name and crop name are required." }); return; }
    setBusy(true);
    try {
      const payload = {
        farmName: form.farmName, farmLocation: form.location, village: farm?.village || "", district: farm?.district || "",
        farmArea: farm?.farm_area || "", areaUnit: farm?.area_unit || "acres",
        soilType: form.soilType, cropName: form.cropName, plantingDate: form.plantingDate, growthStage: form.growthStage,
      };
      const res = await fetch("/api/farm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (!res.ok) { setMsg({ type: "err", text: "Could not save crop details." }); return; }
      setMsg({ type: "ok", text: "Crop details saved." });
      setForm(emptyCrop);
      await load();
    } catch { setMsg({ type: "err", text: "Network/server error." }); } finally { setBusy(false); }
  };

  const selectedCrop = history.find((h) => h.id === selectedRecordId) || null;
  const activeCropView = selectedCrop
    ? {
        farm_name: selectedCrop.farm_name,
        crop_name: selectedCrop.crop_name,
        planting_date: selectedCrop.planting_date ?? "",
        growth_stage: selectedCrop.growth_stage,
        soil_type: selectedCrop.soil_type,
        location: selectedCrop.location,
      }
    : farm
      ? {
          farm_name: farm.farm_name,
          crop_name: farm.crop_name,
          planting_date: farm.planting_date,
          growth_stage: farm.growth_stage,
          soil_type: farm.soil_type,
          location: [...new Set([farm.farm_location, farm.village, farm.district, farm.state].map((p) => (p || "").trim()).filter(Boolean))].join(", "),
        }
      : null;

  return (
    <AppShell>
      <div className="space-y-6">
        {history.length > 0 && (
          <FarmSelector
            farms={history}
            selectedFarmId={selectedRecordId}
            onSelect={(id) => setSelectedRecordId(id ?? "")}
          />
        )}

        <div className="card p-6">
          <h2 className="text-xl font-black text-[var(--forest)]">Current crop details</h2>
          {loading ? <p className="mt-4 rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">Loading...</p> : activeCropView ? (
            <dl className="mt-4 grid gap-3 sm:grid-cols-2 text-sm">
              {([["Farm name", val(activeCropView.farm_name)],["Crop name", val(activeCropView.crop_name)],["Planting date", val(activeCropView.planting_date)],["Growth stage", val(activeCropView.growth_stage)],["Soil type", val(activeCropView.soil_type)],["Location", val(activeCropView.location)]] as [string,string][]).map(([k,v])=> (
                <div key={k} className="rounded-xl bg-[var(--cream)] p-4"><dt className="font-bold text-[var(--forest)]">{k}</dt><dd className="mt-1 text-[var(--ink)]/85">{v}</dd></div>
              ))}
            </dl>
          ) : <p className="mt-4 text-sm">No farm data found.</p>}
        </div>

        <div className="card p-6">
          <h2 className="text-xl font-black text-[var(--forest)]">Crop history (all crops planted)</h2>
          <p className="mt-1 text-sm text-[var(--ink)]/70">Saved records of crops planted/recorded for your farm.</p>
          {loading ? <p className="mt-3 text-sm">Loading...</p> : history.length === 0 ? (
            <p className="mt-3 rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">No crop history yet. Save crop details below to record a crop.</p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead><tr className="border-b text-left text-[var(--forest)]"><th className="py-2 pr-3">Farm</th><th className="py-2 pr-3">Crop</th><th className="py-2 pr-3">Planting date</th><th className="py-2 pr-3">Stage</th><th className="py-2 pr-3">Soil</th><th className="py-2 pr-3">Location</th></tr></thead>
                <tbody>{history.map(h => (
                  <tr key={h.id} className="border-b align-top"><td className="py-2 pr-3 font-semibold">{val(h.farm_name)}</td><td className="py-2 pr-3">{val(h.crop_name)}</td><td className="py-2 pr-3">{val(h.planting_date)}</td><td className="py-2 pr-3">{val(h.growth_stage)}</td><td className="py-2 pr-3">{val(h.soil_type)}</td><td className="py-2 pr-3">{val(h.location)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card p-6 max-w-3xl">
          <h2 className="text-xl font-black text-[var(--forest)]">Add / Update Crop</h2>
          <p className="mt-1 text-sm text-[var(--ink)]/70">Enter crop details for your farm. Fields are free text (no fixed options).</p>
          <form onSubmit={submitCrop} className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="sm:col-span-2 text-sm"><span className="label">Farm name</span><input className="field" value={form.farmName} onChange={(e)=>setField("farmName",e.target.value)} placeholder="e.g. Ravi Paddy Field" /></label>
            <label className="text-sm"><span className="label">Crop name</span><input className="field" value={form.cropName} onChange={(e)=>setField("cropName",e.target.value)} placeholder="e.g. Paddy, Tomato, Banana" /></label>
            <label className="text-sm"><span className="label">Planting date</span><input className="field" type="date" value={form.plantingDate} onChange={(e)=>setField("plantingDate",e.target.value)} /></label>
            <label className="text-sm"><span className="label">Growth stage</span><input className="field" value={form.growthStage} onChange={(e)=>setField("growthStage",e.target.value)} placeholder="e.g. Seedling, Vegetative, Flowering" /></label>
            <label className="text-sm"><span className="label">Soil type</span><input className="field" value={form.soilType} onChange={(e)=>setField("soilType",e.target.value)} placeholder="e.g. Red soil, Alluvial, Clay" /></label>
            <label className="sm:col-span-2 text-sm"><span className="label">Location</span><input className="field" value={form.location} onChange={(e)=>setField("location",e.target.value)} placeholder="e.g. North plot, Near canal road" /></label>
            <div className="sm:col-span-2 flex flex-wrap gap-3 items-center">
              <button type="submit" disabled={busy} className="btn-primary disabled:opacity-60">{busy ? "Saving..." : "Save Crop Details"}</button>
              {msg && <span className={`text-sm font-semibold ${msg.type === "ok" ? "text-amber-700" : "text-red-700"}`}>{msg.text}</span>}
            </div>
          </form>
        </div>
      </div>
    </AppShell>
  );
}
