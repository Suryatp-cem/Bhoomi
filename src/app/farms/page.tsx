"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { useActiveFarm } from "@/lib/farmContext";
import { useI18n } from "@/lib/i18n";

export default function FarmsPage() {
  return <SessionGuard><Page /></SessionGuard>;
}
type Farm = {
  farm_name?: string; farm_location?: string; village?: string; district?: string; state?: string;
  soil_type?: string; crop_name?: string; farm_area?: string; area_unit?: string; growth_stage?: string; planting_date?: string;
};
type CropRecord = { id: number; farm_name?: string; crop_name?: string; planting_date?: string; growth_stage?: string; soil_type?: string; farm_area?: string; area_unit?: string; location?: string; created_at?: string };

function keyOf(r: CropRecord) {
  return [r.farm_name, r.location, r.crop_name, r.soil_type, r.planting_date, r.growth_stage].map((v) => (v || "").trim().toLowerCase()).join("|");
}

function Page() {
  const { lang } = useI18n();
  const { refreshFarms } = useActiveFarm();
  const [data, setData] = useState<{ farm?: Farm | null } | null>(null);
  const [crops, setCrops] = useState<CropRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true);
    const [me, ch] = await Promise.all([
      fetch("/api/me", { cache: "no-store" }).then((r) => r.json()).catch(() => null),
      fetch("/api/crop-history", { cache: "no-store" }).then((r) => r.json()).catch(() => null),
      refreshFarms(),
    ]);
    setData(me);
    setCrops(ch?.ok && Array.isArray(ch.crops) ? ch.crops : []);
    setLoading(false);
  }, [refreshFarms]);

  useEffect(() => {
    const t = setTimeout(() => { void load(true); }, 0);
    const onVisible = () => { if (!document.hidden) void load(false); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearTimeout(t); document.removeEventListener("visibilitychange", onVisible); };
  }, [load]);

  const farm = data?.farm ?? null;
  const currentLocation = [...new Set([farm?.farm_location, farm?.village, farm?.district, farm?.state].map((p) => (p || "").trim()).filter(Boolean))].join(", ");
  const currentRecord: CropRecord | null = farm ? {
    id: 0,
    farm_name: farm.farm_name,
    crop_name: farm.crop_name,
    planting_date: farm.planting_date,
    growth_stage: farm.growth_stage,
    soil_type: farm.soil_type,
    farm_area: farm.farm_area,
    area_unit: farm.area_unit,
    location: currentLocation,
  } : null;

  // Full saved farm/crop history for this account. Do not replace history rows with current details (avoids hiding records).
  // Ensure the current farm details appear once at top if not already represented.
  let rows: CropRecord[] = [...crops];
  if (currentRecord) {
    const ck = keyOf(currentRecord);
    if (!rows.some((r) => keyOf(r) === ck)) rows = [currentRecord, ...rows];
  }
  // Remove exact duplicates (same farm/crop/location/planting/stage/soil).
  const seen = new Set<string>();
  rows = rows.filter((r) => { const k = keyOf(r); if (seen.has(k)) return false; seen.add(k); return true; });

  const copy = {
    en: { title: "My Farms", records: "Registered records", add: "Register / Add Farm Details", update: "Update", loading: "Loading...", none: 'No farm registered yet. Use "Register / Add Farm Details" to add your farm details.', farm: "Farm", location: "Location", crop: "Crop", soil: "Soil", planting: "Planting date", stage: "Stage", action: "Action" },
    hi: { title: "मेरे खेत", records: "पंजीकृत रिकॉर्ड", add: "खेत विवरण जोड़ें/पंजीकृत करें", update: "अपडेट करें", loading: "लोड हो रहा है...", none: 'अभी कोई खेत पंजीकृत नहीं है। विवरण जोड़ने के लिए "खेत विवरण जोड़ें/पंजीकृत करें" का उपयोग करें।', farm: "खेत", location: "स्थान", crop: "फसल", soil: "मिट्टी", planting: "बुवाई तिथि", stage: "चरण", action: "क्रिया" },
    kn: { title: "ನನ್ನ ಕೃಷಿ ಕ್ಷೇತ್ರಗಳು", records: "ನೋಂದಾಯಿತ ದಾಖಲೆಗಳು", add: "ಕೃಷಿ ವಿವರಗಳನ್ನು ನೋಂದಾಯಿಸಿ/ಸೇರಿಸಿ", update: "ನವೀಕರಿಸಿ", loading: "ಲೋಡ್ ಆಗುತ್ತಿದೆ...", none: 'ಇನ್ನೂ ಯಾವುದೇ ಕೃಷಿ ಕ್ಷೇತ್ರ ನೋಂದಾಯಿಸಲಾಗಿಲ್ಲ. ವಿವರಗಳನ್ನು ಸೇರಿಸಲು "ಕೃಷಿ ವಿವರಗಳನ್ನು ನೋಂದಾಯಿಸಿ/ಸೇರಿಸಿ" ಬಳಸಿ.', farm: "ಕೃಷಿ ಕ್ಷೇತ್ರ", location: "ಸ್ಥಳ", crop: "ಬೆಳೆ", soil: "ಮಣ್ಣು", planting: "ನೆಟ್ಟ ದಿನಾಂಕ", stage: "ಹಂತ", action: "ಕ್ರಿಯೆ" },
  }[lang];

  return (
    <AppShell>
      <div className="card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-black text-[var(--forest)]">{copy.title}</h2>
            {!loading && <p className="mt-1 text-sm font-semibold text-[var(--forest)]">{copy.records}: {rows.length}</p>}
          </div>
          <Link href="/farm-registration?new=1" className="btn-outline">{copy.add}</Link>
        </div>
        {loading ? <p className="mt-4 text-sm">{copy.loading}</p> : !farm && rows.length === 0 ? (
          <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">{copy.none}</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead><tr className="border-b text-left text-[var(--forest)]"><th className="py-2 pr-3">{copy.farm}</th><th className="py-2 pr-3">{copy.location}</th><th className="py-2 pr-3">{copy.crop}</th><th className="py-2 pr-3">{copy.soil}</th><th className="py-2 pr-3">Area</th><th className="py-2 pr-3">{copy.planting}</th><th className="py-2 pr-3">{copy.stage}</th><th className="py-2 pr-3">{copy.action}</th></tr></thead>
              <tbody>{rows.map((r, i) => (<tr key={`${r.id}-${i}`} className="border-b"><td className="py-2 pr-3 font-semibold">{r.farm_name || "–"}</td><td className="py-2 pr-3">{r.location || "–"}</td><td className="py-2 pr-3">{r.crop_name || "–"}</td><td className="py-2 pr-3">{r.soil_type || "–"}</td><td className="py-2 pr-3">{r.farm_area ? `${r.farm_area} ${r.area_unit || ""}`.trim() : "–"}</td><td className="py-2 pr-3">{r.planting_date || "–"}</td><td className="py-2 pr-3">{r.growth_stage || "–"}</td><td className="py-2 pr-3"><Link href={r.id > 0 ? `/farm-registration?recordId=${r.id}` : "/farm-registration"} className="btn-primary inline-flex min-h-9 px-3 py-1.5 text-xs">{copy.update}</Link></td></tr>))}</tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}
