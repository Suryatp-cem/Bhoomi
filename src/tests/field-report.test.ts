import { afterEach, describe, expect, it, vi } from "vitest";

const { mockGetSessionFarmer, mockQuery, mockQueryOne } = vi.hoisted(() => ({
  mockGetSessionFarmer: vi.fn(),
  mockQuery: vi.fn(),
  mockQueryOne: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getSessionFarmer: mockGetSessionFarmer,
}));

vi.mock("@/lib/db", () => ({
  query: mockQuery,
  queryOne: mockQueryOne,
}));

import { GET } from "../app/api/reports/field/route";
import { renderFieldReportCsv, renderFieldReportPdf, type FieldReportData } from "../lib/fieldReport";

const SAMPLE_REPORT: FieldReportData = {
  generatedAt: "2026-12-09T12:00:00.000Z",
  periodDays: 7,
  farm: {
    farmRecordId: 2,
    farmName: "Green Hub",
    location: "Mysuru, Karnataka",
    cropName: "Banana",
    growthStage: "Flowering",
    soilType: "Clay",
    area: "2.5",
    areaUnit: "acres",
    farmerName: "Gireesh",
  },
  sensors: {
    registeredCount: 2,
    offlineCount: 0,
    totalReadings: 14,
    validReadings: 13,
    invalidReadings: 1,
    avgMoisture: 24.5,
    minMoisture: 18.2,
    maxMoisture: 31.0,
    avgTemperature: 31.4,
    avgHumidity: 62.0,
    recentReadings: [
      { recordedAt: "2026-12-09T11:00:00.000Z", moisture: 21.0, temperature: 32.0, humidity: 60.0, status: "valid" },
    ],
  },
  soilMoisture: {
    currentPercent: 21.0,
    lastRecordedAt: "2026-12-09T11:00:00.000Z",
    idealMin: 35,
    idealMax: 70,
    level: "low",
    assessment: "Below ideal range (21.0% vs 35%–70%). Crop needs irrigation.",
  },
  weather: {
    recordedAt: "2026-12-09T10:30:00.000Z",
    temperatureC: 32.5,
    humidityPct: 58.0,
    rainfallMm: 0.2,
    rainProbabilityPct: 15,
    description: "Partly cloudy",
    forecastRain24hMm: 0.5,
    forecastMaxPopPct: 20,
    forecastFetchedAt: "2026-12-09T10:30:00.000Z",
  },
  mlPrediction: {
    predictedAt: "2026-12-09T11:05:00.000Z",
    irrigationNeeded: true,
    label: "Irrigate",
    confidencePct: 92,
    recommendedMm: 12.5,
    recommendedLitres: 2000,
    note: "Low moisture and minimal 24h rain forecast.",
  },
  schedules: {
    totalSessions: 2,
    completedSessions: 1,
    pendingSessions: 1,
    missedSessions: 0,
    rescheduledSessions: 0,
    skippedSessions: 0,
    rows: [
      {
        id: 101,
        scheduledDate: "2026-12-09",
        scheduledTime: "06:00",
        endTime: "07:00",
        durationMinutes: 60,
        waterLitres: 1000,
        actualWaterLitres: 1000,
        status: "completed",
        method: "drip",
        reason: "Morning session",
      },
      {
        id: 102,
        scheduledDate: "2026-12-09",
        scheduledTime: "16:30",
        endTime: "17:30",
        durationMinutes: 60,
        waterLitres: 1000,
        actualWaterLitres: null,
        status: "pending",
        method: "drip",
        reason: "Evening session",
      },
    ],
  },
  waterUsage: {
    plannedLitres: 2000,
    completedLitres: 1000,
    missedLitres: 0,
    usableWaterAvailableL: 3500,
    dailySupplyL: 3500,
    remainingAfterCompletedL: 2500,
    irrigationMethod: "drip",
  },
  alerts: {
    active: [
      {
        code: "low_moisture",
        severity: "critical",
        firstTriggeredAt: "2026-12-09T11:00:00.000Z",
        lastSentAt: "2026-12-09T11:01:00.000Z",
        message: "Soil moisture below threshold",
      },
    ],
    resolved: [],
  },
};

describe("Unified Field Report (PDF & CSV)", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("renders structured multi-section CSV and valid binary PDF bytes", () => {
    const csv = renderFieldReportCsv(SAMPLE_REPORT);
    expect(csv).toContain("BHOOMI SMART IRRIGATION — UNIFIED FIELD REPORT");
    expect(csv).toContain("=== SECTION 1: FARM OVERVIEW ===");
    expect(csv).toContain("=== SECTION 5: LATEST ML IRRIGATION PREDICTION & RECOMMENDATION ===");
    expect(csv).toContain("=== SECTION 7: WATER USAGE SUMMARY ===");
    expect(csv).toContain("=== SECTION 8: ACTIVE & RESOLVED FIELD ALERTS ===");
    expect(csv).toContain("Green Hub");
    expect(csv).toContain("Banana");

    const pdfBytes = renderFieldReportPdf(SAMPLE_REPORT);
    expect(pdfBytes.byteLength).toBeGreaterThan(1500);
    const header = Buffer.from(pdfBytes.slice(0, 8)).toString("ascii");
    expect(header.startsWith("%PDF-")).toBe(true);
  });

  it("enforces authentication and farm ownership and handles missing optional data gracefully", async () => {
    mockGetSessionFarmer.mockResolvedValueOnce(null);
    const unauthRes = await GET(new Request("http://localhost:3000/api/reports/field?farmRecordId=2&format=pdf"));
    expect(unauthRes.status).toBe(401);

    mockGetSessionFarmer.mockResolvedValue({ farmerId: 15, name: "Gireesh", mobile: "+919999999999" });
    mockQueryOne.mockResolvedValueOnce(null); // crop_history not found for this farmer
    const notFoundRes = await GET(new Request("http://localhost:3000/api/reports/field?farmRecordId=999&format=csv"));
    expect(notFoundRes.status).toBe(404);

    // Valid farmer & farm, empty optional tables
    mockQueryOne.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM crop_history")) {
        return {
          id: 2,
          farm_id: 15,
          farm_name: "Dry Plot",
          crop_name: "Rice",
          growth_stage: "Vegetative",
          soil_type: "Loam",
          location: "Kochi",
          farm_area: null,
          area_unit: null,
        };
      }
      return null;
    });
    mockQuery.mockResolvedValue([]);

    const csvRes = await GET(new Request("http://localhost:3000/api/reports/field?farmRecordId=2&format=csv&days=14"));
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("content-type")).toContain("text/csv");
    expect(csvRes.headers.get("content-disposition")).toContain("dry-plot-14d");
    const csvText = await csvRes.text();
    expect(csvText).toContain("Dry Plot");
    expect(csvText).toContain("No recent sensor readings in this reporting window.");

    const pdfRes = await GET(new Request("http://localhost:3000/api/reports/field?farmRecordId=2&format=pdf&days=7"));
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("content-type")).toBe("application/pdf");
    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    expect(pdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });
});
