import { describe, it, expect } from "vitest";
import { buildAdvisory, buildAlerts, idealMoistureRange, moistureLevel } from "@/lib/insights";

describe("idealMoistureRange", () => {
  it("uses the rule for rice at the newly planted stage", () => {
    expect(idealMoistureRange("rice", "newly")).toEqual({ min: 70, max: 100, isDefault: false });
  });
  it("uses the growing rule for flowering", () => {
    expect(idealMoistureRange("rice", "flowering").min).toBe(50);
  });
  it("falls back to a general range for crops without a rule", () => {
    expect(idealMoistureRange("pepper", "growing")).toEqual({ min: 40, max: 70, isDefault: true });
  });
  it("is case-insensitive and handles empty values", () => {
    expect(idealMoistureRange("Rice", "NEWLY").min).toBe(70);
    expect(idealMoistureRange(null, undefined).isDefault).toBe(true);
  });
});

describe("moistureLevel", () => {
  const range = { min: 50, max: 80, isDefault: false };
  it("classifies low, ok, high and unknown", () => {
    expect(moistureLevel(30, range)).toBe("low");
    expect(moistureLevel(50, range)).toBe("ok");
    expect(moistureLevel(80, range)).toBe("ok");
    expect(moistureLevel(81, range)).toBe("high");
    expect(moistureLevel(null, range)).toBe("unknown");
  });
});

describe("buildAdvisory", () => {
  const range = { min: 50, max: 80, isDefault: false };
  it("says irrigate when dry and no rain is expected", () => {
    expect(buildAdvisory(30, range, 10).code).toBe("irrigate_now");
    expect(buildAdvisory(30, range, null).code).toBe("irrigate_now");
  });
  it("waits when dry but rain is likely", () => {
    expect(buildAdvisory(30, range, 70).code).toBe("wait_for_rain");
  });
  it("warns about over-watering", () => {
    expect(buildAdvisory(90, range, 0).code).toBe("over_watered");
  });
  it("is adequate in range and no_data without a reading", () => {
    expect(buildAdvisory(60, range, 0).code).toBe("adequate");
    expect(buildAdvisory(null, range, 0).code).toBe("no_data");
  });
});

describe("buildAlerts", () => {
  const range = { min: 50, max: 80, isDefault: false };
  const now = new Date("2026-11-15T10:00:00Z");
  const base = { moisture: 60, airTemperature: 30, waterLevel: 70, lastReadingAt: new Date("2026-11-15T09:30:00Z"), hasSensors: true, rainChancePercent: 10, invalidPercent: 0, range, now };

  it("has no alerts when everything is fine", () => {
    expect(buildAlerts(base)).toEqual([]);
  });
  it("sorts critical before warning before info", () => {
    const a = buildAlerts({ ...base, moisture: 30, waterLevel: 10, rainChancePercent: 80 });
    expect(a.map((x) => x.code)).toEqual(["low_water_level", "low_moisture", "rain_expected"]);
  });
  it("flags heat stress above 38 C", () => {
    expect(buildAlerts({ ...base, airTemperature: 39 })[0].code).toBe("heat_stress");
  });
  it("flags stale data after 2 hours only when sensors exist", () => {
    const stale = { ...base, lastReadingAt: new Date("2026-11-15T07:00:00Z") };
    expect(buildAlerts(stale)[0].code).toBe("no_recent_data");
    expect(buildAlerts({ ...stale, hasSensors: false })).toEqual([]);
  });
  it("flags many invalid readings", () => {
    expect(buildAlerts({ ...base, invalidPercent: 35 })[0]).toEqual({ code: "many_invalid", severity: "warning", value: 35 });
  });
});
