"use client";
import { useState } from "react";
import { computeNumericDomain, formatTickNumber } from "@/lib/chartUtils";

export interface WateringSlotItem {
  id?: number;
  scheduled_date: string;
  scheduled_time: string;
  end_time: string;
  duration_minutes: number;
  water_quantity_litres: number;
  crop_name?: string | null;
  irrigation_method?: string | null;
  status: string;
}

const W = 720;
const H = 260;
const ML = 62;
const MR = 24;
const MT = 30;
const MB = 40;

function parseMinutes(hhmm: string): number {
  const parts = String(hhmm || "00:00").split(":");
  const h = Number(parts[0]);
  const m = Number(parts[1] || 0);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return Math.max(0, Math.min(1440, h * 60 + m));
}

function statusFill(status: string): string {
  if (status === "completed") return "#15803d";
  if (status === "not_done" || status === "skipped" || status === "overdue") return "#dc2626";
  return "#1f4d2b";
}

export function WateringPlanChart({ slots }: { slots: WateringSlotItem[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!slots.length) return null;

  const { hi, ticks } = computeNumericDomain(
    slots.map((s) => Number(s.water_quantity_litres) || 0),
    0,
  );
  const plotW = W - ML - MR;
  const plotH = H - MT - MB;
  const px = (min: number) => ML + (Math.max(0, Math.min(1440, min)) / 1440) * plotW;
  const py = (litres: number) => MT + (1 - Math.max(0, litres) / Math.max(1, hi)) * plotH;

  const xHours = [0, 4, 8, 12, 16, 20, 24];

  // Prepare bar geometry ordered left-to-right to avoid label collisions
  const rawBars = slots.map((slot, idx) => {
    const startMin = parseMinutes(slot.scheduled_time);
    const rawEnd = parseMinutes(slot.end_time);
    const spanMin = Math.max(rawEnd - startMin, Number(slot.duration_minutes) || 0, 20);
    const idealW = (spanMin / 1440) * plotW;
    const barW = Math.max(24, Math.min(76, idealW));
    const centerDesired = px(startMin + spanMin / 2);
    const barX = Math.max(ML + 2, Math.min(W - MR - barW - 2, centerDesired - barW / 2));
    const valL = Math.max(0, Number(slot.water_quantity_litres) || 0);
    const topY = py(valL);
    const barH = Math.max(8, MT + plotH - topY);
    return {
      idx,
      slot,
      barX,
      barW,
      centerX: barX + barW / 2,
      topY,
      barH,
      valL,
    };
  });

  const sortedBars = [...rawBars].sort((a, b) => a.centerX - b.centerX);
  let lastLabelRight = -Infinity;
  const placedLabels = new Map<number, { tier: 0 | 1; showTime: boolean }>();
  let lastTimeRight = -Infinity;

  for (const b of sortedBars) {
    const volText = `${Math.round(b.valL).toLocaleString("en-IN")} L`;
    const estW = volText.length * 6.5 + 8;
    const collidesVol = b.centerX - estW / 2 < lastLabelRight + 6;
    const tier: 0 | 1 = collidesVol ? 1 : 0;
    lastLabelRight = Math.max(lastLabelRight, b.centerX + estW / 2);

    const timeW = 36;
    const showTime = b.centerX - timeW / 2 > lastTimeRight + 8;
    if (showTime) lastTimeRight = b.centerX + timeW / 2;
    placedLabels.set(b.idx, { tier, showTime });
  }

  const activeBar = hoveredIdx !== null ? rawBars[hoveredIdx] : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]/75">
            <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#1f4d2b]" /> Scheduled
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]/75">
            <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#15803d]" /> Completed
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]/75">
            <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#dc2626]" /> Not Done / Missed
          </span>
        </div>
        {activeBar && (
          <div className="rounded-md bg-[var(--cream)] px-2.5 py-0.5 font-semibold text-[var(--forest)]">
            {activeBar.slot.scheduled_time}–{activeBar.slot.end_time} ·{" "}
            {Math.round(activeBar.valL).toLocaleString("en-IN")} L ·{" "}
            {activeBar.slot.duration_minutes} min ({activeBar.slot.status})
          </div>
        )}
      </div>

      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full min-w-[360px]"
          role="img"
          aria-label={`24-Hour Watering Plan with ${slots.length} sessions`}
          onMouseLeave={() => setHoveredIdx(null)}
        >
          {/* Y-axis gridlines & labels */}
          {ticks.map((v, i) => {
            const y = py(v);
            return (
              <g key={`wy-${i}`}>
                <line
                  x1={ML}
                  x2={W - MR}
                  y1={y}
                  y2={y}
                  stroke="#14261a"
                  strokeOpacity={i === 0 ? "0.24" : "0.09"}
                  strokeDasharray={i === 0 ? undefined : "3 3"}
                />
                <text
                  x={ML - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="#14261a"
                  fillOpacity="0.7"
                >
                  {formatTickNumber(v)} L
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
            stroke="#14261a"
            strokeOpacity="0.22"
          />

          {/* 24-hour X-axis ticks */}
          {xHours.map((hr, i) => {
            const x = px(hr * 60);
            const label = `${String(hr).padStart(2, "0")}:00`;
            return (
              <g key={`wh-${hr}`}>
                <line
                  x1={x}
                  x2={x}
                  y1={MT}
                  y2={MT + plotH + 4}
                  stroke="#14261a"
                  strokeOpacity="0.06"
                />
                <text
                  x={x}
                  y={H - 8}
                  textAnchor={i === 0 ? "start" : i === xHours.length - 1 ? "end" : "middle"}
                  fontSize="11"
                  fill="#14261a"
                  fillOpacity="0.65"
                >
                  {label}
                </text>
              </g>
            );
          })}

          {/* Session bars */}
          {rawBars.map((b) => {
            const meta = placedLabels.get(b.idx) ?? { tier: 0, showTime: true };
            const isHovered = hoveredIdx === b.idx;
            const fill = statusFill(b.slot.status);
            const labelY = Math.max(12, b.topY - (meta.tier === 1 ? 18 : 6));
            return (
              <g
                key={`slot-bar-${b.idx}-${b.slot.scheduled_time}`}
                onMouseEnter={() => setHoveredIdx(b.idx)}
                className="cursor-pointer"
              >
                <rect
                  x={b.barX}
                  y={b.topY}
                  width={b.barW}
                  height={b.barH}
                  rx="5"
                  fill={fill}
                  fillOpacity={isHovered ? "1" : "0.86"}
                  stroke={isHovered ? "#14261a" : "none"}
                  strokeWidth={isHovered ? "1.5" : "0"}
                >
                  <title>{`${b.slot.scheduled_date} ${b.slot.scheduled_time}–${b.slot.end_time} | ${Math.round(b.valL).toLocaleString("en-IN")} L | ${b.slot.duration_minutes} min | ${b.slot.status}`}</title>
                </rect>
                <text
                  x={b.centerX}
                  y={labelY}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="700"
                  fill="#1f4d2b"
                >
                  {Math.round(b.valL).toLocaleString("en-IN")}L
                </text>
                {meta.showTime && (
                  <text
                    x={b.centerX}
                    y={MT + plotH + 14}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="600"
                    fill="#1f4d2b"
                  >
                    {b.slot.scheduled_time}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
