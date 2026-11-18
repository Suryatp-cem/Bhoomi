/**
 * ML irrigation model contract (v1, bhoomi_irrigation_model.pkl).
 * Keep feature names/order/semantics aligned with ml-service and the trained bundle.
 * Model is provisional (label rule: soil_moisture <= 30) and not scientifically validated.
 */

export const ML_MODEL_FEATURES = [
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
  "water_vol_past_4h",
  "hour",
  "month",
  "day_of_year",
  "zone_id_Zone 1",
  "zone_id_Zone 2",
  "zone_id_Zone 4",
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
  type: "number" | "integer" | "binary";
  /** If true, this feature is auto-derived (e.g. current time) by default but can be overridden for scenarios */
  autoDefault?: boolean;
}

export const FEATURE_META: Record<MlModelFeature, FeatureMeta> = {
  "soil_temperature_0-7cm": { key: "soil_temperature_0-7cm", label: "Soil temperature (0–7 cm)", unit: "°C", group: "soil", min: -5, max: 60, step: 0.1, type: "number", description: "Near-surface soil temperature used by the model." },
  "soil_temperature_7-18cm": { key: "soil_temperature_7-18cm", label: "Soil temperature (7–18 cm)", unit: "°C", group: "soil", min: -5, max: 60, step: 0.1, type: "number", description: "Sub-surface soil temperature (7–18 cm layer)." },
  ec: { key: "ec", label: "Soil electrical conductivity (EC)", unit: "µS/cm", group: "soil", min: 0, max: 5000, step: 1, type: "number", description: "Soil electrical conductivity (salinity/nutrients proxy)." },
  ph: { key: "ph", label: "Soil pH", unit: "pH", group: "soil", min: 3, max: 10, step: 0.1, type: "number", description: "Soil acidity/alkalinity." },
  weather_temp: { key: "weather_temp", label: "Air temperature", unit: "°C", group: "weather", min: -10, max: 55, step: 0.1, type: "number", description: "Ambient air temperature." },
  weather_humidity: { key: "weather_humidity", label: "Humidity", unit: "%", group: "weather", min: 0, max: 100, step: 1, type: "number", description: "Relative humidity." },
  weather_rain: { key: "weather_rain", label: "Rainfall", unit: "mm", group: "weather", min: 0, max: 300, step: 0.1, type: "number", description: "Rainfall amount (as recorded/available)." },
  weather_pressure: { key: "weather_pressure", label: "Atmospheric pressure", unit: "hPa", group: "weather", min: 800, max: 1100, step: 0.1, type: "number", description: "Atmospheric pressure." },
  weather_wind_speed: { key: "weather_wind_speed", label: "Wind speed", unit: "m/s", group: "weather", min: 0, max: 40, step: 0.1, type: "number", description: "Wind speed." },
  weather_radiation: { key: "weather_radiation", label: "Solar radiation", unit: "W/m²", group: "weather", min: 0, max: 1200, step: 1, type: "number", description: "Solar radiation / irradiance." },
  water_vol_past_4h: { key: "water_vol_past_4h", label: "Water volume (past 4 hours)", unit: "mm", group: "weather", min: 0, max: 200, step: 0.1, type: "number", description: "Water applied/received in the past 4 hours (model feature)." },
  hour: { key: "hour", label: "Hour of day", unit: "h", group: "farm", min: 0, max: 23, step: 1, type: "integer", description: "Local hour (0–23).", autoDefault: true },
  month: { key: "month", label: "Month", unit: "", group: "farm", min: 1, max: 12, step: 1, type: "integer", description: "Month of year (1–12).", autoDefault: true },
  day_of_year: { key: "day_of_year", label: "Day of year", unit: "day", group: "farm", min: 1, max: 366, step: 1, type: "integer", description: "Day of year (1–366).", autoDefault: true },
  "zone_id_Zone 1": { key: "zone_id_Zone 1", label: "Zone 1 indicator", unit: "0/1", group: "farm", min: 0, max: 1, step: 1, type: "binary", description: "One-hot: 1 if Zone 1." },
  "zone_id_Zone 2": { key: "zone_id_Zone 2", label: "Zone 2 indicator", unit: "0/1", group: "farm", min: 0, max: 1, step: 1, type: "binary", description: "One-hot: 1 if Zone 2." },
  "zone_id_Zone 4": { key: "zone_id_Zone 4", label: "Zone 4 indicator", unit: "0/1", group: "farm", min: 0, max: 1, step: 1, type: "binary", description: "One-hot: 1 if Zone 4." },
};

export const GROUP_LABELS: Record<FeatureGroup, string> = {
  soil: "Soil Conditions",
  weather: "Weather Conditions",
  farm: "Farm Details",
};

export const GROUP_ORDER: FeatureGroup[] = ["soil", "weather", "farm"];

export const PROVISIONAL_LABEL_RULE = "soil_moisture <= 30";
export const PROVISIONAL_MODEL_NOTE =
  "Prediction uses a model trained with a provisional label (not scientifically validated). Use as decision support only.";

export function defaultTimeFeatures(d = new Date()) {
  const start = new Date(d.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((d.getTime() - start.getTime()) / 86400000);
  return { hour: d.getHours(), month: d.getMonth() + 1, day_of_year: Math.max(1, dayOfYear) };
}

export function clampFeature(key: MlModelFeature, value: number): number {
  const m = FEATURE_META[key];
  let v = Math.min(m.max, Math.max(m.min, value));
  if (m.type === "integer" || m.type === "binary") v = Math.round(v);
  return v;
}

export function formatFeatureValue(key: MlModelFeature, value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const m = FEATURE_META[key];
  if (m.type === "binary") return value ? "1" : "0";
  if (m.type === "integer") return String(Math.round(value));
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 1;
  const r = Math.round(value * Math.pow(10, digits)) / Math.pow(10, digits);
  return String(r);
}
