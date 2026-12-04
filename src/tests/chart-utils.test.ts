import { describe, expect, it } from "vitest";
import {
  buildNonOverlappingXTicks,
  computeNumericDomain,
  normalizeTimeDomain,
} from "../lib/chartUtils";

describe("chartUtils", () => {
  it("expands single-timestamp domain so X ticks never collapse to identical keys", () => {
    const ts = 1794934834682;
    const dom = normalizeTimeDomain(ts, ts, [ts], false);
    expect(dom.to).toBeGreaterThan(dom.from);

    const px = (ms: number) => 56 + ((ms - dom.from) / (dom.to - dom.from)) * 604;
    const ticks = buildNonOverlappingXTicks(dom.from, dom.to, false, px, 110);
    expect(ticks.length).toBeGreaterThanOrEqual(2);

    const uniqueMs = new Set(ticks.map((t) => t.ms));
    expect(uniqueMs.size).toBe(ticks.length);

    for (let i = 1; i < ticks.length; i++) {
      expect(Math.abs(ticks[i].x - ticks[i - 1].x)).toBeGreaterThanOrEqual(110);
      expect(ticks[i].label).not.toBe(ticks[i - 1].label);
    }
  });

  it("respects yMin=0 independently without showing negative rainfall values", () => {
    const allZero = computeNumericDomain([0, 0, 0], 0);
    expect(allZero.lo).toBe(0);
    expect(allZero.hi).toBeGreaterThan(0);
    expect(allZero.ticks.every((t) => t >= 0)).toBe(true);

    const smallRain = computeNumericDomain([0.2, 0.8], 0);
    expect(smallRain.lo).toBe(0);
    expect(smallRain.hi).toBeGreaterThanOrEqual(0.8);
  });

  it("keeps fixed bounds when both yMin and yMax are provided", () => {
    const pct = computeNumericDomain([35, 62], 0, 100);
    expect(pct.lo).toBe(0);
    expect(pct.hi).toBe(100);
    expect(pct.ticks).toEqual([0, 25, 50, 75, 100]);
  });
});
