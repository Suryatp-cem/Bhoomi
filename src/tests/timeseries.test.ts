import { afterEach, describe, expect, it, vi } from "vitest";
import { formatInfluxLineProtocol, isInfluxConfigured, writeSensorPointToInflux } from "@/lib/timeseries";

describe("InfluxDB time-series line protocol & dual-write adapter", () => {
  const origUrl = process.env.INFLUXDB_URL;
  const origToken = process.env.INFLUXDB_TOKEN;
  const origFetch = globalThis.fetch;

  afterEach(() => {
    process.env.INFLUXDB_URL = origUrl;
    process.env.INFLUXDB_TOKEN = origToken;
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it("formats InfluxDB Line Protocol with tags, fields, and nanosecond timestamp", () => {
    const line = formatInfluxLineProtocol({
      farmId: 15,
      farmRecordId: 2,
      sensorId: "SENS 01",
      source: "iot_gateway_rest",
      qualityFlag: "ok",
      recordedAtIso: "2026-12-03T12:00:00.000Z",
      moisture: 42.5,
      soilTemperature: 26.1,
      airTemperature: 29.3,
      humidity: 70,
      waterLevel: null,
      rainfall: 0,
    });
    expect(line).toContain("sensor_readings,farm_id=15,farm_record_id=2,sensor_id=SENS\\ 01,source=iot_gateway_rest,quality=ok ");
    expect(line).toContain("moisture=42.5,soil_temperature=26.1,air_temperature=29.3,humidity=70,rainfall=0");
    expect(line?.endsWith("1796299200000000000")).toBe(true);
  });

  it("writes to InfluxDB v2/v3 HTTP endpoint when configured", async () => {
    process.env.INFLUXDB_URL = "http://127.0.0.1:8086";
    process.env.INFLUXDB_TOKEN = "test-token";
    expect(isInfluxConfigured()).toBe(true);

    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const ok = await writeSensorPointToInflux({
      farmId: 15,
      farmRecordId: 2,
      sensorId: "S1",
      source: "iot_gateway_rest",
      qualityFlag: "ok",
      recordedAtIso: "2026-12-03T12:00:00.000Z",
      moisture: 35,
      soilTemperature: null,
      airTemperature: null,
      humidity: null,
      waterLevel: null,
      rainfall: null,
    });
    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/api/v2/write");
  });
});
