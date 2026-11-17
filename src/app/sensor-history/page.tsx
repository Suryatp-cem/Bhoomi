"use client";

import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { TrendChart } from "@/components/TrendChart";

type Reading = {
  id: number;
  sensor_id: string;
  moisture: number | null;
  soil_temperature: number | null;
  air_temperature: number | null;
  temperature: number | null;
  humidity: number | null;
  rainfall: number | null;
  water_level: number | null;
  status: string | null;
  quality_flag: string | null;
  source: string | null;
  recorded_at: string;
};

export default function SensorHistoryPage() {
  return (
    <SessionGuard>
      <History />
    </SessionGuard>
  );
}

function History() {
  const [farm, setFarm] = useState<{ farm_name?: string; name?: string } | null>(null);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const limit = 25;
  const [chartMetric, setChartMetric] = useState<"moisture" | "air_temperature" | "humidity" | "rainfall">("air_temperature");

  useEffect(() => {
    (async () => {
      try {
        const meRes = await fetch("/api/me", { cache: "no-store" });
        const me = await meRes.json().catch(() => null);
        setFarm(me?.farm || null);
      } catch {
        // ignore
      }
    })();
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        params.set("limit", String(limit));
        params.set("offset", String((page - 1) * limit));
        const res = await fetch(`/api/sensors/readings?${params.toString()}`, { cache: "no-store" });
        const j = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok || !j?.ok) {
          setReadings([]);
          setTotal(0);
          setError(typeof j?.error === "string" ? j.error : "Failed to load sensor history.");
        } else {
          setReadings(Array.isArray(j.readings) ? j.readings : []);
          setTotal(Number(j.total ?? j.count ?? 0));
        }
      } catch {
        if (!cancelled) {
          setReadings([]);
          setTotal(0);
          setError("Could not load historical readings.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [page]);

  const farmName = farm?.farm_name || farm?.name || "Farm";

  const moisturePoints = useMemo(() => {
    const asc = [...readings].sort((a, b) => new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime());
    return asc.map((r) => ({ t: r.recorded_at, value: r.moisture == null ? null : Number(r.moisture) }));
  }, [readings]);

  const trendPoints = useMemo(() => {
    const asc = [...readings].sort((a, b) => new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime());
    return asc.map((r) => {
      const v =
        chartMetric === "air_temperature"
          ? (r.air_temperature ?? r.temperature)
          : (r as unknown as Record<string, number | null>)[chartMetric];
      return { t: r.recorded_at, value: v == null ? null : Number(v) };
    });
  }, [readings, chartMetric]);

  const [nowMs] = useState(() => Date.now());
  const rangeFrom = moisturePoints.length ? new Date(moisturePoints[0].t).getTime() : nowMs - 86400000;
  const rangeTo = moisturePoints.length ? new Date(moisturePoints[moisturePoints.length - 1].t).getTime() : nowMs;
  const metricCfg = {
    moisture: { label: "Soil moisture", unit: "%", color: "#3d8b40", yMin: 0 as number | undefined, yMax: 100 as number | undefined },
    air_temperature: { label: "Air temperature", unit: "°C", color: "#8b5a2b", yMin: undefined as number | undefined, yMax: undefined as number | undefined },
    humidity: { label: "Humidity", unit: "%", color: "#2f80ed", yMin: 0 as number | undefined, yMax: 100 as number | undefined },
    rainfall: { label: "Rainfall", unit: " mm", color: "#2563eb", yMin: 0 as number | undefined, yMax: undefined as number | undefined },
  } as const;
  const cfg = metricCfg[chartMetric];
  const pages = Math.max(1, Math.ceil(total / limit));
  const exportHref = "/api/sensors/readings?format=csv&limit=5000";
  const hasReadings = readings.length > 0;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="card p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 className="text-xl font-black text-[var(--forest)]">Historical sensor readings</h2>
            </div>
            <a href={exportHref} className="btn-outline">
              <Download size={16} />
              Export CSV
            </a>
          </div>
        </div>

        {error && <p className="rounded-xl bg-red-50 p-4 text-sm font-semibold text-red-800">{error}</p>}
        {loading && <p className="rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">Loading historical readings...</p>}

        {!loading && !error && !hasReadings && (
          <div className="space-y-6">
            <div className="card p-6">
              <p className="text-sm text-[var(--ink)]/70">No sensor readings recorded yet. Submit a reading from Sensor Data Input to see stored history and trends.</p>
            </div>
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="card p-5 overflow-hidden">
                <div className="flex items-center justify-between gap-3 mb-3">
                  <h3 className="text-lg font-black text-[var(--forest)]">Readings summary (example)</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead><tr className="border-b border-[var(--forest)]/10 text-left text-[var(--forest)]"><th className="py-2 pr-4 font-bold">Timestamp</th><th className="py-2 pr-4 font-bold">Sensor</th><th className="py-2 pr-4 font-bold">Moisture</th><th className="py-2 pr-4 font-bold">Humidity</th></tr></thead>
                    <tbody>{[{t:nowMs-14400000,s:"SENSOR-001",m:42,h:68},{t:nowMs-10800000,s:"SENSOR-001",m:39,h:66},{t:nowMs-7200000,s:"SENSOR-002",m:45,h:70},{t:nowMs-3600000,s:"SENSOR-001",m:38,h:64},{t:nowMs,s:"SENSOR-002",m:41,h:67}].map((r,i)=>(<tr key={i} className="border-b border-[var(--forest)]/5"><td className="py-2 pr-4 whitespace-nowrap">{new Date(r.t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</td><td className="py-2 pr-4 font-medium">{r.s}</td><td className="py-2 pr-4">{r.m}%</td><td className="py-2 pr-4">{r.h}%</td></tr>))}</tbody>
                  </table>
                </div>
              </div>
              <div className="card p-5">
                <h3 className="text-lg font-black text-[var(--forest)]">Soil moisture trend (example)</h3>
                <div className="mt-4">
                  <TrendChart
                    points={[{t:new Date(nowMs-14400000).toISOString(),value:42},{t:new Date(nowMs-10800000).toISOString(),value:39},{t:new Date(nowMs-7200000).toISOString(),value:45},{t:new Date(nowMs-3600000).toISOString(),value:38},{t:new Date(nowMs).toISOString(),value:41}]}
                    from={nowMs-14400000}
                    to={nowMs}
                    unit="%"
                    label="Soil moisture"
                    color="#3d8b40"
                    yMin={0}
                    yMax={100}
                    emptyText="No soil moisture readings available to plot this chart."
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {!loading && hasReadings && (
          <>
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="card p-5 overflow-hidden">
                <div className="flex items-center justify-between gap-3 mb-3">
                  <h3 className="text-lg font-black text-[var(--forest)]">Readings summary</h3>
                  <div className="text-sm text-[var(--ink)]/70">Latest first · {total} total</div>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead>
                      <tr className="border-b border-[var(--forest)]/10 text-left text-[var(--forest)]">
                        <th className="py-2 pr-4 font-bold">Timestamp</th>
                        <th className="py-2 pr-4 font-bold">Sensor</th>
                        <th className="py-2 pr-4 font-bold">Moisture</th>
                        <th className="py-2 pr-4 font-bold">Humidity</th>
                      </tr>
                    </thead>
                    <tbody>
                      {readings.slice(0, 10).map((r) => (
                        <tr key={`${r.id}-${r.recorded_at}`} className="border-b border-[var(--forest)]/5">
                          <td className="py-2 pr-4 whitespace-nowrap">
                            {new Date(r.recorded_at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                          </td>
                          <td className="py-2 pr-4 font-medium">{r.sensor_id || "–"}</td>
                          <td className="py-2 pr-4">{r.moisture == null ? "–" : `${r.moisture}%`}</td>
                          <td className="py-2 pr-4">{r.humidity == null ? "–" : `${r.humidity}%`}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {pages > 1 && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <div>
                      Page {page} of {pages}
                    </div>
                    <div className="flex gap-2">
                      <button className="btn-outline min-h-10 px-3 py-2" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                        Previous
                      </button>
                      <button className="btn-outline min-h-10 px-3 py-2" disabled={page >= pages} onClick={() => setPage((p) => Math.min(pages, p + 1))}>
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="card p-5">
                <h3 className="text-lg font-black text-[var(--forest)]">Soil moisture trend</h3>
                <div className="mt-4">
                  <TrendChart
                    points={moisturePoints}
                    from={rangeFrom}
                    to={rangeTo}
                    unit="%"
                    label="Soil moisture"
                    color="#3d8b40"
                    yMin={0}
                    yMax={100}
                    dateOnly={rangeTo - rangeFrom > 2 * 86400000}
                    emptyText="No soil moisture readings available to plot this chart."
                  />
                </div>
              </div>
            </div>

            <div className="card p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-lg font-black text-[var(--forest)]">Sensor metric trends</h3>
                <select
                  className="field max-w-xs"
                  value={chartMetric}
                  onChange={(e) => setChartMetric(e.target.value as "moisture" | "air_temperature" | "humidity" | "rainfall")}
                >
                  <option value="air_temperature">Temperature (°C)</option>
                  <option value="humidity">Humidity (%)</option>
                  <option value="rainfall">Rainfall (mm)</option>
                  <option value="moisture">Soil moisture (%)</option>
                </select>
              </div>
              <div className="mt-4">
                <TrendChart
                  points={trendPoints}
                  from={rangeFrom}
                  to={rangeTo}
                  unit={cfg.unit}
                  label={cfg.label}
                  color={cfg.color}
                  yMin={cfg.yMin}
                  yMax={cfg.yMax}
                  dateOnly={rangeTo - rangeFrom > 2 * 86400000}
                  emptyText="No readings available to plot this chart."
                />
              </div>
            </div>

            <div className="card p-5 overflow-hidden">
              <div className="flex items-center justify-between gap-3 mb-3">
                <h3 className="text-lg font-black text-[var(--forest)]">Detailed readings</h3>
                <div className="text-sm text-[var(--ink)]/70">Stored records</div>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="border-b border-[var(--forest)]/10 text-left text-[var(--forest)]">
                      <th className="py-2 pr-3 font-bold">Timestamp</th>
                      <th className="py-2 pr-3 font-bold">Sensor ID</th>
                      <th className="py-2 pr-3 font-bold">Farm</th>
                      <th className="py-2 pr-3 font-bold">Soil Moisture</th>
                      <th className="py-2 pr-3 font-bold">Soil Temp</th>
                      <th className="py-2 pr-3 font-bold">Air Temp</th>
                      <th className="py-2 pr-3 font-bold">Humidity</th>
                      <th className="py-2 pr-3 font-bold">Rainfall</th>
                      <th className="py-2 pr-3 font-bold">Water Level</th>
                      <th className="py-2 pr-3 font-bold">Data Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {readings.map((r) => {
                      const air = r.air_temperature ?? r.temperature;
                      return (
                        <tr key={`d-${r.id}-${r.recorded_at}`} className="border-b border-[var(--forest)]/5 align-top">
                          <td className="py-2 pr-3 whitespace-nowrap">{new Date(r.recorded_at).toLocaleString()}</td>
                          <td className="py-2 pr-3 font-medium">{r.sensor_id || "–"}</td>
                          <td className="py-2 pr-3">{farmName}</td>
                          <td className="py-2 pr-3">{r.moisture == null ? "–" : `${r.moisture}%`}</td>
                          <td className="py-2 pr-3">{r.soil_temperature == null ? "–" : `${r.soil_temperature}°C`}</td>
                          <td className="py-2 pr-3">{air == null ? "–" : `${air}°C`}</td>
                          <td className="py-2 pr-3">{r.humidity == null ? "–" : `${r.humidity}%`}</td>
                          <td className="py-2 pr-3">{r.rainfall == null ? "–" : `${r.rainfall} mm`}</td>
                          <td className="py-2 pr-3">{r.water_level == null ? "–" : `${r.water_level}%`}</td>
                          <td className="py-2 pr-3">{r.source || "–"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
