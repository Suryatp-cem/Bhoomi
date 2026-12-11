"use client";

import { useEffect } from "react";
import { CheckCircle2, Tractor } from "lucide-react";

export interface FarmSelectorOption {
  id: number | string;
  farm_name?: string | null;
  crop_name?: string | null;
  location?: string | null;
  subtitle?: string | null;
}

interface FarmSelectorProps<T extends number | string = number> {
  farms: FarmSelectorOption[];
  selectedFarmId: T | null | "";
  onSelect: (id: T | null) => void;
  title?: string;
  allowDeselect?: boolean;
  loading?: boolean;
  emptyText?: string;
  className?: string;
}

export function FarmSelector<T extends number | string = number>({
  farms,
  selectedFarmId,
  onSelect,
  title = "Select Farm",
  allowDeselect = true,
  loading = false,
  emptyText = "No farms registered yet.",
  className = "",
}: FarmSelectorProps<T>) {
  const hasSelection = selectedFarmId !== null && selectedFarmId !== "";
  const selected = hasSelection
    ? farms.find((f) => String(f.id) === String(selectedFarmId)) ?? null
    : null;

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (hasSelection && /^\d+$/.test(String(selectedFarmId))) {
      window.sessionStorage.setItem("bhoomi_active_farm_id", String(selectedFarmId));
    }
  }, [hasSelection, selectedFarmId]);

  return (
    <section
      className={`rounded-xl border border-[var(--obsidian-border)] bg-[var(--obsidian-card)] p-4 shadow-sm ${className}`.trim()}
      aria-label={title}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Tractor className="h-5 w-5 text-[var(--gold)]" />
          <span className="text-base font-black text-[var(--text-primary)]">{title}</span>
          {farms.length > 0 && (
            <span className="rounded-full bg-[var(--obsidian-card-hi)] border border-[var(--obsidian-border)] px-2.5 py-0.5 text-xs font-extrabold text-[var(--gold)]">
              {farms.length}
            </span>
          )}
        </div>
        {selected && allowDeselect && (
          <button
            type="button"
            onClick={() => onSelect(null)}
            className="rounded-lg border border-[var(--obsidian-border)] bg-[var(--obsidian-card-hi)] px-2.5 py-1 text-xs font-bold text-[var(--gold)] hover:border-[var(--gold)]"
          >
            Clear selection
          </button>
        )}
      </div>

      {loading ? (
        <p className="rounded-lg bg-[var(--obsidian-card-hi)] border border-[var(--obsidian-border)] p-3 text-sm font-bold text-[var(--text-primary)]">
          Loading farms…
        </p>
      ) : farms.length === 0 ? (
        <p className="rounded-lg bg-amber-950/40 border border-amber-500/40 p-3 text-sm font-bold text-amber-200">
          {emptyText}
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {farms.map((f, idx) => {
            const sel = hasSelection && String(selectedFarmId) === String(f.id);
            const sub = f.crop_name || f.subtitle || "—";
            return (
              <button
                key={`${String(f.id)}-${idx}`}
                type="button"
                aria-pressed={sel}
                onClick={() => {
                  if (sel && allowDeselect) onSelect(null);
                  else onSelect(f.id as T);
                }}
                className={`flex min-h-[76px] flex-col items-center justify-center gap-1 rounded-xl border px-3.5 py-3 text-center transition-colors cursor-pointer ${
                  sel
                    ? "border-[var(--gold)] bg-[var(--gold)] text-[#17191B] shadow-md"
                    : "border-[var(--obsidian-border)] bg-[var(--obsidian-card-hi)] text-[#F2F0E9] hover:border-[var(--gold)] hover:bg-[#323639]"
                }`}
              >
                <div className={`w-full truncate text-sm font-extrabold ${sel ? "text-[#17191B]" : "text-[#F2F0E9]"}`}>
                  {f.farm_name || "Farm"}
                </div>
                <div
                  className={`w-full truncate text-xs font-bold ${
                    sel ? "text-[#17191B]/90" : "text-[#D8BA80]"
                  }`}
                >
                  {sub}
                </div>
                {f.location && (
                  <div
                    className={`w-full truncate text-xs font-medium ${
                      sel ? "text-[#17191B]/80" : "text-[#D0D1CB]"
                    }`}
                  >
                    {f.location}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}

      {selected && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[var(--ink)]/70">
          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--forest)]" />
          <span>
            Selected farm: <b>{selected.farm_name || "Farm"}</b>
            {selected.crop_name ? ` · ${selected.crop_name}` : ""}
            {selected.location ? ` · ${selected.location}` : ""}
          </span>
        </div>
      )}
    </section>
  );
}
