#!/usr/bin/env node
/**
 * simulate-sensors.ts
 *
 * Posts simulated sensor readings to the BHOOMI API for demo/testing.
 * Data is labelled "Simulated demo data" — it is rule-based, not AI.
 *
 * Usage:
 *   npx tsx scripts/simulate-sensors.ts
 *
 * Requires .env.local with DATABASE_URL and a running Next.js dev server.
 */

// pg is available via project dependencies; no dotenv needed — read .env.local manually if required

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  throw new Error("DATABASE_URL is not set in .env.local");
}

const BASE_URL = process.env.NEXT_PUBLIC_BASE_URL || "http://localhost:3000";

const FARM_ID = "5"; // update to an existing farm id
const SENSOR_ID = "SENSOR001";

const SOIL_MIN = 20;
const SOIL_MAX = 60;
const TEMP_MIN = 20;
const TEMP_MAX = 40;
const HUMIDITY_MIN = 40;
const HUMIDITY_MAX = 80;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function randomRange(min: number, max: number): number {
  return Math.random() * (max - min) + min;
}

async function postReading(soilMoisture: number, temperature: number, humidity: number) {
  const res = await fetch(`${BASE_URL}/api/sensors/readings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      farm_id: FARM_ID,
      sensor_id: SENSOR_ID,
      soil_moisture: Math.round(soilMoisture * 10) / 10,
      temperature: Math.round(temperature * 10) / 10,
      humidity: Math.round(humidity * 10) / 10,
    }),
  });
  const json = await res.json();
  console.log(json.ok ? "✓" : "✗", json);
}

async function main() {
  console.log("Simulating sensor readings for farm", FARM_ID);
  console.log("NOTE: This is simulated demo data, not AI-generated.");
  for (let i = 0; i < 5; i++) {
    await postReading(
      clamp(randomRange(SOIL_MIN, SOIL_MAX), SOIL_MIN, SOIL_MAX),
      clamp(randomRange(TEMP_MIN, TEMP_MAX), TEMP_MIN, TEMP_MAX),
      clamp(randomRange(HUMIDITY_MIN, HUMIDITY_MAX), HUMIDITY_MIN, HUMIDITY_MAX)
    );
    await new Promise((r) => setTimeout(r, 800));
  }
  console.log("Done.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
