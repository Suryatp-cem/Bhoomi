"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { useI18n } from "@/lib/i18n";

export default function FarmsPage() {
  return <SessionGuard><Page /></SessionGuard>;
}
type Farm = {
  farm_name?: string; farm_location?: string; village?: string; district?: string; state?: string;
  soil_type?: string; crop_name?: string; farm_area?: string; area_unit?: string; growth_stage?: string; planting_date?: string;
};
type CropRecord = { id: number; farm_name?: string; crop_name?: string; planting_date?: string; growth_stage?: string; soil_type?: string; location?: string; created_at?: string };

function Page() {
  const { lang } = useI18n();
  const [data, setData] = useState<{ farm?: Farm | null } | null>(null);
  const [crops, setCrops] = useState<CropRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const [me, ch] = await Promise.all([
      fetch("/api/me", { cache: "no-store" }).then((r) => r.json()).catch(() => null),
      fetch("/api/crop-history", { cache: "no-store" }).then((r) => r.json()).catch(() => null),
    ]);
    setData(me);
    setCrops(ch?.ok && Array.isArray(ch.crops) ? ch.crops : []);
    setLoading(false);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { void load(); }, 0);
    const onFocus = () => { if (!document.hidden) void load(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => { clearTimeout(t); window.removeEventListener("focus", onFocus); document.removeEventListener("visibilitychange", onFocus); };
  }, [load]);

  const farm = data?.farm ?? null;
  const currentLocation = [...new Set([farm?.farm_location, farm?.village, farm?.district, farm?.state].map((p) => (p || "").trim()).filter(Boolean))].join(", ");
  // Show full crop/farm history for this farmer account (crop_history records). Keep all rows; overlay latest current farm details on the most recent record for accuracy.
  const rows: CropRecord[] = crops.length > 0
    ? crops.map((r, i) => i === 0 && farm ? { ...r, farm_name: farm.farm_name || r.farm_name, crop_name: farm.crop_name || r.crop_name, planting_date: farm.planting_date || r.planting_date, growth_stage: farm.growth_stage || r.growth_stage, soil_type: farm.soil_type || r.soil_type, location: currentLocation || r.location } : r)
    : (farm ? [{ id: 0, farm_name: farm.farm_name, crop_name: farm.crop_name, planting_date: farm.planting_date, growth_stage: farm.growth_stage, soil_type: farm.soil_type, location: currentLocation }] : []);

  const copy = {
    en: { title: "My Farms", records: "Registered records", add: "Register / Add Farm Details", update: "Update", loading: "Loading...", none: 'No farm registered yet. Use "Register / Add Farm Details" to add your farm details.', farm: "Farm", location: "Location", crop: "Crop", soil: "Soil", planting: "Planting date", stage: "Stage", action: "Action", showing: "Showing", recordWord: "registered record(s).", note: "Records show saved farm/crop history for this account. Update farm details to keep the latest record current; changing crop or planting date saves a new history record." },
    hi: { title: "मेरे खेत", records: "पंजीकृत रिकॉर्ड", add: "खेत विवरण जोड़ें/पंजीकृत करें", update: "अपडेट करें", loading: "लोड हो रहा है...", none: 'अभी कोई खेत पंजीकृत नहीं है। विवरण जोड़ने के लिए "खेत विवरण जोड़ें/पंजीकृत करें" का उपयोग करें।', farm: "खेत", location: "स्थान", crop: "फसल", soil: "मिट्टी", planting: "बुवाई तिथि", stage: "चरण", action: "क्रिया", showing: "दिखाए जा रहे", recordWord: "पंजीकृत रिकॉर्ड।", note: "यह तालिका इस खाते का सहेजा गया खेत/फसल इतिहास दिखाती है। फसल या बुवाई तिथि बदलने पर नया इतिहास रिकॉर्ड बनेगा।" },
    kn: { title: "ನನ್ನ ಕೃಷಿ ಕ್ಷೇತ್ರಗಳು", records: "ನೋಂದಾಯಿತ ದಾಖಲೆಗಳು", add: "ಕೃಷಿ ವಿವರಗಳನ್ನು ನೋಂದಾಯಿಸಿ/ಸೇರಿಸಿ", update: "ನವೀಕರಿಸಿ", loading: "ಲೋಡ್ ಆಗುತ್ತಿದೆ...", none: 'ಇನ್ನೂ ಯಾವುದೇ ಕೃಷಿ ಕ್ಷೇತ್ರ ನೋಂದಾಯಿಸಲಾಗಿಲ್ಲ. ವಿವರಗಳನ್ನು ಸೇರಿಸಲು "ಕೃಷಿ ವಿವರಗಳನ್ನು ನೋಂದಾಯಿಸಿ/ಸೇರಿಸಿ" ಬಳಸಿ.', farm: "ಕೃಷಿ ಕ್ಷೇತ್ರ", location: "ಸ್ಥಳ", crop: "ಬೆಳೆ", soil: "ಮಣ್ಣು", planting: "ನೆಟ್ಟ ದಿನಾಂಕ", stage: "ಹಂತ", action: "ಕ್ರಿಯೆ", showing: "ತೋರಿಸಲಾಗುತ್ತಿದೆ", recordWord: "ನೋಂದಾಯಿತ ದಾಖಲೆ(ಗಳು).", note: "ಈ ಪಟ್ಟಿಯಲ್ಲಿ ಈ ಖಾತೆಯ ಉಳಿಸಿದ ಕೃಷಿ/ಬೆಳೆ ಇತಿಹಾಸ ಕಾಣಿಸುತ್ತದೆ. ಬೆಳೆ ಅಥವಾ ನೆಟ್ಟ ದಿನಾಂಕ ಬದಲಿಸಿದರೆ ಹೊಸ ಇತಿಹಾಸ ದಾಖಲೆ ಸೇರ್ಪಡೆಯಾಗುತ್ತದೆ." },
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
              <thead><tr className="border-b text-left text-[var(--forest)]"><th className="py-2 pr-3">{copy.farm}</th><th className="py-2 pr-3">{copy.location}</th><th className="py-2 pr-3">{copy.crop}</th><th className="py-2 pr-3">{copy.soil}</th><th className="py-2 pr-3">{copy.planting}</th><th className="py-2 pr-3">{copy.stage}</th><th className="py-2 pr-3">{copy.action}</th></tr></thead>
              <tbody>{rows.map((r, i) => (<tr key={r.id || i} className="border-b"><td className="py-2 pr-3 font-semibold">{r.farm_name || "–"}</td><td className="py-2 pr-3">{r.location || currentLocation || "–"}</td><td className="py-2 pr-3">{r.crop_name || "–"}</td><td className="py-2 pr-3">{r.soil_type || "–"}</td><td className="py-2 pr-3">{r.planting_date || "–"}</td><td className="py-2 pr-3">{r.growth_stage || "–"}</td><td className="py-2 pr-3"><Link href="/farm-registration" className="btn-primary inline-flex min-h-9 px-3 py-1.5 text-xs">{copy.update}</Link></td></tr>))}</tbody>
            </table>
            <p className="mt-3 text-xs text-[var(--ink)]/60">{copy.showing} {rows.length} {copy.recordWord} {copy.note}</p>
          </div>
        )}
      </div>
    </AppShell>
  );
}
