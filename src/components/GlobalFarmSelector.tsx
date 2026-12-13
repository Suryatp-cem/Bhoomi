"use client";

import Link from "next/link";
import { Tractor } from "lucide-react";
import { useActiveFarm } from "@/lib/farmContext";
import { formatFarmOptionLabel } from "@/lib/farmSelection";
import { useI18n } from "@/lib/i18n";

const LABELS = {
  en: {
    selectFarm: "Select Farm",
    loading: "Loading farms…",
    addFarm: "Add Farm",
  },
  hi: {
    selectFarm: "खेत चुनें",
    loading: "खेत लोड हो रहे हैं…",
    addFarm: "खेत जोड़ें",
  },
  kn: {
    selectFarm: "ಕೃಷಿ ಕ್ಷೇತ್ರ ಆಯ್ಕೆಮಾಡಿ",
    loading: "ಕ್ಷೇತ್ರಗಳು ಲೋಡ್ ಆಗುತ್ತಿವೆ…",
    addFarm: "ಕ್ಷೇತ್ರ ಸೇರಿಸಿ",
  },
} as const;

export function GlobalFarmSelector({ className = "" }: { className?: string }) {
  const { farms, selectedFarmId, loading, selectFarm } = useActiveFarm();
  const { lang } = useI18n();
  const l = LABELS[lang] ?? LABELS.en;

  if (loading && farms.length === 0) {
    return (
      <div
        className={`inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--obsidian-border)] bg-[#1D2022] px-3 py-2 text-sm font-semibold text-[#F2F0E9]/80 ${className}`.trim()}
        aria-live="polite"
      >
        <Tractor size={15} className="shrink-0 text-[var(--gold)]" />
        <span className="truncate">{l.loading}</span>
      </div>
    );
  }

  if (farms.length === 0) {
    return (
      <Link
        href="/farm-registration"
        className={`inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--obsidian-border)] bg-[#1D2022] px-3 py-2 text-sm font-semibold text-[#F2F0E9] hover:border-[var(--gold)] ${className}`.trim()}
      >
        <Tractor size={15} className="shrink-0 text-[var(--gold)]" />
        <span className="truncate">{l.addFarm}</span>
      </Link>
    );
  }

  return (
    <label className={`inline-flex items-center gap-2 text-sm font-semibold ${className}`.trim()}>
      <span className="sr-only">{l.selectFarm}</span>
      <select
        value={selectedFarmId ?? ""}
        onChange={(e) => {
          const next = Number(e.target.value);
          if (Number.isInteger(next) && next > 0) {
            selectFarm(next);
          }
        }}
        aria-label={l.selectFarm}
        className="max-w-[200px] sm:max-w-[260px] rounded-lg border border-[var(--obsidian-border)] bg-[#1D2022] px-2.5 py-2 text-sm min-h-11 text-[#F2F0E9] cursor-pointer"
      >
        {farms.map((farm) => (
          <option key={farm.id} value={farm.id} className="bg-[#17191B] text-[#F2F0E9]">
            {formatFarmOptionLabel(farm)}
          </option>
        ))}
      </select>
    </label>
  );
}
