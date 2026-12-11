"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  Droplets,
  Leaf,
  RefreshCw,
  Sprout,
  XCircle,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { FieldReportActions } from "@/components/FieldReportActions";
import { SarvamSpeakButton } from "@/components/SarvamVoiceControls";
import { WaterUsageRecharts } from "@/components/WaterUsageRecharts";
import { useI18n } from "@/lib/i18n";

type FarmRecord = {
  id: number;
  farm_name?: string | null;
  crop_name?: string | null;
  growth_stage?: string | null;
  location?: string | null;
};

type FieldSummary = {
  farmId: number;
  farmName: string;
  cropName: string;
  level: "low" | "ok" | "high" | "unknown";
  moisture: number | null;
  idealMin: number;
  idealMax: number;
};

type ScheduleSlot = {
  id: number;
  farm_record_id?: number | null;
  crop_name?: string | null;
  scheduled_date?: string | null;
  scheduled_time?: string | null;
  end_time?: string | null;
  duration_minutes?: number | null;
  water_litres?: number | null;
  flow_rate_lpm?: number | null;
  irrigation_method?: string | null;
  status?: string | null;
};

function localYmd(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const COPY = {
  en: {
    pageTitle: "Today's Schedule & Field Status",
    heroTitle: "My Fields at a Glance",
    heroSub: "Large colour-coded cards for quick checking. Tap Listen to hear your status.",
    todayTitle: "Today's Watering Schedule",
    todaySub: "Completed sessions move to Weekly History. Active & upcoming scheduled sessions appear here.",
    noToday: "No active or upcoming irrigation sessions scheduled.",
    completedTodayNote: "completed today (moved to history)",
    goPredict: "Run Prediction & Schedule",
    alertsBtn: "Alert Settings",
    refresh: "Refresh",
    markDone: "Done",
    markMissed: "Missed",
    statusRed: "DRY — Water Now",
    statusYellow: "EXCESS — Hold Water",
    statusGreen: "GOOD — Healthy",
    statusUnknown: "NO SENSOR DATA",
    moisture: "Soil Moisture",
    ideal: "Ideal",
    mins: "min",
    litres: "L",
    doneTag: "Completed",
    missedTag: "Missed",
    overdueTag: "Overdue",
    skippedTag: "Skipped",
    pendingTag: "Pending",
    historyTitle: "Weekly Irrigation History",
  },
  hi: {
    pageTitle: "आज का शेड्यूल और खेत की स्थिति",
    heroTitle: "मेरे खेतों की स्थिति",
    heroSub: "आसान रंग-कोड कार्ड। सुनने के लिए 'सुनें' दबाएँ।",
    todayTitle: "आज का सिंचाई शेड्यूल",
    todaySub: "पूर्ण सत्र इतिहास में चले जाते हैं। सक्रिय और आगामी निर्धारित सत्र यहाँ दिखते हैं।",
    noToday: "कोई सक्रिय या आगामी सिंचाई सत्र निर्धारित नहीं है।",
    completedTodayNote: "आज पूर्ण (इतिहास में सुरक्षित)",
    goPredict: "पूर्वानुमान और शेड्यूल बनाएँ",
    alertsBtn: "अलर्ट सेटिंग्स",
    refresh: "ताज़ा करें",
    markDone: "पूर्ण",
    markMissed: "छूटा",
    statusRed: "सूखा — अभी पानी दें",
    statusYellow: "अधिक नमी — पानी रोकें",
    statusGreen: "अच्छा — स्वस्थ",
    statusUnknown: "सेंसर डेटा नहीं",
    moisture: "मिट्टी की नमी",
    ideal: "आदर्श",
    mins: "मिनट",
    litres: "ली.",
    doneTag: "पूर्ण",
    missedTag: "छूटा",
    overdueTag: "समय बीत गया",
    skippedTag: "छोड़ा गया",
    pendingTag: "बाकी",
    historyTitle: "साप्ताहिक सिंचाई इतिहास",
  },
  kn: {
    pageTitle: "ಇಂದಿನ ವೇಳಾಪಟ್ಟಿ ಮತ್ತು ಕ್ಷೇತ್ರದ ಸ್ಥಿತಿ",
    heroTitle: "ನನ್ನ ಕ್ಷೇತ್ರಗಳ ಸ್ಥಿತಿ",
    heroSub: "ಸುಲಭ ಬಣ್ಣದ ಕಾರ್ಡ್‌ಗಳು. ಕೇಳಲು 'ಕೇಳಿ' ಒತ್ತಿರಿ.",
    todayTitle: "ಇಂದಿನ ನೀರಾವರಿ ವೇಳಾಪಟ್ಟಿ",
    todaySub: "ಪೂರ್ಣಗೊಂಡ ಸೆಷನ್‌ಗಳು ಇತಿಹಾಸಕ್ಕೆ ಸೇರುತ್ತವೆ. ಸಕ್ರಿಯ ಮತ್ತು ಮುಂಬರುವ ವೇಳಾಪಟ್ಟಿಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.",
    noToday: "ಯಾವುದೇ ಸಕ್ರಿಯ ಅಥವಾ ಮುಂಬರುವ ನೀರಾವರಿ ವೇಳಾಪಟ್ಟಿ ಇಲ್ಲ.",
    completedTodayNote: "ಇಂದು ಪೂರ್ಣಗೊಂಡಿದೆ (ಇತಿಹಾಸಕ್ಕೆ ಸೇರಿಸಲಾಗಿದೆ)",
    goPredict: "ಮುನ್ಸೂಚನೆ ಮತ್ತು ವೇಳಾಪಟ್ಟಿ",
    alertsBtn: "ಎಚ್ಚರಿಕೆ ಸೆಟ್ಟಿಂಗ್‌ಗಳು",
    refresh: "ರಿಫ್ರೆಶ್",
    markDone: "ಮುಗಿದಿದೆ",
    markMissed: "ತಪ್ಪಿದೆ",
    statusRed: "ಒಣಗಿದೆ — ಈಗ ನೀರು ಹಾಕಿ",
    statusYellow: "ಹೆಚ್ಚು ತೇವ — ನೀರು ನಿಲ್ಲಿಸಿ",
    statusGreen: "ಉತ್ತಮ — ಆರೋಗ್ಯಕರ",
    statusUnknown: "ಸೆನ್ಸರ್ ಡೇಟಾ ಇಲ್ಲ",
    moisture: "ಮಣ್ಣಿನ ತೇವಾಂಶ",
    ideal: "ಸೂಕ್ತ",
    mins: "ನಿಮಿಷ",
    litres: "ಲೀ.",
    doneTag: "ಪೂರ್ಣ",
    missedTag: "ತಪ್ಪಿದೆ",
    overdueTag: "ಸಮಯ ಮೀರಿದೆ",
    skippedTag: "ಬಿಡಲಾಗಿದೆ",
    pendingTag: "ಬಾಕಿ",
    historyTitle: "ವಾರದ ನೀರಾವರಿ ಇತಿಹಾಸ",
  },
} as const;

function fieldCardClasses(level: FieldSummary["level"]) {
  if (level === "low") return "border-red-300 bg-red-50 text-red-950";
  if (level === "high") return "border-amber-300 bg-amber-50 text-amber-950";
  if (level === "ok") return "border-emerald-300 bg-emerald-50 text-emerald-950";
  return "border-gray-200 bg-white text-gray-900";
}

function fieldPillClasses(level: FieldSummary["level"]) {
  if (level === "low") return "bg-red-600 text-white";
  if (level === "high") return "bg-amber-500 text-white";
  if (level === "ok") return "bg-emerald-600 text-white";
  return "bg-gray-500 text-white";
}

export default function TodaySchedulePage() {
  return (
    <SessionGuard>
      <TodayScheduleInner />
    </SessionGuard>
  );
}

function TodayScheduleInner() {
  const { lang } = useI18n();
  const c = COPY[lang] ?? COPY.en;

  const [fields, setFields] = useState<FieldSummary[]>([]);
  const [farmNameMap, setFarmNameMap] = useState<Record<number, string>>({});
  const [schedules, setSchedules] = useState<ScheduleSlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [selectedReportFarmId, setSelectedReportFarmId] = useState<number | "">("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cropRes, schedRes] = await Promise.all([
        fetch("/api/crop-history", { cache: "no-store" }),
        fetch("/api/irrigation-schedule?limit=100", { cache: "no-store" }),
      ]);
      const cropJson = await cropRes.json().catch(() => ({}));
      const schedJson = await schedRes.json().catch(() => ({}));

      const recs: FarmRecord[] = cropJson?.ok && Array.isArray(cropJson.crops) ? cropJson.crops : [];
      const nameMap: Record<number, string> = {};
      for (const r of recs) nameMap[r.id] = r.farm_name || `Farm #${r.id}`;
      setFarmNameMap(nameMap);
      const schedList: ScheduleSlot[] = schedJson?.ok && Array.isArray(schedJson.schedules) ? schedJson.schedules : [];
      setSchedules(schedList);

      const summaries = await Promise.all(
        recs.slice(0, 8).map(async (rec): Promise<FieldSummary> => {
          try {
            const sr = await fetch(`/api/sensors/summary?range=24h&farmRecordId=${rec.id}`, { cache: "no-store" });
            const sj = await sr.json().catch(() => null);
            return {
              farmId: rec.id,
              farmName: rec.farm_name || `Farm #${rec.id}`,
              cropName: rec.crop_name || "Crop",
              level: (sj?.level as FieldSummary["level"]) || "unknown",
              moisture: sj?.latest?.moisture?.value ?? null,
              idealMin: sj?.ideal?.min ?? 25,
              idealMax: sj?.ideal?.max ?? 65,
            };
          } catch {
            return {
              farmId: rec.id,
              farmName: rec.farm_name || `Farm #${rec.id}`,
              cropName: rec.crop_name || "Crop",
              level: "unknown",
              moisture: null,
              idealMin: 25,
              idealMax: 65,
            };
          }
        })
      );
      setFields(summaries);
      if (summaries.length > 0) {
        setSelectedReportFarmId((prev) => (prev === "" ? summaries[0].farmId : prev));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { void loadAll(); }, 0);
    return () => clearTimeout(t);
  }, [loadAll]);

  const todayIso = useMemo(() => localYmd(new Date()), []);
  const completedTodayCount = useMemo(() => {
    return schedules.filter(
      (s) =>
        String(s.scheduled_date || "").slice(0, 10) === todayIso &&
        String(s.status || "").toLowerCase() === "completed"
    ).length;
  }, [schedules, todayIso]);

  const todaySlots = useMemo(() => {
    // Remove completed/rescheduled/cancelled rows; keep today's active/missed/overdue and upcoming scheduled sessions
    const valid = schedules.filter((s) => {
      const schedDate = String(s.scheduled_date || "").slice(0, 10);
      if (!schedDate || schedDate < todayIso) return false;
      const st = String(s.status || "scheduled").toLowerCase();
      if (st === "completed" || st === "rescheduled" || st === "cancelled") return false;
      if (schedDate === todayIso) return true;
      return st === "scheduled" || st === "pending" || st === "confirmed" || st === "suggested";
    });
    // Deduplicate identical (farm_record_id, scheduled_date, scheduled_time), keeping the latest row (highest id)
    const dedup = new Map<string, ScheduleSlot>();
    for (const s of [...valid].sort((a, b) => a.id - b.id)) {
      const datePart = String(s.scheduled_date || "").slice(0, 10);
      const timePart = String(s.scheduled_time || "").slice(0, 5);
      const key = `${s.farm_record_id ?? 0}|${datePart}|${timePart}`;
      dedup.set(key, s);
    }
    return Array.from(dedup.values()).sort((a, b) => {
      const da = String(a.scheduled_date || "").slice(0, 10);
      const db = String(b.scheduled_date || "").slice(0, 10);
      if (da !== db) return da.localeCompare(db);
      return String(a.scheduled_time || "").localeCompare(String(b.scheduled_time || ""));
    });
  }, [schedules, todayIso]);

  const recent7d = useMemo(() => {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 7);
    const cutoffIso = localYmd(cutoff);
    return schedules.filter((s) => {
      const st = String(s.status || "").toLowerCase();
      if (st === "rescheduled" || st === "cancelled") return false;
      return String(s.scheduled_date || "").slice(0, 10) >= cutoffIso;
    });
  }, [schedules]);

  const updateStatus = async (id: number, status: "completed" | "missed") => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/irrigation-schedule/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (res.ok) await loadAll();
    } finally {
      setBusyId(null);
    }
  };

  const statusText = (level: FieldSummary["level"]) =>
    level === "low"
      ? c.statusRed
      : level === "high"
        ? c.statusYellow
        : level === "ok"
          ? c.statusGreen
          : c.statusUnknown;

  return (
    <AppShell title={c.pageTitle}>
      <div className="space-y-6">
        {/* Top Mobile-Friendly Quick Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-black text-[var(--forest)]">{c.heroTitle}</h2>
            <p className="text-xs text-[var(--ink)]/70">{c.heroSub}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--forest)]/20 bg-white px-4 py-2 text-sm font-bold text-[var(--forest)] hover:bg-[var(--cream)]"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              <span>{c.refresh}</span>
            </button>
            <Link
              href="/alerts"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--forest)]/20 bg-white px-4 py-2 text-sm font-bold text-[var(--forest)] hover:bg-[var(--cream)]"
            >
              <Bell className="h-4 w-4" />
              <span>{c.alertsBtn}</span>
            </Link>
            <Link
              href="/irrigation-prediction"
              className="btn-primary inline-flex min-h-11 items-center gap-2 px-4 py-2 text-sm"
            >
              <Droplets className="h-4 w-4" />
              <span>{c.goPredict}</span>
            </Link>
          </div>
        </div>

        {/* Unified PDF / CSV Field Report */}
        {fields.length > 0 && (
          <FieldReportActions
            farmRecordId={selectedReportFarmId !== "" ? selectedReportFarmId : fields[0]?.farmId}
            farmName={
              fields.find((f) => f.farmId === (selectedReportFarmId !== "" ? selectedReportFarmId : fields[0]?.farmId))?.farmName || null
            }
            farms={fields.map((f) => ({ id: f.farmId, farm_name: f.farmName, crop_name: f.cropName }))}
            onChangeFarmId={setSelectedReportFarmId}
            defaultDays={7}
          />
        )}

        {/* Colour-coded Field Status Cards */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {fields.map((f) => {
            const badge = statusText(f.level);
            const speakText = `${f.farmName}, ${f.cropName}. ${badge}. ${
              f.moisture != null ? `${c.moisture}: ${f.moisture.toFixed(1)}%.` : ""
            }`;
            return (
              <div
                key={f.farmId}
                className={`rounded-2xl border-2 p-5 shadow-sm transition ${fieldCardClasses(f.level)}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/80 shadow-sm">
                      <Sprout className="h-5 w-5 text-[var(--forest)]" />
                    </span>
                    <div>
                      <div className="text-base font-black">{f.farmName}</div>
                      <div className="text-xs font-semibold opacity-75">{f.cropName}</div>
                    </div>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-[11px] font-black ${fieldPillClasses(f.level)}`}>
                    {badge}
                  </span>
                </div>

                <div className="mt-4 flex items-end justify-between">
                  <div>
                    <div className="text-xs font-semibold opacity-75">{c.moisture}</div>
                    <div className="text-3xl font-black">
                      {f.moisture != null ? `${f.moisture.toFixed(1)}%` : "–"}
                    </div>
                    <div className="text-[11px] opacity-70">
                      {c.ideal}: {f.idealMin}%–{f.idealMax}%
                    </div>
                  </div>
                  <SarvamSpeakButton text={speakText} language={lang} compact />
                </div>
              </div>
            );
          })}
        </section>

        {/* Today's Icon-Driven Irrigation Schedule */}
        <section className="card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-black text-[var(--forest)]">{c.todayTitle}</h3>
              <p className="text-xs text-[var(--ink)]/70">{c.todaySub}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {completedTodayCount > 0 && (
                <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
                  {completedTodayCount} {c.completedTodayNote}
                </span>
              )}
              <span className="rounded-full bg-[var(--leaf-light)] px-3 py-1 text-xs font-bold text-[var(--forest)]">
                {todayIso}
              </span>
            </div>
          </div>

          {todaySlots.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--forest)]/25 bg-[var(--cream)]/60 p-6 text-center space-y-3">
              <p className="text-sm font-semibold text-[var(--ink)]/75">{c.noToday}</p>
              <Link href="/irrigation-prediction" className="btn-primary inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-sm">
                <Droplets className="h-4 w-4" />
                <span>{c.goPredict}</span>
              </Link>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {todaySlots.map((slot) => {
                const st = String(slot.status || "pending").toLowerCase();
                const isDone = st === "completed";
                const isOverdue = st === "overdue";
                const isMissed = st === "missed" || st === "not_done";
                const isSkipped = st === "skipped";
                const isPending = !isDone && !isOverdue && !isMissed && !isSkipped;
                const farmLabel = slot.farm_record_id ? farmNameMap[slot.farm_record_id] : null;
                const flowLpm =
                  slot.flow_rate_lpm != null && slot.flow_rate_lpm > 0
                    ? slot.flow_rate_lpm
                    : slot.water_litres && slot.duration_minutes && slot.duration_minutes > 0
                      ? Number((slot.water_litres / slot.duration_minutes).toFixed(1))
                      : null;
                const badgeLabel = isDone
                  ? c.doneTag
                  : isOverdue
                    ? c.overdueTag
                    : isMissed
                      ? c.missedTag
                      : isSkipped
                        ? c.skippedTag
                        : c.pendingTag;
                return (
                  <div
                    key={slot.id}
                    className={`rounded-2xl border-2 p-4 space-y-3 ${
                      isDone
                        ? "border-emerald-300 bg-emerald-50/70"
                        : isMissed || isOverdue
                          ? "border-red-300 bg-red-50/70"
                          : isSkipped
                            ? "border-gray-200 bg-gray-50"
                            : "border-emerald-200 bg-white"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-100 text-[var(--forest)]">
                          <Clock className="h-6 w-6" />
                        </span>
                        <div>
                          <div className="text-lg font-black text-[var(--forest)]">
                            {String(slot.scheduled_date || "").slice(0, 10) !== todayIso && (
                              <span className="mr-1.5 text-xs font-bold text-[var(--ink)]/65">
                                {String(slot.scheduled_date || "").slice(0, 10)} ·
                              </span>
                            )}
                            {String(slot.scheduled_time || "06:00").slice(0, 5)}
                            {slot.end_time ? ` – ${String(slot.end_time).slice(0, 5)}` : ""}
                          </div>
                          <div className="text-xs font-semibold text-[var(--ink)]/75">
                            {farmLabel ? `${farmLabel} · ` : ""}{slot.crop_name || "Crop"} · {slot.irrigation_method || "drip"}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-black ${
                          isDone
                            ? "bg-emerald-700 text-white"
                            : isMissed || isOverdue
                              ? "bg-red-600 text-white"
                              : isSkipped
                                ? "bg-gray-500 text-white"
                                : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        {badgeLabel}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-center">
                      <div className="rounded-xl bg-[var(--cream)] p-2.5">
                        <div className="text-[11px] font-semibold text-[var(--ink)]/65">Duration</div>
                        <div className="text-base font-black text-[var(--forest)]">
                          {slot.duration_minutes ?? "–"} {c.mins}
                        </div>
                        {flowLpm != null && slot.water_litres != null && (
                          <div className="text-[10px] text-[var(--ink)]/60">
                            {Math.round(slot.water_litres)} L ÷ {flowLpm} L/min
                          </div>
                        )}
                      </div>
                      <div className="rounded-xl bg-[var(--cream)] p-2.5">
                        <div className="text-[11px] font-semibold text-[var(--ink)]/65">Water</div>
                        <div className="text-base font-black text-[var(--forest)]">
                          {slot.water_litres ? Math.round(slot.water_litres).toLocaleString("en-IN") : "–"} {c.litres}
                        </div>
                        {flowLpm != null && (
                          <div className="text-[10px] text-[var(--ink)]/60">
                            Pump: {flowLpm} L/min
                          </div>
                        )}
                      </div>
                    </div>

                    {(isPending || isOverdue || isMissed) && (
                      <div className={`grid gap-2 pt-1 ${isMissed ? "grid-cols-1" : "grid-cols-2"}`}>
                        <button
                          type="button"
                          disabled={busyId === slot.id}
                          onClick={() => void updateStatus(slot.id, "completed")}
                          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-3 py-2 text-sm font-black text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-5 w-5" />
                          <span>{c.markDone}</span>
                        </button>
                        {!isMissed && (
                          <button
                            type="button"
                            disabled={busyId === slot.id}
                            onClick={() => void updateStatus(slot.id, "missed")}
                            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-red-300 bg-white px-3 py-2 text-sm font-black text-red-700 hover:bg-red-50 disabled:opacity-50"
                          >
                            <XCircle className="h-5 w-5" />
                            <span>{c.markMissed}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Weekly Water Usage Recharts Visualisation */}
        <WaterUsageRecharts items={recent7d} loading={loading} />

        {/* Simple Weekly Irrigation History Summary */}
        {recent7d.length > 0 && (
          <section className="card p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Leaf className="h-5 w-5 text-[var(--forest)]" />
              <h3 className="text-lg font-black text-[var(--forest)]">{c.historyTitle}</h3>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {recent7d.slice(0, 9).map((ev) => {
                const st = String(ev.status || "").toLowerCase();
                const isDone = st === "completed";
                const isMissed = st === "missed" || st === "not_done" || st === "overdue";
                return (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--forest)]/15 bg-[var(--cream)]/40 p-3 text-xs"
                  >
                    <div>
                      <div className="font-bold text-[var(--forest)]">
                        {String(ev.scheduled_date || "").slice(0, 10)} · {String(ev.scheduled_time || "").slice(0, 5)}
                      </div>
                      <div className="text-[var(--ink)]/75">
                        {ev.crop_name || "Crop"} · {ev.water_litres ? `${Math.round(ev.water_litres)} L` : "–"}
                      </div>
                    </div>
                    {isDone ? (
                      <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" />
                    ) : isMissed ? (
                      <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" />
                    ) : (
                      <Clock className="h-5 w-5 shrink-0 text-amber-600" />
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
