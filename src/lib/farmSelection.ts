export interface FarmOption {
  id: number;
  farm_id?: number;
  farm_name: string | null;
  crop_name: string | null;
  planting_date?: string | null;
  harvest_date?: string | null;
  growth_stage?: string | null;
  soil_type?: string | null;
  farm_area?: string | number | null;
  area_unit?: string | null;
  location?: string | null;
  notes?: string | null;
  created_at?: string | null;
}

export const ACTIVE_FARM_STORAGE_KEY = "bhoomi_selected_farm_v1";
export const ACTIVE_FARM_SESSION_KEY = "bhoomi_active_farm_id";

interface StoredSelection {
  farmerId: number | null;
  farmId: number;
}

function toValidPositiveId(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Resolves a valid farm ID strictly from the authenticated user's accessible farms.
 * Never returns an ID that does not belong to `farms`.
 */
export function resolveAccessibleFarmId(
  farms: readonly FarmOption[],
  preferredFarmId?: number | null,
  fallbackCurrentId?: number | null
): number | null {
  if (!Array.isArray(farms) || farms.length === 0) {
    return null;
  }

  const preferred = toValidPositiveId(preferredFarmId);
  if (preferred !== null && farms.some((f) => Number(f.id) === preferred)) {
    return preferred;
  }

  const current = toValidPositiveId(fallbackCurrentId);
  if (current !== null && farms.some((f) => Number(f.id) === current)) {
    return current;
  }

  const firstId = toValidPositiveId(farms[0]?.id);
  return firstId;
}

export function isAccessibleFarmId(farms: readonly FarmOption[], farmId: unknown): boolean {
  const valid = toValidPositiveId(farmId);
  if (valid === null) return false;
  return farms.some((f) => Number(f.id) === valid);
}

export function readStoredFarmId(farmerId?: number | null): number | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = window.localStorage.getItem(ACTIVE_FARM_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredSelection>;
      const storedFarmId = toValidPositiveId(parsed.farmId);
      const storedFarmerId = toValidPositiveId(parsed.farmerId);
      // Prevent leaking a previous user's selection across farmer accounts.
      if (
        storedFarmId !== null &&
        (farmerId == null || storedFarmerId === null || storedFarmerId === farmerId)
      ) {
        return storedFarmId;
      }
      if (farmerId != null && storedFarmerId !== null && storedFarmerId !== farmerId) {
        return null;
      }
    }
  } catch {
    // Ignore malformed localStorage entries
  }

  try {
    const ss = window.sessionStorage.getItem(ACTIVE_FARM_SESSION_KEY);
    return toValidPositiveId(ss);
  } catch {
    return null;
  }
}

export function writeStoredFarmId(farmId: number | null, farmerId?: number | null): void {
  if (typeof window === "undefined") return;

  try {
    if (farmId !== null && Number.isInteger(farmId) && farmId > 0) {
      const payload: StoredSelection = {
        farmerId: farmerId != null && farmerId > 0 ? farmerId : null,
        farmId,
      };
      window.localStorage.setItem(ACTIVE_FARM_STORAGE_KEY, JSON.stringify(payload));
      window.sessionStorage.setItem(ACTIVE_FARM_SESSION_KEY, String(farmId));
    } else {
      window.localStorage.removeItem(ACTIVE_FARM_STORAGE_KEY);
      window.sessionStorage.removeItem(ACTIVE_FARM_SESSION_KEY);
    }
  } catch {
    // Ignore storage quota/privacy errors
  }
}

export function clearStoredFarmId(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ACTIVE_FARM_STORAGE_KEY);
    window.sessionStorage.removeItem(ACTIVE_FARM_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function formatFarmOptionLabel(farm: FarmOption): string {
  const name = farm.farm_name?.trim() || "Farm";
  const crop = farm.crop_name?.trim();
  const loc = farm.location?.trim();
  const parts = [name];
  if (crop) parts.push(crop);
  if (loc) parts.push(loc);
  return parts.join(" · ");
}
