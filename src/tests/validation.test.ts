import { describe, it, expect } from "./vitest-compat";
import { validateAndNormalizeReading } from "@/lib/sensorValidation";

describe("validateAndNormalizeReading", () => {
  it("validates valid soil moisture", () => {
    const r = validateAndNormalizeReading("soil", 45);
    expect(r.status).toBe("valid");
    expect(r.value).toBe(45);
    expect(r.unit).toBe("%");
  });

  it("rejects soil moisture below 0", () => {
    const r = validateAndNormalizeReading("soil", -5);
    expect(r.status).toBe("invalid");
    expect(r.error).toContain("out of range");
  });

  it("rejects soil moisture above 100", () => {
    const r = validateAndNormalizeReading("soil", 110);
    expect(r.status).toBe("invalid");
  });

  it("validates temperature within range", () => {
    const r = validateAndNormalizeReading("temp", 25);
    expect(r.status).toBe("valid");
    expect(r.unit).toBe("°C");
  });

  it("rejects missing value", () => {
    const r = validateAndNormalizeReading("soil", undefined);
    expect(r.status).toBe("missing");
  });
});
