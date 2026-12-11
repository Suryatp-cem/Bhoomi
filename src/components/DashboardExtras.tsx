"use client";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, FileWarning, Info, Leaf, Radio } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { extraDicts, fmt } from "@/translations/dashboardExtras";
import { TrendChart } from "@/components/TrendChart";
import { WaterUsageRecharts, type ScheduleWaterPoint } from "@/components/WaterUsageRecharts";

type Range = "24h" | "7d" | "30d";
type Metric = "moisture" | "airTemperature" | "humidity";
type Level = "low" | "ok" | "high" | "unknown";

interface Summary {
  ok: boolean;
  range: Range;
  farm: { crop: string; stage: string };
  ideal: { min: number; max: number; isDefault: boolean };
  level: Level;
  latest: Record<string, { value: number; at: string } | null>;
  counts: { total: number; last24h: number; valid30d: number; warning30d: number; invalid30d: number; validPercent: number | null; lastReadingAt: string | null };
  series: Array<{ t: string; moisture: number | null; airTemperature: number | null; humidity: number | null; rainfall: number | null; n: number }>;
  sensors: Array<{ sensorId: string; lastSeen: string; readings: number; invalid: number }>;
  rain: { chancePercent: number; mm: number | null } | null;
  advisory: { code: string; moisture: number | null; min: number; max: number; rainChance: number | null };
  alerts: Array<{ code: string; severity: "info" | "warning" | "critical"; value?: number }>;
}

const RANGE_MS: Record<Range, number> = { "24h": 86400000, "7d": 7 * 86400000, "30d": 30 * 86400000 };

const LEVEL_STYLE: Record<Level, { dot: string; pill: string }> = {
  low: { dot: "#d97706", pill: "bg-amber-100 text-amber-900" },
  ok: { dot: "#3d8b40", pill: "bg-green-100 text-green-800" },
  high: { dot: "#2f80ed", pill: "bg-blue-100 text-blue-900" },
  unknown: { dot: "#9ca3af", pill: "bg-gray-100 text-gray-700" },
};

