"use client";

import { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Droplets } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export interface ScheduleWaterPoint {
  scheduled_date?: string | null;
  water_litres?: number | null;
  status?: string | null;
}

const COPY = {
  en: {
    title: "Weekly Water Usage Trend",
    subtitle: "Last 7 days (Completed vs Scheduled vs Missed litres)",
    completed: "Completed (L)",
    scheduled: "Planned (L)",
    missed: "Missed (L)",
    totalDone: "Watered (7d)",
    totalPlanned: "Planned (7d)",
    totalMissed: "Missed (7d)",
    empty: "No irrigation schedule entries in the last 7 days yet.",
  },
  hi: {
    title: "साप्ताहिक पानी उपयोग ट्रेंड",
    subtitle: "पिछले 7 दिन (पूर्ण, निर्धारित और छूटा हुआ पानी लीटर में)",
    completed: "पूर्ण (ली.)",
    scheduled: "निर्धारित (ली.)",
    missed: "छूटा (ली.)",
    totalDone: "दिया गया (7 दिन)",
    totalPlanned: "निर्धारित (7 दिन)",
    totalMissed: "छूटा (7 दिन)",
    empty: "पिछले 7 दिनों का कोई सिंचाई शेड्यूल उपलब्ध नहीं है।",
  },
  kn: {
    title: "ವಾರದ ನೀರಿನ ಬಳಕೆ ಪ್ರವೃತ್ತಿ",
    subtitle: "ಕಳೆದ 7 ದಿನಗಳು (ಪೂರ್ಣಗೊಂಡ, ನಿಗದಿತ ಮತ್ತು ತಪ್ಪಿದ ಲೀಟರ್)",
    completed: "ಪೂರ್ಣ (ಲೀ.)",
    scheduled: "ನಿಗದಿತ (ಲೀ.)",
    missed: "ತಪ್ಪಿದ (ಲೀ.)",
    totalDone: "ನೀರಾವರಿ ಮಾಡಿದ (7ದಿನ)",
    totalPlanned: "ನಿಗದಿತ (7ದಿನ)",
    totalMissed: "ತಪ್ಪಿದ (7ದಿನ)",
    empty: "ಕಳೆದ 7 ದಿನಗಳಲ್ಲಿ ಯಾವುದೇ ನೀರಾವರಿ ವೇಳಾಪಟ್ಟಿ ಇಲ್ಲ.",
  },
} as const;

function localYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function buildWeeklyWaterSeries(items: ScheduleWaterPoint[], referenceDate = new Date()) {
  const days: Array<{
    date: string;
    label: string;
    completed: number;
    scheduled: number;
    missed: number;
  }> = [];

  const byDate = new Map<string, { completed: number; scheduled: number; missed: number }>();
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(referenceDate);
    d.setDate(d.getDate() - i);
    const iso = localYmd(d);
    const shortLabel = d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric" });
    byDate.set(iso, { completed: 0, scheduled: 0, missed: 0 });
    days.push({ date: iso, label: shortLabel, completed: 0, scheduled: 0, missed: 0 });
  }

  for (const row of items) {
    const st = String(row.status || "").toLowerCase();
    if (st === "rescheduled" || st === "cancelled") continue;
    const dateKey = String(row.scheduled_date || "").slice(0, 10);
    const bucket = byDate.get(dateKey);
    if (!bucket) continue;
    const litres = Math.max(0, Math.round(Number(row.water_litres) || 0));
    if (st === "completed") bucket.completed += litres;
    else if (st === "missed" || st === "not_done" || st === "overdue" || st === "skipped") bucket.missed += litres;
    else bucket.scheduled += litres;
  }

  return days.map((d) => ({
    ...d,
    ...(byDate.get(d.date) ?? { completed: 0, scheduled: 0, missed: 0 }),
  }));
}

export function WaterUsageRecharts({
  items,
  loading = false,
}: {
  items: ScheduleWaterPoint[];
  loading?: boolean;
}) {
  const { lang } = useI18n();
  const c = COPY[lang] ?? COPY.en;

  const series = useMemo(() => buildWeeklyWaterSeries(items), [items]);
  const totals = useMemo(
    () =>
      series.reduce(
        (acc, d) => ({
          completed: acc.completed + d.completed,
          scheduled: acc.scheduled + d.scheduled,
          missed: acc.missed + d.missed,
        }),
        { completed: 0, scheduled: 0, missed: 0 }
      ),
    [series]
  );
  const hasAnyData = totals.completed + totals.scheduled + totals.missed > 0;

  return (
    <section className="card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Droplets className="h-5 w-5 text-[var(--forest)]" />
          <div>
            <h3 className="text-lg font-black text-[var(--forest)]">{c.title}</h3>
            <p className="text-xs text-[var(--ink)]/65">{c.subtitle}</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 sm:gap-3 text-center">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
          <div className="text-[11px] font-bold text-emerald-800">{c.totalDone}</div>
          <div className="mt-1 text-lg font-black text-emerald-900">
            {totals.completed.toLocaleString("en-IN")} L
          </div>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
          <div className="text-[11px] font-bold text-amber-800">{c.totalPlanned}</div>
          <div className="mt-1 text-lg font-black text-amber-900">
            {totals.scheduled.toLocaleString("en-IN")} L
          </div>
        </div>
        <div className="rounded-xl border border-red-200 bg-red-50 p-3">
          <div className="text-[11px] font-bold text-red-800">{c.totalMissed}</div>
          <div className="mt-1 text-lg font-black text-red-900">
            {totals.missed.toLocaleString("en-IN")} L
          </div>
        </div>
      </div>

      {loading ? (
        <div className="h-56 animate-pulse rounded-xl bg-[var(--cream)]" />
      ) : !hasAnyData ? (
        <div className="rounded-xl border border-dashed border-[var(--forest)]/20 bg-[var(--cream)]/50 p-6 text-center text-sm text-[var(--ink)]/70">
          {c.empty}
        </div>
      ) : (
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#374151" }} />
              <YAxis tick={{ fontSize: 11, fill: "#374151" }} width={52} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="completed" name={c.completed} fill="#15803d" radius={[4, 4, 0, 0]} />
              <Bar dataKey="scheduled" name={c.scheduled} fill="#d97706" radius={[4, 4, 0, 0]} />
              <Bar dataKey="missed" name={c.missed} fill="#dc2626" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
