import { describe, it, expect } from "./vitest-compat";
import { normalizeReading, clamp, isWithinRange } from "@/lib/normalize";

describe("normalizeReading", () => {
  it("validates valid soil moisture", () => {
    const r = normalizeReading(45, "soil");
    expect(r.status).toBe("valid");
    expect(r.value).toBe(45);
    expect(r.unit).toBe("%");
  });

  it("rejects soil moisture below 0", () => {
    const r = normalizeReading(-5, "soil");
    expect(r.status).toBe("invalid");
    expect(r.error).toContain("out of range");
  });

  it("rejects soil moisture above 100", () => {
    const r = normalizeReading(110, "soil");
    expect(r.status).toBe("invalid");
  });

  it("validates temperature within range", () => {
    const r = normalizeReading(25, "temp");
    expect(r.status).toBe("valid");
    expect(r.unit).toBe("°C");
  });

  it("rejects missing value", () => {
    const r = normalizeReading(undefined as unknown as string, "soil");
    expect(r.status).toBe("invalid");
  });
});

describe("clamp", () => {
  it("clamps to range", () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
  });
});

describe("isWithinRange", () => {
  it("returns true when within range", () => {
    expect(isWithinRange(5, 0, 10)).toBe(true);
    expect(isWithinRange(0, 0, 10)).toBe(true);
    expect(isWithinRange(10, 0, 10)).toBe(true);
  });
  it("returns false when outside range", () => {
    expect(isWithinRange(-1, 0, 10)).toBe(false);
    expect(isWithinRange(11, 0, 10)).toBe(false);
  });
});
