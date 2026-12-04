import { describe, expect, it } from "vitest";
import { computeUsableWaterCapacity, computeWaterBalance } from "@/lib/waterBalance";
import { allocateIrrigationSessions } from "@/lib/scheduleAllocator";
import { evaluateRainAdjustment } from "@/lib/rainAdjustment";
import { irrigationUiDict, normalizeDisplayStatus } from "@/translations/irrigationUi";

describe("BHOOMI irrigation water allocation & scheduler", () => {
  it("allocates full 2,000 L daily usable water instead of 720 L when recommended is 112,292 L", () => {
    const flowRateLpm = 2;
    const pumpingHoursPerDay = 20;
    const usable = computeUsableWaterCapacity({
      availableWaterQty: 250_000,
      tankWaterLevel: 20_000,
      dailyWaterSupplyL: 2_000,
      maxDailyPumpingL: flowRateLpm * 60 * pumpingHoursPerDay, // 2,400 L/day
      waterStorageCapacity: 30_000,
    });
    expect(usable).toBe(2_000);

    const out = allocateIrrigationSessions({
      farmRecordId: 2,
      farmName: "green hub",
      cropName: "Banana",
      growthStage: "Flowering",
      soilType: "clay",
      farmAreaSqm: 1618.74,
      irrigationMethod: "drip",
      pumpName: "Main Pump",
      pumpFlowLpm: flowRateLpm,
      pumpingHoursPerDay,
      pumpStartMin: null,
      pumpEndMin: null,
      recommendedGrossLitres: 112_292,
      usableWaterCapacity: usable,
      optimizeDate: "2026-12-03",
      priority: "high",
      forecastRain: 0,
    });

    expect(out.missingFlowRate).toBe(false);
    expect(out.slots).toHaveLength(2);
    const totalWater = out.slots.reduce((s, x) => s + x.water_quantity_litres, 0);
    expect(totalWater).toBe(2_000);
    expect(out.scheduledWaterLitres).toBe(2_000);
    expect(out.waterDeficitLitres).toBe(110_292);
    expect(out.remainingUsableWaterLitres).toBe(0);
    expect(out.slots[0].water_quantity_litres).toBe(1_000);
    expect(out.slots[1].water_quantity_litres).toBe(1_000);
    expect(out.slots[0].duration_minutes).toBe(500);
    expect(out.slots[1].duration_minutes).toBe(500);
    expect(out.totalDurationMinutes).toBe(1_000);
    // Morning and evening sessions must not overlap
    expect(out.slots[0].end_time <= out.slots[1].scheduled_time).toBe(true);
  });

  it("places 2,000 L into 06:00-08:00 and 16:00-18:00 when flow rate fits 2h windows", () => {
    const flow = 1000 / 120; // 120 min per 1,000 L
    const out = allocateIrrigationSessions({
      farmRecordId: 2,
      farmName: "green hub",
      cropName: "Banana",
      growthStage: "Flowering",
      soilType: "clay",
      farmAreaSqm: 1618.74,
      irrigationMethod: "drip",
      pumpName: "Main Pump",
      pumpFlowLpm: flow,
      pumpingHoursPerDay: 8,
      pumpStartMin: null,
      pumpEndMin: null,
      recommendedGrossLitres: 112_292,
      usableWaterCapacity: 2_000,
      optimizeDate: "2026-12-03",
      priority: "high",
      forecastRain: 0,
    });

    expect(out.slots).toHaveLength(2);
    expect(out.slots[0].scheduled_time).toBe("06:00");
    expect(out.slots[0].end_time).toBe("08:00");
    expect(out.slots[0].water_quantity_litres).toBe(1_000);
    expect(out.slots[1].scheduled_time).toBe("16:00");
    expect(out.slots[1].end_time).toBe("18:00");
    expect(out.slots[1].water_quantity_litres).toBe(1_000);
  });

  it("caps scheduled water by pumping capacity and reports remaining water when recommended < usable", () => {
    const usable = computeUsableWaterCapacity({
      availableWaterQty: 50_000,
      tankWaterLevel: 10_000,
      dailyWaterSupplyL: 2_000,
      maxDailyPumpingL: 1_500, // 5 L/min * 60 * 5h
    });
    expect(usable).toBe(1_500);

    const bal = computeWaterBalance(1_200, usable);
    expect(bal.scheduledLitres).toBe(1_200);
    expect(bal.deficitLitres).toBe(0);
    expect(bal.remainingWaterLitres).toBe(300);
  });

  it("avoids duplicate morning session when morning is already completed", () => {
    const out = allocateIrrigationSessions({
      farmRecordId: 2,
      farmName: "green hub",
      cropName: "Banana",
      growthStage: "Flowering",
      soilType: "clay",
      farmAreaSqm: 1618.74,
      irrigationMethod: "drip",
      pumpName: "Main Pump",
      pumpFlowLpm: 10,
      pumpingHoursPerDay: 12,
      pumpStartMin: null,
      pumpEndMin: null,
      recommendedGrossLitres: 10_000,
      usableWaterCapacity: 1_000,
      optimizeDate: "2026-12-03",
      priority: "high",
      forecastRain: 0,
      morningAlreadyCompletedToday: true,
    });

    expect(out.slots).toHaveLength(1);
    expect(out.slots[0].scheduled_time).toBe("16:00");
    expect(out.slots[0].water_quantity_litres).toBe(1_000);
  });

  it("does not confuse storage capacity with available water when other fields are higher", () => {
    const usable = computeUsableWaterCapacity({
      availableWaterQty: 50_000,
      tankWaterLevel: 20_000,
      dailyWaterSupplyL: 2_000,
      waterStorageCapacity: 30_000,
    });
    expect(usable).toBe(2_000);
  });

  it("splits 200 L evenly into 100 L morning and 100 L evening sessions", () => {
    const out = allocateIrrigationSessions({
      farmRecordId: 5,
      farmName: "Paddy Plot",
      cropName: "Rice",
      growthStage: "Vegetative",
      soilType: "loamy",
      farmAreaSqm: 500,
      irrigationMethod: "drip",
      pumpName: "Pump A",
      pumpFlowLpm: 10,
      pumpingHoursPerDay: 4,
      pumpStartMin: null,
      pumpEndMin: null,
      recommendedGrossLitres: 200,
      usableWaterCapacity: 1_000,
      optimizeDate: "2026-12-03",
      priority: "moderate",
      forecastRain: 0,
    });

    expect(out.slots).toHaveLength(2);
    expect(out.slots[0].water_quantity_litres).toBe(100);
    expect(out.slots[0].scheduled_time).toBe("06:00");
    expect(out.slots[0].duration_minutes).toBe(10);
    expect(out.slots[1].water_quantity_litres).toBe(100);
    expect(out.slots[1].scheduled_time).toBe("16:00");
    expect(out.slots[1].duration_minutes).toBe(10);
  });

  it("evaluates rain-aware adjustments without assuming forecast rain already happened", () => {
    const postpone = evaluateRainAdjustment({
      forecastAvailable: true,
      forecastRainMm: 14,
      baseGrossLitres: 1_000,
      farmAreaSqm: 1_000,
      efficiency: 0.85,
      optimizeDate: "2026-12-03",
      postponeDate: "2026-12-05",
    });
    expect(postpone.action).toBe("postpone");
    expect(postpone.adjustedGrossLitres).toBe(0);
    expect(postpone.forecastCaveat).toContain("has NOT occurred yet");

    const reduce = evaluateRainAdjustment({
      forecastAvailable: true,
      forecastRainMm: 5,
      baseGrossLitres: 6_000,
      farmAreaSqm: 1_000,
      efficiency: 0.85,
      optimizeDate: "2026-12-03",
      postponeDate: "2026-12-05",
    });
    expect(reduce.action).toBe("reduce");
    expect(reduce.adjustedGrossLitres).toBeLessThan(6_000);
    expect(reduce.adjustedGrossLitres).toBeGreaterThan(0);
    expect(reduce.forecastCaveat).toContain("has NOT occurred yet");

    const maintain = evaluateRainAdjustment({
      forecastAvailable: true,
      forecastRainMm: 1,
      baseGrossLitres: 1_000,
      farmAreaSqm: 1_000,
      efficiency: 0.85,
      optimizeDate: "2026-12-03",
      postponeDate: "2026-12-05",
    });
    expect(maintain.action).toBe("maintain");
    expect(maintain.adjustedGrossLitres).toBe(1_000);
  });

  it("normalizes all 4 statuses and provides English, Kannada, and Hindi labels", () => {
    expect(normalizeDisplayStatus("scheduled")).toBe("pending");
    expect(normalizeDisplayStatus("pending")).toBe("pending");
    expect(normalizeDisplayStatus("completed")).toBe("completed");
    expect(normalizeDisplayStatus("not_done")).toBe("missed");
    expect(normalizeDisplayStatus("overdue")).toBe("missed");
    expect(normalizeDisplayStatus("missed")).toBe("missed");
    expect(normalizeDisplayStatus("rescheduled")).toBe("rescheduled");

    expect(irrigationUiDict.en.statusLabels.pending).toBe("Pending");
    expect(irrigationUiDict.kn.statusLabels.completed).toBeTruthy();
    expect(irrigationUiDict.hi.statusLabels.missed).toBeTruthy();
  });
});
