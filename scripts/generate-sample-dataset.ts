/**
 * Generates data/sample_irrigation_dataset.csv: a SYNTHETIC dataset so the
 * import pipeline, the ML tables and the dashboard card can be demonstrated
 * before a real dataset (for example from Kaggle) is imported.
 *
 * How the data is made (also written in docs/ml-dataset.md):
 *  - 6 fields (rice, coconut, banana) x 240 days, one row per field per day.
 *  - Soil moisture falls each day with temperature, rises with rain and irrigation.
 *  - irrigation_needed = moisture below the crop minimum AND little rain forecast.
 *    The label is therefore a rule of the generator, and a model trained on it will
 *    mostly learn that rule. Replace it with a real dataset for real results.
 *
 * Run: npm run generate:sample
 */
import fs from "fs";
import path from "path";
import { CROP_RULES } from "../src/lib/crop-rules";

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(2026);
const between = (a: number, b: number) => a + rand() * (b - a);
const r1 = (n: number) => Math.round(n * 10) / 10;

const FIELDS = [
  { crop: "rice", stage: "growing", soil: "clay" },
  { crop: "rice", stage: "newly", soil: "loamy" },
  { crop: "coconut", stage: "growing", soil: "sandy" },
  { crop: "coconut", stage: "newly", soil: "loamy" },
  { crop: "banana", stage: "growing", soil: "loamy" },
  { crop: "banana", stage: "newly", soil: "silty" },
];
const DAYS = 240;
const start = new Date("2025-01-01T06:00:00Z");

const header = [
  "date", "crop", "growth_stage", "soil_type", "soil_moisture_pct", "soil_temp_c", "air_temp_c", "humidity_pct",
  "rain_mm", "rain_forecast_mm", "wind_ms", "pressure_hpa", "days_since_irrigation", "irrigation_needed", "water_mm",
];
const lines = [header.join(",")];

for (const f of FIELDS) {
  const rule = CROP_RULES.find((r) => r.crop === f.crop && r.stage === f.stage)!;
  let moisture = between(rule.minMoisture, rule.maxMoisture);
  let sinceIrrigation = 0;
  let rainToday = 0;
  for (let d = 0; d < DAYS; d++) {
    const date = new Date(start.getTime() + d * 86400000);
    const season = Math.sin((2 * Math.PI * d) / 365);
    const airTemp = 29 + 3 * season + between(-3, 3);
    const humidity = Math.min(98, Math.max(35, 68 - 8 * season + between(-12, 12) + rainToday));
    const rainChance = rand();
    const rainForecast = rainChance > 0.88 ? between(5, 40) : rainChance > 0.78 ? between(0, 4) : 0;
    const wind = between(0.5, 6);
    const pressure = 1008 + between(-5, 6);
    const soilTemp = airTemp - between(0, 4);

    const needed = moisture < rule.minMoisture && rainForecast < 5;
    const target = (rule.minMoisture + rule.maxMoisture) / 2;
    const waterMm = needed ? r1(Math.max(0, (target - moisture) * 0.8)) : 0;

    lines.push([
      date.toISOString(), f.crop, f.stage, f.soil, r1(moisture), r1(soilTemp), r1(airTemp), r1(humidity),
      r1(rainToday), r1(rainForecast), r1(wind), r1(pressure), sinceIrrigation, needed ? 1 : 0, waterMm,
    ].join(","));

    // next day
    const drying = 2.6 + Math.max(0, airTemp - 25) * 0.3 + wind * 0.15;
    rainToday = rainForecast > 0 && rand() > 0.3 ? rainForecast : 0;
    moisture = moisture - drying + rainToday * 0.7 + (needed ? waterMm : 0);
    moisture = Math.min(100, Math.max(8, moisture + between(-1, 1)));
    sinceIrrigation = needed ? 0 : sinceIrrigation + 1;
  }
}

const out = path.resolve(process.cwd(), "data/sample_irrigation_dataset.csv");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, lines.join("\n") + "\n");
console.log(`Wrote ${lines.length - 1} rows to ${path.relative(process.cwd(), out)}`);
