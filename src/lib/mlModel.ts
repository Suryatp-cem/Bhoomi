/**
 * ML irrigation model contract (V2, bhoomi_irrigation_classifier_provisional.pkl).
 * 12 input features with preprocessing pipeline included in the model bundle.
 * Model is PROVISIONAL (training labels may be threshold-derived) and not scientifically validated.
 */

export const ML_MODEL_FEATURES = [
  "zone_id",
  "soil_moisture",
  "soil_temperature_0-7cm",
  "soil_temperature_7-18cm",
  "ec",
  "ph",
  "weather_temp",
  "weather_humidity",
  "weather_rain",
  "weather_pressure",
  "weather_wind_speed",
  "weather_radiation",
] as const;

export type MlModelFeature = (typeof ML_MODEL_FEATURES)[number];

export type FeatureGroup = "soil" | "weather" | "farm";

export interface FeatureMeta {
  key: MlModelFeature;
  label: string;
  unit: string;
  group: FeatureGroup;
  min: number;
  max: number;
  step: number;
  description: string;
  type: "number" | "string";
}

export const FEATURE_META: Record<MlModelFeature, FeatureMeta> = {
  zone_id: { key: "zone_id", label: "Zone", unit: "", group: "farm", min: 0, max: 0, step: 1, type: "string", description: "Zone identifier used by the model (e.g. Zone 1, Zone 2, Zone 4)." },
  soil_moisture: { key: "soil_moisture", label: "Soil moisture", unit: "%", group: "soil", min: 0, max: 100, step: 0.1, type: "number", description: "Soil moisture percentage (model input)." },
  "soil_temperature_0-7cm": { key: "soil_temperature_0-7cm", label: "Soil temperature (0–7 cm)", unit: "°C", group: "soil", min: -5, max: 60, step: 0.1, type: "number", description: "Near-surface soil temperature." },
  "soil_temperature_7-18cm": { key: "soil_temperature_7-18cm", label: "Soil temperature (7–18 cm)", unit: "°C", group: "soil", min: -5, max: 60, step: 0.1, type: "number", description: "Sub-surface soil temperature (7–18 cm layer)." },
  ec: { key: "ec", label: "Soil electrical conductivity (EC)", unit: "µS/cm", group: "soil", min: 0, max: 5000, step: 1, type: "number", description: "Soil electrical conductivity (salinity/nutrients proxy)." },
  ph: { key: "ph", label: "Soil pH", unit: "pH", group: "soil", min: 3, max: 10, step: 0.1, type: "number", description: "Soil acidity/alkalinity." },
  weather_temp: { key: "weather_temp", label: "Air temperature", unit: "°C", group: "weather", min: -10, max: 55, step: 0.1, type: "number", description: "Ambient air temperature." },
  weather_humidity: { key: "weather_humidity", label: "Humidity", unit: "%", group: "weather", min: 0, max: 100, step: 1, type: "number", description: "Relative humidity." },
  weather_rain: { key: "weather_rain", label: "Rainfall", unit: "mm", group: "weather", min: 0, max: 300, step: 0.1, type: "number", description: "Rainfall amount (as recorded/available)." },
  weather_pressure: { key: "weather_pressure", label: "Atmospheric pressure", unit: "hPa", group: "weather", min: 800, max: 1100, step: 0.1, type: "number", description: "Atmospheric pressure." },
  weather_wind_speed: { key: "weather_wind_speed", label: "Wind speed", unit: "m/s", group: "weather", min: 0, max: 40, step: 0.1, type: "number", description: "Wind speed." },
  weather_radiation: { key: "weather_radiation", label: "Solar radiation", unit: "W/m²", group: "weather", min: 0, max: 1200, step: 1, type: "number", description: "Solar radiation / irradiance." },
};

export const GROUP_LABELS: Record<FeatureGroup, string> = {
  soil: "Soil Conditions",
  weather: "Weather Conditions",
  farm: "Farm Details",
};

export const GROUP_ORDER: FeatureGroup[] = ["soil", "weather", "farm"];

export const ZONE_OPTIONS = ["Zone 1", "Zone 2", "Zone 4"] as const;

export const PROVISIONAL_MODEL_NOTE =
  "This is a PROVISIONAL estimate (not scientifically validated). The classifier’s training labels may have been generated using a soil-moisture threshold. Use as decision support only.";

export function clampFeature(key: MlModelFeature, value: number): number {
  const m = FEATURE_META[key];
  if (m.type !== "number") return value;
  const v = Math.min(m.max, Math.max(m.min, value));
  return v;
}

export function formatFeatureValue(key: MlModelFeature, value: number | string | null | undefined): string {
  if (value == null) return "—";
  if (key === "zone_id") return String(value);
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 1;
  const r = Math.round(n * Math.pow(10, digits)) / Math.pow(10, digits);
  return String(r);
}
