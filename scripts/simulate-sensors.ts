#!/usr/bin/env node
/**
 * simulate-sensors.ts
 *
 * Sends simulated sensor readings to the running BHOOMI app so the dashboard,
 * history and charts have data to show. Every reading is saved with
 * source "simulator", and the app labels it as simulated data.
 * The values follow simple rules (a daily cycle plus random noise). They are
 * not real measurements and not AI.
 *
 * Needs the dev server running and a registered farmer:
 *   SIM_MOBILE=9000000001 SIM_PASSWORD=yourpassword npm run simulate
 *
 * Options (environment variables):
 *   SIM_SENSOR_ID   sensor code to use            (default SIM-SENSOR-1)
 *   SIM_FARM_RECORD_ID  crop_history record id to store readings under (optional)
 *   SIM_HOURS       hours of history to create    (default 48)
 *   SIM_STEP_MIN    minutes between readings      (default 30)
 *   SIM_BAD         true = also send a few bad readings to show validation (default true)
 *   BASE_URL        app address                   (default http://localhost:3000)
 */
const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const MOBILE = process.env.SIM_MOBILE;
const PASSWORD = process.env.SIM_PASSWORD;
const SENSOR_ID = process.env.SIM_SENSOR_ID || "SIM-SENSOR-1";
const FARM_RECORD_ID = process.env.SIM_FARM_RECORD_ID ? Number(process.env.SIM_FARM_RECORD_ID) : undefined;
const HOURS = Number(process.env.SIM_HOURS || 48);
const STEP_MIN = Number(process.env.SIM_STEP_MIN || 30);
const SEND_BAD = (process.env.SIM_BAD ?? "true") !== "false";

if (!MOBILE || !PASSWORD) {
  console.error("Set SIM_MOBILE and SIM_PASSWORD, for example:\n  SIM_MOBILE=9000000001 SIM_PASSWORD=secret npm run simulate");
  process.exit(1);
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const rand = (min: number, max: number) => Math.random() * (max - min) + min;

async function login(): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mobile: MOBILE, password: PASSWORD }),
  });
  if (!res.ok) throw new Error(`Login failed (${res.status}). Check SIM_MOBILE and SIM_PASSWORD.`);
  const cookies = res.headers.getSetCookie?.() ?? [];
  const session = cookies.map((c) => c.split(";")[0]).join("; ");
  if (!session) throw new Error("Login worked but no session cookie came back.");
  return session;
}

async function post(cookie: string, body: Record<string, unknown>) {
  const res = await fetch(`${BASE_URL}/api/sensors/readings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ sensor_id: SENSOR_ID, source: "simulator", ...(FARM_RECORD_ID ? { farmRecordId: FARM_RECORD_ID } : {}), ...body }),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function main() {
  const cookie = await login();
  console.log(`Logged in. Creating ${HOURS} hours of simulated readings for ${SENSOR_ID} (every ${STEP_MIN} min).`);
  console.log("These are simulated values, not real measurements.");

  const now = Date.now();
  const steps = Math.floor((HOURS * 60) / STEP_MIN);
  let moisture = rand(55, 70);
  const counts = { ok: 0, warning: 0, invalid: 0, duplicate: 0 };

  for (let i = steps; i >= 0; i--) {
    const at = new Date(now - i * STEP_MIN * 60000);
    const hour = at.getHours() + at.getMinutes() / 60;
    const day = Math.sin(((hour - 9) / 24) * 2 * Math.PI); // warmest mid-afternoon
    const airTemp = 28 + 5 * day + rand(-1, 1);
    const rain = Math.random() < 0.03 ? rand(2, 15) : 0;
    moisture = Math.min(95, Math.max(15, moisture - (0.25 + Math.max(0, airTemp - 28) * 0.05) + rain * 1.2 + rand(-0.3, 0.3)));

    const body: Record<string, unknown> = {
      recorded_at: at.toISOString(),
      soil_moisture: round1(moisture),
      soil_temperature: round1(airTemp - rand(1, 3)),
      air_temperature: round1(airTemp),
      humidity: round1(65 - 10 * day + rand(-4, 4) + (rain > 0 ? 15 : 0)),
      water_level: round1(Math.max(10, 90 - (steps - i) * 0.05)),
      rainfall: round1(rain),
    };

    // A few deliberately bad readings, to show that validation catches them.
    if (SEND_BAD && i % 37 === 5) body.soil_moisture = 140;
    if (SEND_BAD && i % 53 === 7) body.air_temperature = { value: 95, unit: "F" }; // converted to 35 C

    const { status, json } = await post(cookie, body);
    if (status === 409) counts.duplicate++;
    else if (json.quality_flag === "invalid") counts.invalid++;
    else if (json.quality_flag === "warning") counts.warning++;
    else if (status === 201) counts.ok++;
    else { console.error("Unexpected response", status, json); process.exit(1); }
  }
  console.log("Done:", counts);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

export {};
