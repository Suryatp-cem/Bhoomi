"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { getAuthUser } from "@/lib/demoAuth";
import {
  clearStoredFarmId,
  isAccessibleFarmId,
  readStoredFarmId,
  resolveAccessibleFarmId,
  writeStoredFarmId,
  type FarmOption,
} from "@/lib/farmSelection";

export type { FarmOption } from "@/lib/farmSelection";

interface FarmContextValue {
  farms: FarmOption[];
  selectedFarmId: number | null;
  selectedFarm: FarmOption | null;
  loading: boolean;
  error: string;
  selectFarm: (farmId: number) => boolean;
  refreshFarms: (preferredFarmId?: number | null) => Promise<void>;
}

const PUBLIC_PATHS = new Set(["/", "/login", "/register"]);

const FarmContext = createContext<FarmContextValue | null>(null);

export function FarmProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [farms, setFarms] = useState<FarmOption[]>([]);
  const [selectedFarmId, setSelectedFarmId] = useState<number | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  const initializedRef = useRef(false);
  const selectedFarmIdRef = useRef<number | null>(null);
  const inFlightRef = useRef<Promise<void> | null>(null);

  useEffect(() => {
    selectedFarmIdRef.current = selectedFarmId;
  }, [selectedFarmId]);

  const refreshFarms = useCallback(async (preferredFarmId?: number | null) => {
    if (inFlightRef.current && preferredFarmId === undefined) {
      return inFlightRef.current;
    }

    const run = (async () => {
      setLoading(true);
      setError("");
      try {
        const res = await fetch("/api/crop-history", {
          cache: "no-store",
          credentials: "include",
        });

        if (res.status === 401) {
          setFarms([]);
          setSelectedFarmId(null);
          clearStoredFarmId();
          initializedRef.current = false;
          return;
        }

        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok || !Array.isArray(data.crops)) {
          setError(data?.error || "Unable to load farms.");
          return;
        }

        const accessibleFarms: FarmOption[] = data.crops
          .map((row: Record<string, unknown>) => ({
            ...row,
            id: Number(row.id),
            farm_id: row.farm_id != null ? Number(row.farm_id) : undefined,
            farm_name: typeof row.farm_name === "string" ? row.farm_name : null,
            crop_name: typeof row.crop_name === "string" ? row.crop_name : null,
            planting_date: typeof row.planting_date === "string" ? row.planting_date : null,
            harvest_date: typeof row.harvest_date === "string" ? row.harvest_date : null,
            growth_stage: typeof row.growth_stage === "string" ? row.growth_stage : null,
            soil_type: typeof row.soil_type === "string" ? row.soil_type : null,
            farm_area:
              typeof row.farm_area === "string" || typeof row.farm_area === "number"
                ? row.farm_area
                : null,
            area_unit: typeof row.area_unit === "string" ? row.area_unit : null,
            location: typeof row.location === "string" ? row.location : null,
            notes: typeof row.notes === "string" ? row.notes : null,
            created_at: typeof row.created_at === "string" ? row.created_at : null,
          }))
          .filter((row: FarmOption) => Number.isInteger(row.id) && row.id > 0);

        const farmerId = accessibleFarms[0]?.farm_id ?? getAuthUser()?.farmerId ?? null;
        const storedId = readStoredFarmId(farmerId);
        const nextId = resolveAccessibleFarmId(
          accessibleFarms,
          preferredFarmId ?? storedId,
          selectedFarmIdRef.current
        );

        setFarms(accessibleFarms);
        setSelectedFarmId(nextId);
        writeStoredFarmId(nextId, farmerId);
        initializedRef.current = true;
      } catch {
        setError("Unable to load farms.");
      } finally {
        setLoading(false);
        inFlightRef.current = null;
      }
    })();

    inFlightRef.current = run;
    return run;
  }, []);

  useEffect(() => {
    const isPublic = PUBLIC_PATHS.has(pathname || "/");
    if (!isPublic && !initializedRef.current) {
      void refreshFarms();
    }
  }, [pathname, refreshFarms]);

  useEffect(() => {
    const handleAuthCleared = () => {
      initializedRef.current = false;
      setFarms([]);
      setSelectedFarmId(null);
      setError("");
      clearStoredFarmId();
    };

    const handleAuthUpdated = () => {
      initializedRef.current = false;
      void refreshFarms();
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== "bhoomi_selected_farm_v1") return;
      const farmerId = farms[0]?.farm_id ?? getAuthUser()?.farmerId ?? null;
      const candidate = readStoredFarmId(farmerId);
      if (candidate !== null && isAccessibleFarmId(farms, candidate)) {
        setSelectedFarmId(candidate);
      }
    };

    window.addEventListener("bhoomi-auth-cleared", handleAuthCleared);
    window.addEventListener("bhoomi-auth-updated", handleAuthUpdated);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("bhoomi-auth-cleared", handleAuthCleared);
      window.removeEventListener("bhoomi-auth-updated", handleAuthUpdated);
      window.removeEventListener("storage", handleStorage);
    };
  }, [farms, refreshFarms]);

  const selectFarm = useCallback(
    (farmId: number): boolean => {
      if (!isAccessibleFarmId(farms, farmId)) {
        return false;
      }
      const farmerId = farms[0]?.farm_id ?? getAuthUser()?.farmerId ?? null;
      setSelectedFarmId(farmId);
      writeStoredFarmId(farmId, farmerId);
      return true;
    },
    [farms]
  );

  const selectedFarm = useMemo(
    () => farms.find((f) => Number(f.id) === Number(selectedFarmId)) ?? null,
    [farms, selectedFarmId]
  );

  const value = useMemo<FarmContextValue>(
    () => ({
      farms,
      selectedFarmId,
      selectedFarm,
      loading,
      error,
      selectFarm,
      refreshFarms,
    }),
    [farms, selectedFarmId, selectedFarm, loading, error, selectFarm, refreshFarms]
  );

  return <FarmContext.Provider value={value}>{children}</FarmContext.Provider>;
}

export function useActiveFarm(): FarmContextValue {
  const ctx = useContext(FarmContext);
  if (!ctx) {
    throw new Error("useActiveFarm must be used inside FarmProvider");
  }
  return ctx;
}
