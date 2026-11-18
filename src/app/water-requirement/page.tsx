"use client";

import { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";

type FarmRecord = { id: number; farm_name?: string; crop_name?: string; location?: string };

type WaterRequirementResult = {
  ok?: boolean;
  status?: "ok" | "partial" | "unavailable";
  provisional?: boolean;
  error?: string;
  farmRecordId?: number | null;
  inputs?: {
    cropName: string | null;
    growthStage: string | null;
    soilType: string | null;
    farmArea: string | null;
    areaUnit: string | null;
    location: string | null;
    coordinates: { lat: number; lon: number; source: string; label?: string } | null;
  };
  calculation?: {
    et0: { date: string; et0Mm: number; precipitationMm: number | null } | null;
    rainfallMm: number | null;
    netIrrigationMm: number | null;
    netVolumeLitres: number | null;
    grossIrrigationMm: number | null;
    grossVolumeLitres: number | null;
  };
  missing?: { field: string; reason: string }[];
  assumptions?: string[];
  notes?: string[];
  computedAt?: string;
};

export default function WaterRequirementPage() {
  return (
    <SessionGuard>
      <Page />
    </SessionGuard>
  );
}

function Page() {
  const [records, setRecords] = useState<FarmRecord[]>([]);
  const [selected, setSelected] = useState<number | "">("");
  const [recordsLoading, setRecordsLoading] = useState(true);
  const [recordsError, setRecordsError] = useState("");
  const [data, setData] = useState<WaterRequirementResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const needsSelection = records.length > 1 && selected === "";

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setRecordsLoading(true);
      setRecordsError("");
      try {
        const r = await fetch("/api/crop-history", { cache: "no-store" });
        const j = await r.json().catch(() => ({}));
        if (cancelled) return;
        if (!r.ok || j?.ok === false) {
          setRecordsError(typeof j?.error === "string" ? j.error : "Could not load farm records.");
          setRecords([]);
          return;
        }
        const recs: FarmRecord[] = Array.isArray(j.crops) ? j.crops : [];
        setRecords(recs);
        if (recs.length === 1) setSelected(recs[0].id);
      } catch {
        if (!cancelled) {
          setRecordsError("Network error while loading farm records.");
          setRecords([]);
        }
      } finally {
        if (!cancelled) setRecordsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (recordsLoading || needsSelection) return;
    let cancelled = false;
    const controller = new AbortController();
    (async () => {
      setLoading(true);
      setError("");
      setData(null);
      try {
        const q = selected !== "" ? `?farmRecordId=${selected}` : "";
        const r = await fetch(`/api/water-requirement${q}`, { cache: "no-store", signal: controller.signal });
        const j = (await r.json().catch(() => ({}))) as WaterRequirementResult;
        if (cancelled) return;
        if (!r.ok && r.status !== 200) {
          setData(j && typeof j === "object" ? j : null);
          setError(typeof j?.error === "string" ? j.error : "Could not get water requirement.");
          return;
        }
        if (typeof j?.error === "string" && j.status == null && j.calculation == null) {
          setError(j.error);
          setData(j);
          return;
        }
        setData(j);
      } catch (e) {
        if (cancelled || (e as { name?: string } | null)?.name === "AbortError") return;
        setError("Network error while getting water requirement.");
        setData(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [selected, needsSelection, recordsLoading]);

  const showSelectionPrompt = !recordsLoading && !recordsError && needsSelection;
  const showCalc = !recordsLoading && !recordsError && !needsSelection;

  const selectedRecord = useMemo(
    () => (selected === "" ? null : records.find((r) => r.id === selected) || null),
    [records, selected]
  );

  const farmName = selectedRecord?.farm_name || (records.length === 1 ? records[0]?.farm_name : null) || "Your farm";
  const cropName = data?.inputs?.cropName || selectedRecord?.crop_name || records[0]?.crop_name || "Crop";
  const areaText = formatArea(data?.inputs?.farmArea, data?.inputs?.areaUnit);

  const netLitres = data?.calculation?.netVolumeLitres ?? null;
  const netMm = data?.calculation?.netIrrigationMm ?? null;
  const rainfallMm = data?.calculation?.rainfallMm ?? null;
  const rainDate = data?.calculation?.et0?.date || null;

  const statusInfo = getStatusInfo(data, netLitres, netMm);
  const missingMessages = getFriendlyMissingMessages(data, netLitres, netMm);

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6">
        <div className="card p-5 sm:p-6">
          <h1 className="text-2xl font-black text-[var(--forest)] sm:text-3xl">Water your crop needs</h1>
          <p className="mt-2 text-sm text-[var(--ink)]/75 sm:text-base">
            A simple estimate to help you plan. Select your farm to see how much water your crop may need.
          </p>

          {records.length > 1 && (
            <div className="mt-4 max-w-md">
              <label className="label" htmlFor="farm-record-select">Choose farm / crop</label>
              <select
                id="farm-record-select"
                className="field"
                value={selected}
                onChange={(e) => {
                  const v = e.target.value ? Number(e.target.value) : "";
                  setSelected(v);
                  if (v === "") {
                    setData(null);
                    setError("");
                    setLoading(false);
                  }
                }}
              >
                <option value="">Select farm...</option>
                {records.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.farm_name || "Farm"}
                    {r.crop_name ? ` — ${r.crop_name}` : ""}
                    {r.location ? ` (${r.location})` : ""}
                  </option>
                ))}
              </select>
            </div>
          )}

          {recordsLoading && (
            <div className="mt-4 rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">
              Loading your farms...
            </div>
          )}

          {!recordsLoading && recordsError && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              <p className="font-bold">Could not load farm details</p>
              <p className="mt-1">{recordsError}</p>
            </div>
          )}

          {showSelectionPrompt && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-900">
              Please choose a farm above to see its water need.
            </div>
          )}

          {showCalc && loading && (
            <div className="mt-4 rounded-xl bg-blue-50 p-4 text-sm font-semibold text-blue-900">
              Checking water need for your crop...
            </div>
          )}

          {showCalc && !loading && error && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              <p className="font-bold">Something went wrong</p>
              <p className="mt-1">{error}</p>
            </div>
          )}
        </div>

        {showCalc && !loading && !error && data && (
          <>
            <div className={`rounded-2xl border p-4 sm:p-5 ${statusInfo.bannerClass}`}>
              <p className="text-sm font-black uppercase tracking-wide">{statusInfo.label}</p>
              <p className="mt-1 text-sm sm:text-base">{statusInfo.message}</p>
            </div>

            <div className="card overflow-hidden border-2 border-green-200 p-0">
              <div className="bg-gradient-to-br from-green-700 via-green-600 to-emerald-600 p-5 text-white sm:p-6">
                <p className="text-sm font-semibold uppercase tracking-wide text-green-50">
                  {data.provisional ? "Provisional estimate of water your crop may need" : "Estimated water your crop may need"}
                </p>
                <div className="mt-2 flex flex-wrap items-end gap-x-3 gap-y-1">
                  {netLitres != null ? (
                    <>
                      <span className="text-4xl font-black leading-none sm:text-5xl">{formatNumber(netLitres)}</span>
                      <span className="pb-1 text-lg font-bold text-green-50 sm:text-xl">litres per day</span>
                    </>
                  ) : (
                    <span className="text-3xl font-black sm:text-4xl">Not available</span>
                  )}
                </div>
                {netMm != null && (
                  <p className="mt-2 text-sm font-semibold text-green-50">
                    About {formatNumber(netMm)} mm per day over your field
                  </p>
                )}
                {netLitres == null && netMm == null && (
                  <p className="mt-2 text-sm text-green-50">We do not have enough information to estimate this right now.</p>
                )}
              </div>

              <div className="grid gap-3 bg-white p-5 sm:grid-cols-3 sm:p-6">
                <InfoTile label="Crop" value={cropName || "Not available"} />
                <InfoTile label="Farm" value={farmName || "Not available"} />
                <InfoTile label="Farm area" value={areaText} />
              </div>

              <div className="border-t border-green-100 bg-green-50/60 px-5 py-4 text-sm text-[var(--ink)] sm:px-6">
                <p className="font-semibold text-[var(--forest)]">Important</p>
                <p className="mt-1">
                  This is {data.provisional ? "a provisional (approximate) " : "an "}
                  estimated amount of water your crop may need. It is <b>not</b> an exact instruction.
                  The actual water to give through irrigation can be different because of soil, weather, and how your irrigation system works.
                </p>
              </div>
            </div>

            <div className="card border border-blue-100 bg-blue-50/50 p-5 sm:p-6">
              <h2 className="text-base font-black text-blue-900 sm:text-lg">Weather and rain</h2>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <div className="rounded-xl bg-white px-4 py-3 shadow-sm">
                  <p className="text-xs font-bold uppercase tracking-wide text-blue-800">Rain</p>
                  <p className="mt-1 text-2xl font-black text-blue-900">
                    {rainfallMm != null ? `${formatNumber(rainfallMm)} mm` : "Not available"}
                  </p>
                  <p className="text-xs text-blue-900/70">
                    {rainfallMm != null
                      ? `Recorded for ${rainDate || "the selected day"}`
                      : "Rainfall information is not available right now"}
                  </p>
                </div>
                <p className="max-w-md text-sm text-blue-950/80">
                  Recent rain can reduce how much extra water your crop needs. This is only a guide.
                </p>
              </div>
            </div>

            {missingMessages.length > 0 && (
              <div className="card border border-amber-200 bg-amber-50 p-5 sm:p-6">
                <h2 className="text-base font-black text-amber-950 sm:text-lg">Information needed</h2>
                <p className="mt-1 text-sm text-amber-900">
                  We could not show a full estimate because some information is missing:
                </p>
                <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-amber-950">
                  {missingMessages.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
              </div>
            )}

            {data.computedAt && (
              <p className="px-1 text-xs text-[var(--ink)]/50">Last checked: {formatDateTime(data.computedAt)}</p>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}

function InfoTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-[var(--cream)] p-4">
      <p className="text-xs font-bold uppercase tracking-wide text-[var(--forest)]/70">{label}</p>
      <p className="mt-1 text-base font-bold text-[var(--ink)] break-words">{value || "Not available"}</p>
    </div>
  );
}

function getStatusInfo(
  data: WaterRequirementResult | null,
  netLitres: number | null,
  netMm: number | null
): { label: string; message: string; bannerClass: string } {
  if (!data) {
    return {
      label: "Information unavailable",
      message: "Water need information is not available right now.",
      bannerClass: "border-amber-200 bg-amber-50 text-amber-950",
    };
  }
  const hasEstimate = netLitres != null || netMm != null;
  if ((data.status === "ok" || hasEstimate) && hasEstimate) {
    if (data.provisional) {
      return {
        label: "Provisional estimate",
        message:
          "We estimated how much water your crop may need using available information. This is a provisional (approximate) estimate and may need local checking.",
        bannerClass: "border-amber-200 bg-amber-50 text-amber-950",
      };
    }
    return {
      label: "Estimated",
      message:
        data.status === "partial"
          ? "A basic estimate is available, but some details are missing. See the notes below."
          : "We estimated how much water your crop may need, based on the information available.",
      bannerClass: "border-green-200 bg-green-50 text-green-900",
    };
  }
  if (data.status === "partial") {
    return {
      label: "Missing information",
      message: "Some information is available, but we cannot estimate the water amount yet.",
      bannerClass: "border-amber-200 bg-amber-50 text-amber-950",
    };
  }
  return {
    label: "Information unavailable",
    message: "We cannot estimate the water amount right now because some required information is missing.",
    bannerClass: "border-amber-200 bg-amber-50 text-amber-950",
  };
}

function getFriendlyMissingMessages(
  data: WaterRequirementResult | null,
  netLitres: number | null,
  netMm: number | null
): string[] {
  if (!data) return [];
  if (netLitres != null) return [];
  const missing = data.missing || [];
  if (missing.length === 0) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (msg: string) => {
    if (!seen.has(msg)) {
      seen.add(msg);
      out.push(msg);
    }
  };

  for (const m of missing) {
    switch (m.field) {
      case "crop_name":
        add("Crop name is missing for this farm.");
        break;
      case "growth_stage":
        add("Crop growth stage is missing for this farm.");
        break;
      case "kc":
        add("We do not have crop water information for this crop and growth stage yet, so we cannot estimate the water need.");
        break;
      case "etc":
        if (!missing.some((x) => x.field === "kc" || x.field === "et0" || x.field === "coordinates")) {
          add("We do not have enough details to estimate the crop water need.");
        }
        break;
      case "farm_area":
      case "area_unit":
      case "area":
        add("Farm area (field size) is missing or not clear, so we cannot calculate the total litres.");
        break;
      case "volume":
        if (netMm != null) {
          add("Farm area is needed to show the total water in litres.");
        } else {
          add("Farm area is needed to calculate the total water in litres.");
        }
        break;
      case "et0":
      case "coordinates":
        add("Location or weather information is not available for this farm, so we cannot estimate the water need.");
        break;
      case "rainfall":
        add("Rainfall information is not available, so we cannot complete this estimate.");
        break;
      case "irrigation_efficiency":
        break;
      default:
        add("Some required information is missing for this estimate.");
        break;
    }
  }

  if (out.length === 0 && netLitres == null && netMm == null) {
    add("Some required information is missing, so we cannot estimate the water need right now.");
  }

  return out;
}

function formatArea(area: string | null | undefined, unit: string | null | undefined): string {
  const a = (area ?? "").toString().trim();
  const u = (unit ?? "").toString().trim();
  if (!a) return "Not available";
  return u ? `${a} ${u}` : a;
}

function formatNumber(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "Not available";
  const abs = Math.abs(v);
  if (abs >= 1000) return Math.round(v).toLocaleString("en-IN");
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  const rounded = Number(v.toFixed(digits));
  return rounded.toLocaleString("en-IN", { maximumFractionDigits: digits });
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}
