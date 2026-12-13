import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACTIVE_FARM_SESSION_KEY,
  ACTIVE_FARM_STORAGE_KEY,
  clearStoredFarmId,
  formatFarmOptionLabel,
  isAccessibleFarmId,
  readStoredFarmId,
  resolveAccessibleFarmId,
  writeStoredFarmId,
  type FarmOption,
} from "../lib/farmSelection";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe("Global farm selection and permission guards", () => {
  const farmerAFarms: FarmOption[] = [
    { id: 10, farm_id: 1, farm_name: "North Paddy", crop_name: "Rice", location: "Mandya" },
    { id: 12, farm_id: 1, farm_name: "South Orchard", crop_name: "Banana", location: "Mysuru" },
  ];

  const farmerBFarms: FarmOption[] = [
    { id: 25, farm_id: 2, farm_name: "River Plot", crop_name: "Coconut", location: "Hassan" },
  ];

  beforeEach(() => {
    const localStorage = createMemoryStorage();
    const sessionStorage = createMemoryStorage();
    vi.stubGlobal("window", {
      localStorage,
      sessionStorage,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("handles users with zero farms gracefully", () => {
    expect(resolveAccessibleFarmId([], null)).toBeNull();
    expect(resolveAccessibleFarmId([], 10)).toBeNull();
    expect(isAccessibleFarmId([], 10)).toBe(false);
  });

  it("auto-selects the only accessible farm for single-farm users and rejects unauthorized IDs", () => {
    expect(resolveAccessibleFarmId(farmerBFarms, null)).toBe(25);
    expect(resolveAccessibleFarmId(farmerBFarms, 10)).toBe(25);
    expect(isAccessibleFarmId(farmerBFarms, 10)).toBe(false);
    expect(isAccessibleFarmId(farmerBFarms, 25)).toBe(true);
  });

  it("restores valid stored selection for multi-farm users and falls back cleanly on invalid IDs", () => {
    expect(resolveAccessibleFarmId(farmerAFarms, 12)).toBe(12);
    expect(resolveAccessibleFarmId(farmerAFarms, 999, 12)).toBe(12);
    expect(resolveAccessibleFarmId(farmerAFarms, -5, 999)).toBe(10);
  });

  it("persists selection for refresh and prevents cross-user selection leakage", () => {
    writeStoredFarmId(12, 1);

    // Same farmer reloads the page -> restores farm 12
    expect(readStoredFarmId(1)).toBe(12);
    expect(window.sessionStorage.getItem(ACTIVE_FARM_SESSION_KEY)).toBe("12");

    // Different farmer logs in on the same browser -> farmer 1's stored selection is ignored
    expect(readStoredFarmId(2)).toBeNull();
    expect(resolveAccessibleFarmId(farmerBFarms, readStoredFarmId(2))).toBe(25);
  });

  it("ignores malformed or tampered storage values and clears both storages on logout", () => {
    window.localStorage.setItem(ACTIVE_FARM_STORAGE_KEY, "{broken json");
    window.sessionStorage.setItem(ACTIVE_FARM_SESSION_KEY, "abc");
    expect(readStoredFarmId(1)).toBeNull();

    writeStoredFarmId(10, 1);
    clearStoredFarmId();
    expect(window.localStorage.getItem(ACTIVE_FARM_STORAGE_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(ACTIVE_FARM_SESSION_KEY)).toBeNull();
  });

  it("formats farm selector labels clearly", () => {
    expect(formatFarmOptionLabel(farmerAFarms[0])).toBe("North Paddy · Rice · Mandya");
    expect(
      formatFarmOptionLabel({ id: 3, farm_name: "Hill Farm", crop_name: null, location: null })
    ).toBe("Hill Farm");
  });
});
