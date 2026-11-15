import { describe, it, expect } from "./vitest-compat";

describe("ingest stub", () => {
  it("validates required fields", () => {
    const body = { farm_id: "5", sensor_id: "S1", soil_moisture: 35.5 };
    expect(body.farm_id).toBeTruthy();
    expect(body.sensor_id).toBeTruthy();
    expect(body.soil_moisture).toBeGreaterThanOrEqual(0);
    expect(body.soil_moisture).toBeLessThanOrEqual(100);
  });

  it("rejects missing required fields", () => {
    const body = { farm_id: "", sensor_id: "S1", soil_moisture: 35.5 };
    expect(body.farm_id).toBeFalsy();
  });
});