export function DashboardExtras({ hasFarm, farmRecordId }: { hasFarm: boolean; farmRecordId?: number | "" }) {
  const { lang, t } = useI18n();
  const x = extraDicts[lang];
  const [range, setRange] = useState<Range>("24h");
  const [metric, setMetric] = useState<Metric>("moisture");
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const [schedulePoints, setSchedulePoints] = useState<ScheduleWaterPoint[]>([]);

  const load = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true);
    try {
      const q = farmRecordId !== undefined && farmRecordId !== "" ? `&farmRecordId=${farmRecordId}` : "";
      const [r, sr] = await Promise.all([
        fetch(`/api/sensors/summary?range=${range}${q}`, { cache: "no-store" }),
        fetch(`/api/irrigation-schedule?limit=100${q}`, { cache: "no-store" }).catch(() => null),
      ]);
      const j = await r.json().catch(() => null);
      const sj = await sr?.json().catch(() => null);
      if (sj?.ok && Array.isArray(sj.schedules)) {
        setSchedulePoints(sj.schedules as ScheduleWaterPoint[]);
      } else {
        setSchedulePoints([]);
      }
      if (!r.ok || !j?.ok) {
        setError(j?.code === "needs_migration" ? "migrate" : "error");
        setData(null);
      } else {
        setData(j as Summary);
        setError(null);
      }
    } catch {
      setError("error");
    } finally {
      setLoading(false);
      setNow(Date.now());
    }
  }, [range, farmRecordId]);

  useEffect(() => {
    if (!hasFarm) return;
    // Keep existing UI visible during range changes and background polls (only show loading skeleton before first load)
    const t = setTimeout(() => void load(data === null), 0);
    const id = setInterval(() => void load(false), 60000);
    return () => { clearTimeout(t); clearInterval(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasFarm, load]);

  if (!hasFarm) return null;

  const cropLabel = (t.farm.cropOptions as Record<string, string>)[data?.farm.crop ?? ""] ?? data?.farm.crop ?? "";
  const stageLabel = (t.farm.stageOptions as Record<string, string>)[data?.farm.stage ?? ""] ?? data?.farm.stage ?? "";
  const level: Level = data?.level ?? "unknown";
  const moistureNow = data?.latest.moisture?.value ?? null;

  const metricCfg = {
    moisture: { label: x.chart.moisture, unit: "%", color: "#3d8b40", yMin: 0, yMax: 100, band: data ? { min: data.ideal.min, max: data.ideal.max, label: x.chart.ideal } : null },
    airTemperature: { label: x.chart.airTemperature, unit: "°C", color: "#8b5a2b", yMin: undefined, yMax: undefined, band: null },
    humidity: { label: x.chart.humidity, unit: "%", color: "#2f80ed", yMin: 0, yMax: 100, band: null },
  } as const;
  const cfg = metricCfg[metric];

  return (
    <section className="mt-6 grid gap-6" aria-label="Sensor insights">
      {error && (
        <p className="rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">
          {error === "migrate" ? x.common.migrate : x.common.error}
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-2">
        <Kpi icon={<Radio className="h-5 w-5" />} label={x.kpi.readings24h} value={loading ? "…" : String(data?.counts.last24h ?? 0)} />
        <Kpi
          icon={<Leaf className="h-5 w-5" />}
          label={x.kpi.moistureNow}
          value={loading ? "…" : moistureNow === null ? "–" : `${moistureNow}%`}
          pill={<span className={`rounded-full px-2.5 py-1 text-xs font-bold ${LEVEL_STYLE[level].pill}`}>{x.moisture[level]}</span>}
        />
      </div>

      <div className="card p-6">
        <h2 className="text-xl font-black text-[var(--forest)]">{x.moisture.title}</h2>
        <div className="mt-4 flex items-center gap-5">
          <div className="flex flex-col gap-1.5 rounded-2xl bg-[var(--cream)] p-3" aria-hidden="true">
            {(["high", "ok", "low"] as const).map((l) => (
              <span key={l} className="block h-6 w-6 rounded-full border border-black/10" style={{ background: level === l ? LEVEL_STYLE[l].dot : "#e5e7eb" }} />
            ))}
          </div>
          <div className="min-w-0">
            <div className="text-3xl font-black text-[var(--forest)]">{moistureNow === null ? "–" : `${moistureNow}%`}</div>
            <span className={`mt-1 inline-block rounded-full px-3 py-1 text-sm font-bold ${LEVEL_STYLE[level].pill}`}>{x.moisture[level]}</span>
            {data && (
              <p className="mt-2 text-sm text-[var(--ink)]/75">
                {data.ideal.isDefault
                  ? fmt(x.moisture.idealDefault, { min: data.ideal.min, max: data.ideal.max })
                  : fmt(x.moisture.ideal, { crop: cropLabel, stage: stageLabel, min: data.ideal.min, max: data.ideal.max })}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-black text-[var(--forest)]">{x.chart.title}</h2>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Range">
            {(["24h", "7d", "30d"] as const).map((r) => (
              <button key={r} onClick={() => setRange(r)} aria-pressed={range === r}
                className={`min-h-10 rounded-lg px-3 text-sm font-bold ${range === r ? "bg-[var(--forest)] text-white" : "border border-[var(--forest)]/20 text-[var(--forest)]"}`}>
                {x.chart[`r${r}` as "r24h"]}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Metric">
          {(["moisture", "airTemperature", "humidity"] as const).map((m) => (
            <button key={m} onClick={() => setMetric(m)} aria-pressed={metric === m}
              className={`min-h-10 rounded-full px-3 text-sm font-semibold ${metric === m ? "bg-[var(--leaf-light)] text-[var(--forest)] ring-2 ring-[var(--leaf)]" : "border border-[var(--forest)]/15 text-[var(--ink)]/80"}`}>
              {metricCfg[m].label}
            </button>
          ))}
        </div>
        <div className="mt-4">
          <TrendChart
            points={(data?.series ?? []).map((s) => ({ t: s.t, value: s[metric] }))}
            from={now - RANGE_MS[range]}
            to={now}
            unit={cfg.unit}
            label={cfg.label}
            color={cfg.color}
            yMin={cfg.yMin}
            yMax={cfg.yMax}
            band={cfg.band}
            dateOnly={range === "30d"}
            emptyText={loading ? x.common.loading : x.chart.empty}
          />
          <p className="mt-1 text-xs text-[var(--ink)]/60">{x.chart.average} {range === "30d" ? x.chart.day : x.chart.hour}</p>
        </div>
      </div>

      <WaterUsageRecharts items={schedulePoints} loading={loading} />

      {data && data.alerts.length > 0 && (
        <div className="card p-6">
          <h2 className="text-xl font-black text-[var(--forest)]">{x.alerts.title}</h2>
          <div className="mt-3 grid gap-2">
            {data.alerts.map((a) => {
              const style = a.severity === "critical" ? "bg-red-50 text-red-900" : a.severity === "warning" ? "bg-amber-50 text-amber-900" : "bg-blue-50 text-blue-900";
              const Icon = a.severity === "critical" ? FileWarning : a.severity === "warning" ? AlertTriangle : Info;
              return (
                <div key={a.code} className={`flex items-start gap-3 rounded-xl p-3 text-sm ${style}`}>
                  <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wide">{x.alerts.severity[a.severity]}</div>
                    <div className="font-semibold">{fmt((x.alerts.codes as Record<string, string>)[a.code] ?? a.code, { value: a.value ?? "" })}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

function Kpi({ icon, label, value, sub, pill, small }: { icon: React.ReactNode; label: string; value: string; sub?: string; pill?: React.ReactNode; small?: boolean }) {
  return (
    <div className="rounded-2xl border border-[var(--obsidian-border)] bg-[var(--obsidian-card)] p-4 text-[var(--gold)] shadow-sm">
      <div className="flex items-center gap-2 text-sm font-bold">{icon}<span>{label}</span></div>
      <div className={`mt-2 font-black text-[#F2F0E9] ${small ? "text-lg" : "text-3xl"}`}>{value}</div>
      {sub && <div className="text-xs text-[#D0D1CB]">{sub}</div>}
      {pill && <div className="mt-1">{pill}</div>}
    </div>
  );
}

