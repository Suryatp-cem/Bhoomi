"use client";
import { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { FarmSelector } from "@/components/FarmSelector";
import { FieldReportActions } from "@/components/FieldReportActions";
import { TrendChart } from "@/components/TrendChart";

type FarmRecord = { id: number; farm_name?: string; crop_name?: string; location?: string };
type Summary = {
  latest?: Record<string, { value: number | null; at?: string } | null>;
  counts?: { lastReadingAt?: string; last24h?: number };
};
type StoredReading = { recorded_at: string; moisture?: number | null; air_temperature?: number | null; temperature?: number | null; humidity?: number | null };

export default function FieldMonitoringPage() { return <SessionGuard><Page /></SessionGuard>; }

function Page() {
  const [farmRecords, setFarmRecords] = useState<FarmRecord[]>([]);
  const [selectedRecordId, setSelectedRecordId] = useState<number | "">("");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [readings, setReadings] = useState<StoredReading[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/crop-history", { cache: "no-store" }).then((r) => r.json()).then((j) => {
      const recs: FarmRecord[] = j?.ok && Array.isArray(j.crops) ? j.crops : [];
      setFarmRecords(recs);
      if (recs.length === 1) setSelectedRecordId(recs[0].id);
    }).catch(() => {});
  }, []);

  const needsSelection = farmRecords.length > 1 && selectedRecordId === "";

  useEffect(() => {
    if (needsSelection) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const qRange = selectedRecordId !== "" ? `&farmRecordId=${selectedRecordId}` : "";
        const [sum, hist] = await Promise.all([
          fetch(`/api/sensors/summary?range=24h${qRange}`, { cache: "no-store" }),
          fetch(`/api/sensors/readings?limit=100${selectedRecordId !== "" ? `&farmRecordId=${selectedRecordId}` : ""}`, { cache: "no-store" }),
        ]);
        const [sumJ, histJ] = await Promise.all([sum.json().catch(()=>null), hist.json().catch(()=>null)]);
        if (cancelled) return;
        setSummary(sumJ?.ok ? (sumJ as Summary) : null);
        setReadings(Array.isArray(histJ?.readings) ? (histJ.readings as StoredReading[]) : []);
      } catch {
        if (!cancelled) { setSummary(null); setReadings([]); }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [selectedRecordId, needsSelection]);

  const selected = farmRecords.find((r) => r.id === selectedRecordId) || farmRecords[0] || null;
  const displaySummary = needsSelection ? null : summary;
  const displayReadings = needsSelection ? [] : readings;
  const displayLoading = needsSelection ? false : loading;

  const latest = displaySummary?.latest || {};
  const latestCards = [
    ["Soil moisture", latest.moisture, "%"],
    ["Soil temperature", latest.soil_temperature, "°C"],
    ["Air temperature", latest.air_temperature, "°C"],
    ["Humidity", latest.humidity, "%"],
    ["Rainfall", latest.rainfall, " mm"],
    ["Water level", latest.water_level, "%"],
  ] as const;

  const chartPoints = useMemo(() => {
    const sorted = [...displayReadings].sort((a, b) => new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime());
    const moisture = sorted.map((r) => ({ t: r.recorded_at, value: r.moisture == null ? null : Number(r.moisture) }));
    if (moisture.some((p) => p.value != null)) return { points: moisture, label: "Soil moisture", unit: "%", color: "var(--sage)", yMin: 0 as number | undefined, yMax: 100 as number | undefined, empty: "No stored soil moisture readings to plot for this farm record." };
    const air = sorted.map((r) => ({ t: r.recorded_at, value: (r.air_temperature ?? r.temperature) == null ? null : Number(r.air_temperature ?? r.temperature) }));
    if (air.some((p) => p.value != null)) return { points: air, label: "Air temperature", unit: "°C", color: "var(--gold)", yMin: undefined as number | undefined, yMax: undefined as number | undefined, empty: "No stored air temperature readings to plot." };
    const hum = sorted.map((r) => ({ t: r.recorded_at, value: r.humidity == null ? null : Number(r.humidity) }));
    if (hum.some((p) => p.value != null)) return { points: hum, label: "Humidity", unit: "%", color: "var(--gold-muted)", yMin: 0 as number | undefined, yMax: 100 as number | undefined, empty: "No stored humidity readings to plot." };
    return { points: [] as { t: string; value: number | null }[], label: "Sensor trend", unit: "", color: "var(--leaf)", yMin: undefined, yMax: undefined, empty: "No stored readings available for this farm record. Select farm and submit readings in Sensor Data Input." };
  }, [displayReadings]);

  const [nowMs] = useState(() => Date.now());
  const from = chartPoints.points.length ? new Date(chartPoints.points[0].t).getTime() : nowMs - 86400000;
  const to = chartPoints.points.length ? new Date(chartPoints.points[chartPoints.points.length - 1].t).getTime() : nowMs;
  const hasAnyLatest = latestCards.some(([, v]) => v?.value != null);

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="card p-5">
          <h2 className="text-xl font-bold text-[var(--text-primary)]">Field monitoring</h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">Select a farm below to view its sensors and latest field conditions.</p>
        </div>

        {farmRecords.length > 0 && (
          <FarmSelector
            farms={farmRecords}
            selectedFarmId={selectedRecordId}
            onSelect={(id) => setSelectedRecordId(id ?? "")}
          />
        )}

        {needsSelection && <p className="rounded-md bg-[var(--gold)]/10 p-4 text-sm font-semibold text-[var(--gold)] border border-[var(--gold)]/30">Select a farm above to view field monitoring data.</p>}

        {!needsSelection && !displayLoading && displayReadings.length === 0 && (
          <div className="rounded-md border border-dashed border-[var(--gold)]/30 bg-[var(--gold)]/10 p-4 text-sm text-[var(--text-secondary)]">
            <p className="font-bold">No stored sensor readings yet for this farm record</p>
            <p className="mt-1">Submit readings in <span className="font-semibold">Sensor Data Input</span> for the selected farm record. Recorded values will appear here automatically.</p>
          </div>
        )}

        {!needsSelection && (
          <>
            <FieldReportActions
              farmRecordId={selectedRecordId !== "" ? selectedRecordId : selected?.id}
              farmName={selected?.farm_name || null}
              defaultDays={7}
            />

            <div className="card p-6">
              <div>
                <h2 className="text-xl font-bold text-[var(--text-primary)]">Current field conditions (latest readings)</h2>
                <p className="text-sm text-[var(--text-secondary)]">Latest valid stored values for the selected farm record. “–” means that metric has not been recorded yet.</p>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {latestCards.map(([label, v, unit]) => (
                  <div key={label} className="rounded-md bg-[var(--obsidian-card-hi)] p-4 border border-[var(--obsidian-border)]">
                    <div className="text-sm font-semibold text-[var(--text-secondary)]">{label}</div>
                    <div className="mt-1 text-2xl font-bold text-[var(--text-primary)]">{displayLoading ? "…" : v?.value == null ? "–" : `${v.value}${unit}`}</div>
                    <div className="mt-1 text-xs text-[var(--text-muted)]">{v?.at ? `Last reading: ${new Date(v.at).toLocaleString()}` : "Not recorded"}</div>
                  </div>
                ))}
              </div>
              {!displayLoading && displayReadings.length > 0 && !hasAnyLatest && (
                <p className="mt-3 rounded-md bg-[var(--gold)]/10 p-3 text-sm text-[var(--gold)] border border-[var(--gold)]/30">Readings exist but no valid metric values were found for this farm record.</p>
              )}
              <div className="mt-4 grid gap-3 sm:grid-cols-2 text-sm max-w-2xl">
                <div className="rounded-md border border-[var(--obsidian-border)] p-3"><div className="font-bold text-[var(--text-secondary)]">Last reading time</div><div className="mt-1">{displaySummary?.counts?.lastReadingAt ? new Date(displaySummary.counts.lastReadingAt).toLocaleString() : "–"}</div></div>
                <div className="rounded-md border border-[var(--obsidian-border)] p-3"><div className="font-bold text-[var(--text-secondary)]">Readings (24h)</div><div className="mt-1">{displaySummary?.counts?.last24h ?? 0}</div></div>
              </div>
            </div>

            <div className="card p-6">
              <h3 className="text-lg font-bold text-[var(--text-primary)]">{chartPoints.label} trend (recent stored readings)</h3>
              <p className="text-sm text-[var(--text-secondary)] mt-1">Shows available stored metric data for the selected farm record.</p>
              <div className="mt-3">
                <TrendChart points={chartPoints.points} from={from} to={to} unit={chartPoints.unit} label={chartPoints.label} color={chartPoints.color} yMin={chartPoints.yMin} yMax={chartPoints.yMax} dateOnly={to - from > 2 * 86400000} emptyText={chartPoints.empty} />
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
