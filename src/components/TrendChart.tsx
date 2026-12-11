"use client";
import { useId, useMemo, useState } from "react";
import {
  buildNonOverlappingXTicks,
  computeNumericDomain,
  formatTickNumber,
  normalizeTimeDomain,
} from "@/lib/chartUtils";

export interface TrendPoint {
  t: string;
  value: number | null;
}

interface Props {
  points: TrendPoint[];
  from: number;
  to: number;
  unit: string;
  label: string;
  color: string;
  yMin?: number;
  yMax?: number;
  band?: { min: number; max: number; label: string } | null;
  dateOnly?: boolean;
  emptyText: string;
}

const W = 680;
const H = 250;
const ML = 56;
const MR = 20;
const MT = 18;
const MB = 34;

export function TrendChart({
  points,
  from,
  to,
  unit,
  label,
  color,
  yMin,
  yMax,
  band,
  dateOnly = false,
  emptyText,
}: Props) {
  const uid = useId().replace(/:/g, "");
  const gradId = `trend-grad-${uid}`;
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const data = useMemo(
    () =>
      points
        .filter((p): p is { t: string; value: number } => p.value !== null && Number.isFinite(Number(p.value)))
        .map((p) => ({ x: new Date(p.t).getTime(), y: Number(p.value) }))
        .filter((d) => Number.isFinite(d.x))
        .sort((a, b) => a.x - b.x),
    [points],
  );

  if (data.length === 0) {
    return (
      <p className="rounded-md bg-[var(--obsidian-card-hi)] p-4 text-sm font-semibold text-[var(--text-secondary)] border border-[var(--obsidian-border)]">
        {emptyText}
      </p>
    );
  }

  const { from: safeFrom, to: safeTo } = normalizeTimeDomain(
    from,
    to,
    data.map((d) => d.x),
    dateOnly,
  );
  const { lo, hi, ticks: yTicks } = computeNumericDomain(
    data.map((d) => d.y),
    yMin,
    yMax,
  );

  const plotW = W - ML - MR;
  const plotH = H - MT - MB;
  const px = (x: number) => ML + ((x - safeFrom) / Math.max(1, safeTo - safeFrom)) * plotW;
  const py = (y: number) => MT + (1 - (y - lo) / Math.max(1e-9, hi - lo)) * plotH;

  const xTicks = buildNonOverlappingXTicks(safeFrom, safeTo, dateOnly, px, 110);
  const linePath = data
    .map((d, i) => `${i === 0 ? "M" : "L"}${px(d.x).toFixed(1)} ${py(d.y).toFixed(1)}`)
    .join(" ");
  const baselineY = (MT + plotH).toFixed(1);
  const areaPath =
    data.length >= 2
      ? `${linePath} L${px(data[data.length - 1].x).toFixed(1)} ${baselineY} L${px(data[0].x).toFixed(1)} ${baselineY} Z`
      : "";

  const last = data[data.length - 1];
  const active = hoveredIdx !== null && data[hoveredIdx] ? data[hoveredIdx] : last;
  const unitSuffix = unit ? (unit.startsWith(" ") || unit === "%" || unit.startsWith("°") ? unit : ` ${unit}`) : "";

  const bandTop = band ? py(Math.min(hi, band.max)) : 0;
  const bandBottom = band ? py(Math.max(lo, band.min)) : 0;
  const bandHeight = band ? Math.max(0, bandBottom - bandTop) : 0;

  return (
    <div className="space-y-2">
      {/* Header / Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
            style={{ backgroundColor: color }}
            aria-hidden="true"
          />
          <span className="font-bold text-[var(--text-primary)]">{label}</span>
          <span className="rounded-md bg-[var(--obsidian-card-hi)] px-2 py-0.5 font-semibold text-[var(--text-primary)] border border-[var(--obsidian-border)]">
            {hoveredIdx !== null ? "Point" : "Latest"}: {formatTickNumber(active.y)}
            {unitSuffix}
          </span>
          <span className="text-[var(--text-secondary)]/70">
            {new Date(active.x).toLocaleString([], {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {band && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--sage)]/20 px-2.5 py-0.5 font-semibold text-[var(--sage)] border border-[var(--sage)]/40">
              <span className="inline-block h-2 w-2 rounded-sm bg-[var(--sage)]/40" />
              {band.label}: {band.min}–{band.max}
              {unitSuffix}
            </span>
          )}
          <span className="text-[var(--text-secondary)]/60">
            {data.length} {data.length === 1 ? "reading" : "readings"}
          </span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full min-w-[320px]"
          role="img"
          aria-label={`${label}: ${data.length} points`}
          onMouseLeave={() => setHoveredIdx(null)}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.20" />
              <stop offset="100%" stopColor={color} stopOpacity="0.00" />
            </linearGradient>
          </defs>

          {/* Optional target moisture/parameter band */}
          {band && bandHeight > 0 && (
            <rect
              x={ML}
              y={bandTop}
              width={plotW}
              height={bandHeight}
              fill="var(--sage)"
              opacity="0.12"
            />
          )}

          {/* Y gridlines & labels */}
          {yTicks.map((v, i) => {
            const yPos = py(v);
            return (
              <g key={`y-${i}`}>
                <line
                  x1={ML}
                  x2={W - MR}
                  y1={yPos}
                  y2={yPos}
                  stroke="var(--obsidian-border)"
                  strokeOpacity={i === 0 ? "0.30" : "0.10"}
                  strokeDasharray={i === 0 ? undefined : "2 2"}
                />
                <text
                  x={ML - 8}
                  y={yPos + 4}
                  textAnchor="end"
                  fontSize="10"
                  fill="var(--text-secondary)"
                  fillOpacity="0.75"
                >
                  {formatTickNumber(v)}
                </text>
              </g>
            );
          })}

          {/* Left Y-axis spine */}
          <line
            x1={ML}
            x2={ML}
            y1={MT}
            y2={MT + plotH}
            stroke="var(--obsidian-border)"
            strokeOpacity="0.30"
          />

          {/* X-axis ticks & non-overlapping labels */}
          {xTicks.map((xt, i) => (
            <g key={`x-${i}`}>
              <line
                x1={xt.x}
                x2={xt.x}
                y1={MT + plotH}
                y2={MT + plotH + 4}
                stroke="var(--obsidian-border)"
                strokeOpacity="0.30"
              />
              <text
                x={xt.x}
                y={H - 10}
                textAnchor={xt.anchor}
                fontSize="10"
                fill="var(--text-secondary)"
                fillOpacity="0.75"
              >
                {xt.label}
              </text>
            </g>
          ))}

          {/* Area & Line */}
          {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
          {data.length >= 1 && (
            <path
              d={linePath}
              fill="none"
              stroke={color}
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}
          {data.length === 1 && (
            <path
              d={`M${ML} ${py(data[0].y).toFixed(1)} L${W - MR} ${py(data[0].y).toFixed(1)}`}
              fill="none"
              stroke={color}
              strokeWidth="2"
              strokeDasharray="6 4"
              strokeLinecap="round"
              opacity="0.45"
            />
          )}

          {/* Data Points */}
          {data.length <= 80 &&
            data.map((d, i) => {
              const cx = px(d.x);
              const cy = py(d.y);
              const isHovered = hoveredIdx === i;
              const isSingle = data.length === 1;
              return (
                <g
                  key={`pt-${i}-${d.x}`}
                  onMouseEnter={() => setHoveredIdx(i)}
                  className="cursor-pointer"
                >
                  <circle cx={cx} cy={cy} r={isSingle ? 14 : 10} fill="transparent" />
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isHovered ? "6.5" : isSingle ? "4.5" : "3.5"}
                    fill={color}
                    stroke="#fff"
                    strokeWidth={isHovered ? "2" : isSingle ? "2" : "1.2"}
                  >
                    <title>{`${new Date(d.x).toLocaleString()}: ${formatTickNumber(d.y)}${unitSuffix}`}</title>
                  </circle>
                </g>
              );
            })}

          {/* Highlight latest point */}
          <circle
            cx={px(last.x)}
            cy={py(last.y)}
            r="5.5"
            fill={color}
            stroke="#fff"
            strokeWidth="2"
            pointerEvents="none"
          />
        </svg>
      </div>
    </div>
  );
}
