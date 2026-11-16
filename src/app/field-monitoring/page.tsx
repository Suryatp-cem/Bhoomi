"use client";
import { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { TrendChart } from "@/components/TrendChart";

type Summary = {
  latest?: Record<string, { value: number | null; at?: string } | null>;
  counts?: { lastReadingAt?: string; last24h?: number };
};
type StoredReading = { recorded_at: string; moisture?: number | null };

export default function FieldMonitoringPage() { return <SessionGuard><Page /></SessionGuard>; }

function Page() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [readings, setReadings] = useState<StoredReading[]>([]);
  const [farm, setFarm] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [now] = useState(() => new Date().toISOString());
  const demo = useMemo(() => {
    const base = new Date(now).getTime();
    return {
      latest: {
        moisture: { value: 42, at: now },
        soil_temperature: { value: 26, at: now },
        air_temperature: { value: 29, at: now },
        humidity: { value: 68, at: now },
        rainfall: { value: 0, at: now },
        water_level: { value: 55, at: now },
      } as Record<string, { value: number; at: string }>,
      exampleReadings: Array.from({ length: 12 }).map((_, i) => {
        const t = new Date(base - (11 - i) * 2 * 60 * 60 * 1000);
        return { recorded_at: t.toISOString(), moisture: 40 + Math.round(Math.sin(i / 2) * 6 + i * 0.4) };
      }),
    };
  }, [now]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [me, sum, hist] = await Promise.all([
          fetch("/api/me", { cache: "no-store" }),
          fetch("/api/sensors/summary?range=24h", { cache: "no-store" }),
          fetch("/api/sensors/readings?limit=100", { cache: "no-store" }),
        ]);
        const [meJ, sumJ, histJ] = await Promise.all([me.json(), sum.json(), hist.json()]);
        if (cancelled) return;
        setFarm((meJ?.farm as Record<string, unknown>) || null);
        setSummary(sumJ?.ok ? (sumJ as Summary) : null);
        setReadings(Array.isArray(histJ?.readings) ? (histJ.readings as StoredReading[]) : []);
      } catch {
        if (!cancelled) setSummary(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const useDemo = !loading && !summary?.latest && readings.length === 0;
  const latest = useDemo ? demo.latest : (summary?.latest || {});
  const latestCards = [
    ["Soil moisture", latest.moisture, "%"],
    ["Soil temperature", latest.soil_temperature, "°C"],
    ["Air temperature", latest.air_temperature, "°C"],
    ["Humidity", latest.humidity, "%"],
    ["Rainfall", latest.rainfall, " mm"],
    ["Water level", latest.water_level, "%"],
  ] as const;

  const chartPoints = useMemo(() => {
    if (readings.length > 0) {
      const sorted = [...readings].sort((a, b) => new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime());
      return sorted.map((r) => ({ t: r.recorded_at, value: r.moisture == null ? null : Number(r.moisture) }));
    }
    return demo.exampleReadings.map((r) => ({ t: r.recorded_at, value: r.moisture }));
  }, [readings, demo.exampleReadings]);

  const [nowMs] = useState(() => Date.now());
  const from = chartPoints.length ? new Date(chartPoints[0].t).getTime() : nowMs - 86400000;
  const to = chartPoints.length ? new Date(chartPoints[chartPoints.length - 1].t).getTime() : nowMs;

  return (
    <AppShell>
      <div className="space-y-6">
        {!farm && !loading && (
          <p className="rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">No farm registered. Register a farm to monitor field conditions.</p>
        )}
        {useDemo && (
          <div className="rounded-xl border border-dashed border-[var(--leaf)]/40 bg-[var(--leaf-light)] p-4 text-sm text-[var(--forest)]">
            <p className="font-bold">Example data shown (to illustrate the layout)</p>
            <p className="mt-1">No stored sensor readings yet for your farm. Add readings in <span className="font-semibold">Sensor Data Input</span> or register sensors first; real values will appear here automatically. The chart below is an example trend.</p>
          </div>
        )}
        <div className="card p-6">
          <div>
            <h2 className="text-xl font-black text-[var(--forest)]">Current field conditions (latest readings)</h2>
            <p className="text-sm text-[var(--ink)]/70">Latest valid sensor values from stored readings. Historical averages are shown separately in Sensor History charts.</p>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {latestCards.map(([label, v, unit]) => (
              <div key={label} className="rounded-xl bg-[var(--cream)] p-4">
                <div className="text-sm font-semibold text-[var(--forest)]/80">{label}</div>
                <div className="mt-1 text-2xl font-black text-[var(--forest)]">{loading ? "…" : v?.value == null ? "–" : `${v.value}${unit}`}</div>
                <div className="mt-1 text-xs text-[var(--ink)]/60">{v?.at ? `Last reading: ${new Date(v.at).toLocaleString()}` : "No reading available"}</div>
              </div>
            ))}
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 text-sm max-w-2xl">
            <div className="rounded-xl border border-[var(--leaf)]/15 p-3"><div className="font-bold text-[var(--forest)]">Last reading time</div><div className="mt-1">{useDemo ? demo.latest.moisture.at : summary?.counts?.lastReadingAt ? new Date(summary.counts.lastReadingAt).toLocaleString() : "–"}</div></div>
            <div className="rounded-xl border border-[var(--leaf)]/15 p-3"><div className="font-bold text-[var(--forest)]">Readings (24h)</div><div className="mt-1">{useDemo ? "— (example)" : summary?.counts?.last24h ?? 0}</div></div>
          </div>
        </div>

        <div className="card p-6">
          <h3 className="text-lg font-black text-[var(--forest)]">Soil moisture trend (recent stored readings)</h3>
          <p className="text-sm text-[var(--ink)]/70 mt-1">Example values are shown only when there is no stored data for this farm.</p>
          <div className="mt-3">
            <TrendChart points={chartPoints} from={from} to={to} unit="%" label="Soil moisture" color="#3d8b40" yMin={0} yMax={100} dateOnly={to - from > 2 * 86400000} emptyText="No stored readings available to plot. Readings will appear after sensors submit data." />
          </div>
        </div>
      </div>
    </AppShell>
  );
}


