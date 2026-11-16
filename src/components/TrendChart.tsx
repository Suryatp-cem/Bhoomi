"use client";
import { useMemo } from "react";

export interface TrendPoint { t: string; value: number | null }

interface Props {
  points: TrendPoint[];
  /** Start and end of the time window shown on the x axis. */
  from: number;
  to: number;
  unit: string;
  label: string;
  color: string;
  /** Fixed y range, for example 0 to 100 for percentages. When omitted it is taken from the data. */
  yMin?: number;
  yMax?: number;
  band?: { min: number; max: number; label: string } | null;
  dateOnly?: boolean;
  emptyText: string;
}

const W = 640, H = 230, ML = 44, MR = 12, MT = 12, MB = 28;

function niceRange(min: number, max: number): [number, number] {
  if (min === max) return [min - 1, max + 1];
  const pad = (max - min) * 0.15;
  return [Math.floor(min - pad), Math.ceil(max + pad)];
}

export function TrendChart({ points, from, to, unit, label, color, yMin, yMax, band, dateOnly, emptyText }: Props) {
  const data = useMemo(
    () => points.filter((p): p is { t: string; value: number } => p.value !== null).map((p) => ({ x: new Date(p.t).getTime(), y: p.value })),
    [points],
  );

  if (data.length === 0) {
    return <p className="rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">{emptyText}</p>;
  }

  const [lo, hi] =
    yMin !== undefined && yMax !== undefined ? [yMin, yMax] : niceRange(Math.min(...data.map((d) => d.y)), Math.max(...data.map((d) => d.y)));
  const px = (x: number) => ML + ((x - from) / Math.max(1, to - from)) * (W - ML - MR);
  const py = (y: number) => MT + (1 - (y - lo) / Math.max(1e-9, hi - lo)) * (H - MT - MB);

  const yTicks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4);
  const xTicks = Array.from({ length: 4 }, (_, i) => from + ((to - from) * i) / 3);
  const fmtX = (ms: number) =>
    dateOnly
      ? new Date(ms).toLocaleDateString([], { day: "numeric", month: "short" })
      : new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const path = data.map((d, i) => `${i === 0 ? "M" : "L"}${px(d.x).toFixed(1)} ${py(d.y).toFixed(1)}`).join(" ");
  const last = data[data.length - 1];

  return (
    <div className="overflow-x-auto">
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" style={{ minWidth: 520 }} role="img" aria-label={`${label}: ${data.length} points`}>
      {band && (
        <g>
          <rect x={ML} y={py(Math.min(hi, band.max))} width={W - ML - MR} height={Math.max(0, py(Math.max(lo, band.min)) - py(Math.min(hi, band.max)))} fill="#3d8b40" opacity="0.12" />
          <text x={W - MR - 4} y={py(Math.min(hi, band.max)) + 12} textAnchor="end" fontSize="11" fill="#1f4d2b">{band.label} {band.min}–{band.max}{unit}</text>
        </g>
      )}
      {yTicks.map((v) => (
        <g key={v}>
          <line x1={ML} x2={W - MR} y1={py(v)} y2={py(v)} stroke="#14261a" strokeOpacity="0.08" />
          <text x={ML - 6} y={py(v) + 4} textAnchor="end" fontSize="11" fill="#14261a" fillOpacity="0.7">{Math.round(v * 10) / 10}</text>
        </g>
      ))}
      {xTicks.map((x, i) => (
        <text key={x} x={px(x)} y={H - 8} textAnchor={i === 0 ? "start" : i === xTicks.length - 1 ? "end" : "middle"} fontSize="11" fill="#14261a" fillOpacity="0.7">{fmtX(x)}</text>
      ))}
      <path d={path} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {data.length <= 80 && data.map((d) => (
        <circle key={d.x} cx={px(d.x)} cy={py(d.y)} r="3" fill={color}>
          <title>{`${new Date(d.x).toLocaleString()}: ${Math.round(d.y * 10) / 10}${unit}`}</title>
        </circle>
      ))}
      <circle cx={px(last.x)} cy={py(last.y)} r="5" fill={color} stroke="#fff" strokeWidth="2" />
    </svg>
    </div>
  );
}
