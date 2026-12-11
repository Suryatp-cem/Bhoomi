"use client";

import { useState } from "react";
import { Download, FileSpreadsheet, FileText, Loader2 } from "lucide-react";

export interface FieldReportActionsProps {
  farmRecordId: number | "" | null | undefined;
  farmName?: string | null;
  defaultDays?: number;
  farms?: Array<{ id: number; farm_name?: string | null; crop_name?: string | null }>;
  onChangeFarmId?: (id: number | "") => void;
  title?: string;
}

const PERIOD_OPTIONS = [
  { value: 7, label: "Last 7 days" },
  { value: 14, label: "Last 14 days" },
  { value: 30, label: "Last 30 days" },
];

export function FieldReportActions({
  farmRecordId,
  farmName,
  defaultDays = 7,
  farms,
  onChangeFarmId,
  title = "Unified Field Report",
}: FieldReportActionsProps) {
  const [days, setDays] = useState<number>(defaultDays);
  const [busyFormat, setBusyFormat] = useState<"pdf" | "csv" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const validFarmId = typeof farmRecordId === "number" && Number.isFinite(farmRecordId) && farmRecordId > 0
    ? farmRecordId
    : null;

  const triggerDownload = async (format: "pdf" | "csv") => {
    if (!validFarmId) {
      setError("Please select a farm first to download its report.");
      return;
    }
    setBusyFormat(format);
    setError(null);
    try {
      const url = `/api/reports/field?farmRecordId=${validFarmId}&format=${format}&days=${days}`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error || `Failed to generate ${format.toUpperCase()} report (${res.status}).`);
      }

      const blob = await res.blob();
      const cd = res.headers.get("content-disposition") || "";
      const nameMatch = cd.match(/filename="?([^"]+)"?/i);
      const fallbackName = `bhoomi-field-report-farm-${validFarmId}-${days}d.${format}`;
      const filename = nameMatch?.[1] || fallbackName;

      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objectUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to download ${format.toUpperCase()} report.`);
    } finally {
      setBusyFormat(null);
    }
  };

  return (
    <div className="rounded-2xl border border-[var(--obsidian-border)] bg-[var(--obsidian-card)] p-4 shadow-sm space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-black text-[var(--gold)]">
            <Download className="h-4 w-4 shrink-0" />
            <span>{title}</span>
            {farmName ? (
              <span className="truncate rounded-full border border-[var(--gold)]/40 bg-[var(--obsidian-card-hi)] px-2.5 py-0.5 text-xs font-bold text-[#F2F0E9]">
                {farmName}
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs text-[#D0D1CB]">
            Includes soil moisture, sensor trends, weather forecast, ML prediction, irrigation schedule, water summary, and alerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {farms && farms.length > 1 && onChangeFarmId && (
            <select
              aria-label="Select farm for report"
              className="rounded-xl border border-[var(--obsidian-border)] bg-[var(--obsidian-elev)] px-3 py-2 text-xs font-bold text-[#F2F0E9] min-h-10"
              value={validFarmId ?? ""}
              onChange={(e) => onChangeFarmId(e.target.value ? Number(e.target.value) : "")}
            >
              {farms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.farm_name || `Farm #${f.id}`}{f.crop_name ? ` (${f.crop_name})` : ""}
                </option>
              ))}
            </select>
          )}

          <select
            aria-label="Select report period"
            className="rounded-xl border border-[var(--obsidian-border)] bg-[var(--obsidian-elev)] px-3 py-2 text-xs font-bold text-[#F2F0E9] min-h-10"
            value={days}
            onChange={(e) => setDays(Number(e.target.value) || 7)}
          >
            {PERIOD_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={!validFarmId || busyFormat !== null}
            onClick={() => void triggerDownload("pdf")}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--gold)] px-3.5 py-2 text-xs font-bold text-[#17191B] shadow-sm hover:bg-[#d4b57e] disabled:opacity-50"
          >
            {busyFormat === "pdf" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileText className="h-4 w-4" />
            )}
            <span>{busyFormat === "pdf" ? "Generating PDF…" : "Download PDF"}</span>
          </button>

          <button
            type="button"
            disabled={!validFarmId || busyFormat !== null}
            onClick={() => void triggerDownload("csv")}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--gold)] bg-[var(--obsidian-card-hi)] px-3.5 py-2 text-xs font-bold text-[var(--gold)] hover:bg-[var(--gold)]/15 disabled:opacity-50"
          >
            {busyFormat === "csv" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-4 w-4" />
            )}
            <span>{busyFormat === "csv" ? "Generating CSV…" : "Download CSV"}</span>
          </button>
        </div>
      </div>

      {error && (
        <p className="rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs font-semibold text-red-200">{error}</p>
      )}
    </div>
  );
}
