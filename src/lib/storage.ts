import type { DemoSession, Farm, Farmer, Sensor } from "@/types";

const KEYS = {
  session: "bhoomi_session",
  farmer: "bhoomi_farmer",
  farm: "bhoomi_farm",
  sensors: "bhoomi_sensors",
  lang: "bhoomi_lang",
} as const;

function read<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  if (typeof window === "undefined") return;
  localStorage.setItem(key, JSON.stringify(value));
}

export const storage = {
  getSession: () => read<DemoSession>(KEYS.session),
  setSession: (s: DemoSession) => write(KEYS.session, s),
  clearSession: () => localStorage.removeItem(KEYS.session),
  getFarmer: () => read<Farmer>(KEYS.farmer),
  setFarmer: (f: Farmer) => write(KEYS.farmer, f),
  getFarm: () => read<Farm>(KEYS.farm),
  setFarm: (f: Farm) => write(KEYS.farm, f),
  getSensors: () => read<Sensor[]>(KEYS.sensors) ?? [],
  setSensors: (s: Sensor[]) => write(KEYS.sensors, s),
  getLang: () => (typeof window !== "undefined" ? localStorage.getItem(KEYS.lang) : null),
  setLang: (l: string) => { if (typeof window !== "undefined") localStorage.setItem(KEYS.lang, l); },
};
