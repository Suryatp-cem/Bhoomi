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
      className={`rounded-xl border border-[var(--forest)]/15 bg-white p-4 ${className}`.trim()}
      aria-label={title}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Tractor className="h-4 w-4 text-[var(--forest)]" />
          <span className="font-bold text-[var(--forest)]">{title}</span>
          {farms.length > 0 && (
            <span className="rounded-full bg-[var(--leaf-light)] px-2 py-0.5 text-xs font-bold text-[var(--forest)]">
              {farms.length}
            </span>
          )}
        </div>
        {selected && allowDeselect && (
          <button
            type="button"
            onClick={() => onSelect(null)}
            className="text-xs font-semibold text-[var(--forest)] hover:underline"
          >
            Clear selection
          </button>
        )}
      </div>

      {loading ? (
        <p className="rounded-lg bg-[var(--leaf-light)] p-3 text-xs font-semibold text-[var(--forest)]">
          Loading farms…
        </p>
      ) : farms.length === 0 ? (
        <p className="rounded-lg bg-amber-50 p-3 text-xs font-semibold text-amber-900">
          {emptyText}
        </p>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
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
                className={`flex flex-col items-center gap-1 rounded-lg border px-3 py-2.5 text-center text-sm transition-colors ${
                  sel
                    ? "border-[var(--forest)] bg-[var(--forest)] text-white shadow-sm"
                    : "border-[var(--forest)]/15 bg-white text-[var(--ink)]/85 hover:bg-[var(--cream)]/60"
                }`}
              >
                <div className="w-full truncate font-semibold">
                  {f.farm_name || "Farm"}
                </div>
                <div
                  className={`w-full truncate text-xs ${
                    sel ? "text-white/85" : "text-[var(--ink)]/60"
                  }`}
                >
                  {sub}
                </div>
                {f.location && (
                  <div
                    className={`w-full truncate text-[11px] ${
                      sel ? "text-white/70" : "text-[var(--ink)]/45"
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
