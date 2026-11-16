import { describe, it, expect } from "vitest";
import {
  convertToStandardUnit,
  validateAndNormalizeReading,
  validateReadingRecord,
} from "@/lib/sensorValidation";

const NOW = new Date("2026-11-15T10:00:00Z");

describe("unit conversion", () => {
  it("converts Fahrenheit to Celsius", () => {
    const r = validateAndNormalizeReading("air_temp", 86, "F");
    expect(r.status).toBe("valid");
    expect(r.value).toBe(30);
    expect(r.note).toContain("°F");
  });
  it("converts Kelvin to Celsius", () => {
    expect(validateAndNormalizeReading("soil_temp", 300, "K").value).toBe(26.9);
  });
  it("converts inches of rain to mm", () => {
    expect(validateAndNormalizeReading("rainfall", 1, "in").value).toBe(25.4);
  });
  it("converts a 0-1 fraction to percent", () => {
    expect(validateAndNormalizeReading("soil", 0.45, "fraction").value).toBe(45);
  });
  it("rejects an unknown unit", () => {
    const r = validateAndNormalizeReading("rainfall", 3, "furlong");
    expect(r.status).toBe("invalid");
    expect(r.error).toContain("not supported");
  });
  it("returns null for an unknown unit in convertToStandardUnit", () => {
    expect(convertToStandardUnit("rainfall", 3, "furlong")).toBe(null);
  });
});

describe("ranges", () => {
  it("rejects soil moisture above 100", () => {
    expect(validateAndNormalizeReading("soil", 140).status).toBe("invalid");
  });
  it("rejects negative rainfall", () => {
    expect(validateAndNormalizeReading("rainfall", -1).status).toBe("invalid");
  });
  it("accepts water level 0 to 100", () => {
    expect(validateAndNormalizeReading("water_level", 80).status).toBe("valid");
    expect(validateAndNormalizeReading("water_level", 101).status).toBe("invalid");
  });
  it("treats an empty string as missing", () => {
    expect(validateAndNormalizeReading("soil", "  ").status).toBe("missing");
  });
  it("rounds to one decimal", () => {
    expect(validateAndNormalizeReading("soil", 42.46).value).toBe(42.5);
  });
});

describe("validateReadingRecord", () => {
  it("accepts a full valid record", () => {
    const v = validateReadingRecord(
      { sensor_id: "S1", soil_moisture: 42.5, soil_temperature: 24.5, air_temperature: 28, humidity: 62, water_level: 80, rainfall: 0 },
      { now: NOW },
    );
    expect(v.status).toBe("valid");
    expect(v.qualityFlag).toBe("ok");
    expect(v.normalized.moisture).toBe(42.5);
    expect(v.normalized.rainfall).toBe(0);
  });

  it("treats the old temperature field as air temperature", () => {
    const v = validateReadingRecord({ temperature: 31 }, { now: NOW });
    expect(v.normalized.air_temperature).toBe(31);
  });

  it("converts values given as { value, unit }", () => {
    const v = validateReadingRecord({ air_temperature: { value: 95, unit: "F" }, rainfall: { value: 0.5, unit: "in" } }, { now: NOW });
    expect(v.status).toBe("valid");
    expect(v.normalized.air_temperature).toBe(35);
    expect(v.normalized.rainfall).toBe(12.7);
    expect(v.qualityFlag).toBe("warning"); // conversions are noted
  });

  it("marks the record invalid when any value is out of range", () => {
    const v = validateReadingRecord({ soil_moisture: 140, humidity: 60 }, { now: NOW });
    expect(v.status).toBe("invalid");
    expect(v.qualityFlag).toBe("invalid");
    expect(v.errors.length).toBe(1);
    expect(v.normalized.humidity).toBe(60); // the valid part is still normalized
  });

  it("requires at least one measurement", () => {
    const v = validateReadingRecord({ sensor_id: "S1" }, { now: NOW });
    expect(v.status).toBe("invalid");
    expect(v.errors[0]).toContain("At least one measurement");
  });

  it("rejects a timestamp in the future", () => {
    const v = validateReadingRecord({ soil_moisture: 40, recorded_at: "2026-11-16T10:00:00Z" }, { now: NOW });
    expect(v.status).toBe("invalid");
    expect(v.recordedAt).toBe(null);
  });

  it("rejects a bad timestamp", () => {
    const v = validateReadingRecord({ soil_moisture: 40, recorded_at: "yesterday-ish" }, { now: NOW });
    expect(v.recordedAt).toBe(null);
  });

  it("uses the current time when none is given", () => {
    const v = validateReadingRecord({ soil_moisture: 40 }, { now: NOW });
    expect(v.recordedAt).toBe(NOW.toISOString());
  });

  it("warns about rain with very low humidity", () => {
    const v = validateReadingRecord({ rainfall: 5, humidity: 10 }, { now: NOW });
    expect(v.status).toBe("valid");
    expect(v.qualityFlag).toBe("warning");
    expect(v.warnings[0]).toContain("Rain reported");
  });

  it("warns when soil moisture is exactly 0 or 100", () => {
    expect(validateReadingRecord({ soil_moisture: 100 }, { now: NOW }).qualityFlag).toBe("warning");
    expect(validateReadingRecord({ soil_moisture: 0 }, { now: NOW }).qualityFlag).toBe("warning");
  });

  it("warns about a moisture jump compared with the previous reading", () => {
    const previous = { moisture: 20, recordedAt: new Date("2026-11-15T09:58:00Z") };
    const v = validateReadingRecord({ soil_moisture: 75 }, { now: NOW, previous });
    expect(v.qualityFlag).toBe("warning");
    expect(v.warnings[0]).toContain("jumped");
  });

  it("does not warn about a big change after a long gap", () => {
    const previous = { moisture: 20, recordedAt: new Date("2026-11-14T09:58:00Z") };
    const v = validateReadingRecord({ soil_moisture: 75 }, { now: NOW, previous });
    expect(v.qualityFlag).toBe("ok");
  });
});
