import { afterEach, describe, expect, it, vi } from "vitest";

const { mockGetSessionFarmer, mockQuery, mockQueryOne, mockExecute } = vi.hoisted(() => ({
  mockGetSessionFarmer: vi.fn(),
  mockQuery: vi.fn(),
  mockQueryOne: vi.fn(),
  mockExecute: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getSessionFarmer: mockGetSessionFarmer,
}));

vi.mock("@/lib/db", () => ({
  query: mockQuery,
  queryOne: mockQueryOne,
  execute: mockExecute,
}));

import { POST } from "../app/api/notifications/dispatch/route";

describe("POST /api/notifications/dispatch — Sensor Failure Detection & Deduplication", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("does not skip farms that have registered sensors with zero readings and deduplicates repeat evaluations", async () => {
    mockGetSessionFarmer.mockResolvedValue({ farmerId: 10, name: "Ramesh", mobile: "+919876543210" });

    let activeAlertLastSent: string | null = null;

    mockQueryOne.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM crop_history")) {
        return { id: 55, farm_name: "North Plot", crop_name: "Banana" };
      }
      if (sql.includes("FROM farms WHERE id = $1")) {
        return { mobile: "+919876543210", name: "Ramesh", mobile_verified: true, sms_opt_in: false };
      }
      if (sql.includes("FROM alert_notification_settings")) {
        return {
          moisture_low_threshold: 25,
          moisture_high_threshold: 80,
          heat_stress_temp_c: 38,
          rain_skip_mm: 5,
          ml_confidence_min: 0.6,
          sensor_stale_hours: 6,
          push_enabled: true,
          sms_enabled: false,
          sms_phone: null,
          email_enabled: false,
          supervisor_email: null,
        };
      }
      if (sql.includes("COUNT(*) FILTER")) {
        return { last_valid_at: null, total_24h: "0", invalid_24h: "0" };
      }
      if (sql.includes("FROM active_field_alerts")) {
        return activeAlertLastSent ? { last_sent_at: activeAlertLastSent } : null;
      }
      return null;
    });

    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM sensors")) {
        return [{ sensor_id: "SENS-01", sensor_name: "Root Probe", status: "active" }];
      }
      return [];
    });

    mockExecute.mockImplementation(async (sql: string) => {
      if (sql.includes("INSERT INTO active_field_alerts")) {
        activeAlertLastSent = new Date().toISOString();
      }
      return 1;
    });

    const req1 = new Request("http://localhost:3000/api/notifications/dispatch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ farmRecordId: 55 }),
    });
    const res1 = await POST(req1);
    const json1 = await res1.json();

    expect(res1.status).toBe(200);
    expect(json1.noFieldData).toBe(false);
    expect(json1.evaluatedInputs.registeredSensorCount).toBe(1);
    expect(json1.alerts.some((a: { code: string }) => a.code === "sensor_failure")).toBe(true);
    expect(json1.suppressedAlerts).toHaveLength(0);
    expect(json1.outcomes.some((o: { alertCode: string }) => o.alertCode === "sensor_failure")).toBe(true);

    // Simulate active_field_alerts row recorded with last_sent_at on repeat run
    activeAlertLastSent = new Date().toISOString();
    const req2 = new Request("http://localhost:3000/api/notifications/dispatch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ farmRecordId: 55 }),
    });
    const res2 = await POST(req2);
    const json2 = await res2.json();

    expect(res2.status).toBe(200);
    expect(json2.alerts.some((a: { code: string }) => a.code === "sensor_failure")).toBe(true);
    expect(json2.suppressedAlerts.some((s: { code: string }) => s.code === "sensor_failure")).toBe(true);
    expect(json2.outcomes).toHaveLength(0);
  });

  it("logs test_push client errors and skipped state to notification_delivery_logs", async () => {
    mockGetSessionFarmer.mockResolvedValue({ farmerId: 10, name: "Ramesh", mobile: "+919876543210" });

    mockQueryOne.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM crop_history ch")) {
        return { farm_record_id: 55, owner_id: 10, farmer_name: "Ramesh", telegram_chat_id: null, telegram_username: null, telegram_connected_at: null, telegram_notifications_enabled: true };
      }
      if (sql.includes("FROM crop_history")) {
        return { id: 55, farm_name: "North Plot", crop_name: "Banana" };
      }
      if (sql.includes("FROM alert_notification_settings")) {
        return {
          moisture_low_threshold: 25,
          moisture_high_threshold: 80,
          heat_stress_temp_c: 38,
          rain_skip_mm: 5,
          ml_confidence_min: 0.6,
          sensor_stale_hours: 6,
          push_enabled: true,
          telegram_enabled: false,
          email_enabled: false,
          supervisor_email: null,
        };
      }
      return null;
    });
    mockQuery.mockResolvedValue([]);
    mockExecute.mockResolvedValue(1);

    const req = new Request("http://localhost:3000/api/notifications/dispatch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        farmRecordId: 55,
        mode: "test_push",
        clientPushError: "Notifications are blocked for this site in Chrome.",
      }),
    });
    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.outcomes).toHaveLength(1);
    expect(json.outcomes[0]).toMatchObject({
      channel: "push",
      alertCode: "test_push",
      status: "failed",
      detail: "Notifications are blocked for this site in Chrome.",
    });
    expect(mockExecute).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO notification_delivery_logs"),
      expect.arrayContaining([10, 55, "push", "test_push", "info", "This browser (not subscribed)"])
    );
  });

  it("delivers and logs an in_app web alert when browser tab lacks PushManager (inAppFallback)", async () => {
    mockGetSessionFarmer.mockResolvedValue({ farmerId: 10, name: "Ramesh", mobile: "+919876543210" });
    mockQueryOne.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM crop_history ch")) {
        return { farm_record_id: 55, owner_id: 10, farmer_name: "Ramesh", telegram_chat_id: null, telegram_username: null, telegram_connected_at: null, telegram_notifications_enabled: true };
      }
      if (sql.includes("FROM crop_history")) {
        return { id: 55, farm_name: "North Plot", crop_name: "Banana" };
      }
      if (sql.includes("FROM alert_notification_settings")) {
        return {
          moisture_low_threshold: 25,
          moisture_high_threshold: 80,
          heat_stress_temp_c: 38,
          rain_skip_mm: 5,
          ml_confidence_min: 0.6,
          sensor_stale_hours: 6,
          push_enabled: true,
          telegram_enabled: false,
          email_enabled: false,
          supervisor_email: null,
        };
      }
      return null;
    });
    mockQuery.mockResolvedValue([]);
    mockExecute.mockResolvedValue(1);

    const req = new Request("http://localhost:3000/api/notifications/dispatch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        farmRecordId: 55,
        mode: "test_push",
        inAppFallback: true,
      }),
    });
    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.outcomes).toHaveLength(1);
    expect(json.outcomes[0]).toMatchObject({
      channel: "in_app",
      alertCode: "test_push",
      status: "sent",
      deliveryStatus: "delivered",
    });
    expect(mockExecute).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO notification_delivery_logs"),
      expect.arrayContaining([10, 55, "in_app", "test_push", "info", "This browser tab (In-App)"])
    );
  });
});
