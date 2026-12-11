import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { query, queryOne } from "@/lib/db";
import { idealMoistureRange, moistureLevel } from "@/lib/insights";

export interface FieldReportData {
  generatedAt: string;
  periodDays: number;
  farm: {
    farmRecordId: number;
    farmName: string;
    location: string;
    cropName: string;
    growthStage: string;
    soilType: string;
    area: string | null;
    areaUnit: string | null;
    farmerName: string | null;
  };
  sensors: {
    registeredCount: number;
    offlineCount: number;
    totalReadings: number;
    validReadings: number;
    invalidReadings: number;
    avgMoisture: number | null;
    minMoisture: number | null;
    maxMoisture: number | null;
    avgTemperature: number | null;
    avgHumidity: number | null;
    recentReadingsOutsideWindow?: boolean;
    recentReadings: Array<{
      recordedAt: string;
      moisture: number | null;
      temperature: number | null;
      humidity: number | null;
      status: string;
    }>;
  };
  soilMoisture: {
    currentPercent: number | null;
    lastRecordedAt: string | null;
    idealMin: number;
    idealMax: number;
    level: "low" | "ok" | "high" | "unknown";
    assessment: string;
  };
  weather: {
    recordedAt: string | null;
    temperatureC: number | null;
    humidityPct: number | null;
    rainfallMm: number | null;
    rainProbabilityPct: number | null;
    description: string | null;
    forecastRain24hMm: number | null;
    forecastMaxPopPct: number | null;
    forecastFetchedAt: string | null;
  };
  mlPrediction: {
    predictedAt: string | null;
    irrigationNeeded: boolean | null;
    label: string | null;
    confidencePct: number | null;
    recommendedMm: number | null;
    recommendedLitres: number | null;
    note: string | null;
  };
  schedules: {
    totalSessions: number;
    completedSessions: number;
    pendingSessions: number;
    missedSessions: number;
    rescheduledSessions: number;
    skippedSessions: number;
    rows: Array<{
      id: number;
      scheduledDate: string;
      scheduledTime: string;
      endTime: string | null;
      durationMinutes: number | null;
      waterLitres: number | null;
      actualWaterLitres: number | null;
      status: string;
      method: string | null;
      reason: string | null;
    }>;
  };
  waterUsage: {
    plannedLitres: number;
    completedLitres: number;
    missedLitres: number;
    usableWaterAvailableL: number | null;
    dailySupplyL: number | null;
    remainingAfterCompletedL: number | null;
    irrigationMethod: string | null;
  };
  alerts: {
    active: Array<{
      code: string;
      severity: string;
      firstTriggeredAt: string;
      lastSentAt: string | null;
      message: string;
    }>;
    resolved: Array<{
      code: string;
      severity: string;
      firstTriggeredAt: string;
      resolvedAt: string;
      message: string;
    }>;
  };
}

function round1(val: number | null | undefined): number | null {
  if (val == null || !Number.isFinite(Number(val))) return null;
  return Math.round(Number(val) * 10) / 10;
}

function round0(val: number | null | undefined): number | null {
  if (val == null || !Number.isFinite(Number(val))) return null;
  return Math.round(Number(val));
}

function fmtDate(val: string | null | undefined): string {
  if (!val) return "Not recorded";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

function moistureAssessmentText(
  level: "low" | "ok" | "high" | "unknown",
  current: number | null,
  idealMin: number,
  idealMax: number
): string {
  if (current == null || level === "unknown") {
    return `No valid soil moisture reading recorded yet (ideal range ${idealMin}%–${idealMax}%).`;
  }
  if (level === "low") {
    return `Below ideal range (${current.toFixed(1)}% vs ${idealMin}%–${idealMax}%). Crop needs irrigation.`;
  }
  if (level === "high") {
    return `Above ideal range (${current.toFixed(1)}% vs ${idealMin}%–${idealMax}%). Avoid over-watering and check drainage.`;
  }
  return `Optimal moisture (${current.toFixed(1)}% within ${idealMin}%–${idealMax}%).`;
}

export async function loadFieldReportData(
  farmerId: number,
  farmRecordId: number,
  daysInput = 7
): Promise<FieldReportData | null> {
  const periodDays = Math.min(90, Math.max(1, Math.round(Number(daysInput) || 7)));

  const rec = await queryOne<{
    id: number;
    farm_id: number;
    farm_name: string | null;
    crop_name: string | null;
    growth_stage: string | null;
    soil_type: string | null;
    location: string | null;
    farm_area: string | null;
    area_unit: string | null;
  }>(
    `SELECT id, farm_id, farm_name, crop_name, growth_stage, soil_type, location, farm_area, area_unit
       FROM crop_history
      WHERE id = $1 AND farm_id = $2
      LIMIT 1`,
    [farmRecordId, farmerId]
  );

  if (!rec) return null;

  const [
    farmerRow,
    sensorRows,
    sensorAgg,
    latestMoistureRow,
    recentSensorRows,
    latestWeather,
    latestForecast,
    latestPred,
    scheduleRows,
    infraRow,
    activeAlerts,
    resolvedAlerts,
  ] = await Promise.all([
    queryOne<{ name: string | null }>(`SELECT farmer_name AS name FROM farms WHERE id = $1 LIMIT 1`, [farmerId]).catch(() => null),
    query<{ status: string | null }>(
      `SELECT status FROM sensors WHERE farm_id = $1 AND farm_record_id = $2`,
      [farmerId, farmRecordId]
    ).catch(() => []),
    queryOne<{
      total_readings: string;
      valid_readings: string;
      invalid_readings: string;
      avg_moisture: number | null;
      min_moisture: number | null;
      max_moisture: number | null;
      avg_temp: number | null;
      avg_humidity: number | null;
    }>(
      `SELECT
          COUNT(*)::text AS total_readings,
          COUNT(*) FILTER (WHERE status = 'valid' AND COALESCE(quality_flag, 'valid') <> 'invalid')::text AS valid_readings,
          COUNT(*) FILTER (WHERE status <> 'valid' OR quality_flag = 'invalid')::text AS invalid_readings,
          AVG(moisture) FILTER (WHERE status = 'valid' AND moisture IS NOT NULL)::real AS avg_moisture,
          MIN(moisture) FILTER (WHERE status = 'valid' AND moisture IS NOT NULL)::real AS min_moisture,
          MAX(moisture) FILTER (WHERE status = 'valid' AND moisture IS NOT NULL)::real AS max_moisture,
          AVG(COALESCE(air_temperature, temperature)) FILTER (WHERE status = 'valid' AND COALESCE(air_temperature, temperature) IS NOT NULL)::real AS avg_temp,
          AVG(humidity) FILTER (WHERE status = 'valid' AND humidity IS NOT NULL)::real AS avg_humidity
         FROM sensor_readings
        WHERE farm_id = $1 AND farm_record_id = $2
          AND recorded_at >= NOW() - ($3::int * INTERVAL '1 day')`,
      [farmerId, farmRecordId, periodDays]
    ).catch(() => null),
    queryOne<{ moisture: number | null; recorded_at: string | null }>(
      `SELECT moisture, recorded_at::text
         FROM sensor_readings
        WHERE farm_id = $1 AND farm_record_id = $2 AND status = 'valid' AND moisture IS NOT NULL
        ORDER BY recorded_at DESC
        LIMIT 1`,
      [farmerId, farmRecordId]
    ).catch(() => null),
    query<{
      recorded_at: string;
      moisture: number | null;
      temp: number | null;
      humidity: number | null;
      status: string;
    }>(
      `SELECT recorded_at::text, moisture, COALESCE(air_temperature, temperature) AS temp, humidity, status
         FROM sensor_readings
        WHERE farm_id = $1 AND farm_record_id = $2
          AND recorded_at >= NOW() - ($3::int * INTERVAL '1 day')
        ORDER BY recorded_at DESC
        LIMIT 12`,
      [farmerId, farmRecordId, periodDays]
    ).catch(() => []),
    queryOne<{
      temperature: number | null;
      humidity: number | null;
      rainfall_mm: number | null;
      rain_probability: number | null;
      description: string | null;
      recorded_at: string | null;
    }>(
      `SELECT temperature, humidity, rainfall_mm, rain_probability, description, recorded_at::text
         FROM weather_records
        WHERE farm_id = $1 AND farm_record_id = $2
        ORDER BY recorded_at DESC
        LIMIT 1`,
      [farmerId, farmRecordId]
    ).catch(() => null),
    queryOne<{ payload: Record<string, unknown>; fetched_at: string | null }>(
      `SELECT payload, fetched_at::text
         FROM weather_forecast_cache
        WHERE farm_id = $1 AND farm_record_id = $2
        ORDER BY fetched_at DESC
        LIMIT 1`,
      [farmerId, farmRecordId]
    ).catch(() => null),
    queryOne<{
      irrigation_needed: boolean | null;
      prediction_label: string | null;
      confidence: number | null;
      irrigation_probability: number | null;
      irrigation_amount_mm: number | null;
      water_litres: number | null;
      note: string | null;
      created_at: string | null;
    }>(
      `SELECT irrigation_needed, prediction_label, confidence, irrigation_probability,
              irrigation_amount_mm, water_litres, note, created_at::text
         FROM ml_prediction_history
        WHERE farm_id = $1 AND farm_record_id = $2
        ORDER BY created_at DESC
        LIMIT 1`,
      [farmerId, farmRecordId]
    ).catch(() => null),
    query<{
      id: number;
      scheduled_date: string | null;
      scheduled_time: string | null;
      end_time: string | null;
      duration_minutes: number | null;
      water_litres: number | null;
      actual_water_litres: number | null;
      status: string;
      irrigation_method: string | null;
      reason: string | null;
    }>(
      `SELECT id, scheduled_date::text, scheduled_time::text, end_time::text,
              duration_minutes, water_litres, actual_water_litres, status,
              irrigation_method, reason
         FROM irrigation_schedules
        WHERE farmer_id = $1 AND farm_record_id = $2
          AND COALESCE(scheduled_date, created_at::date) >= CURRENT_DATE - $3::int
        ORDER BY scheduled_date DESC NULLS LAST, scheduled_time ASC NULLS LAST, id DESC
        LIMIT 40`,
      [farmerId, farmRecordId, periodDays]
    ).catch(() => []),
    queryOne<{
      available_water_qty: number | null;
      daily_water_supply_l: number | null;
      irrigation_method: string | null;
    }>(
      `SELECT available_water_qty, daily_water_supply_l, irrigation_method
         FROM irrigation_infrastructure
        WHERE farmer_id = $1 AND (farm_record_id = $2 OR farm_record_id IS NULL)
        ORDER BY CASE WHEN farm_record_id = $2 THEN 0 ELSE 1 END, updated_at DESC, id DESC
        LIMIT 1`,
      [farmerId, farmRecordId]
    ).catch(() => null),
    query<{
      alert_code: string;
      severity: string;
      first_triggered_at: string;
      last_sent_at: string | null;
      last_message: string | null;
    }>(
      `SELECT alert_code, severity, first_triggered_at::text, last_sent_at::text, last_message
         FROM active_field_alerts
        WHERE farmer_id = $1 AND farm_record_id = $2 AND resolved_at IS NULL
        ORDER BY last_sent_at DESC NULLS LAST`,
      [farmerId, farmRecordId]
    ).catch(() => []),
    query<{
      alert_code: string;
      severity: string;
      first_triggered_at: string;
      resolved_at: string;
      last_message: string | null;
    }>(
      `SELECT alert_code, severity, first_triggered_at::text, resolved_at::text, last_message
         FROM active_field_alerts
        WHERE farmer_id = $1 AND farm_record_id = $2 AND resolved_at IS NOT NULL
        ORDER BY resolved_at DESC
        LIMIT 15`,
      [farmerId, farmRecordId]
    ).catch(() => []),
  ]);

  // If the selected window has no sensor readings yet, fall back to latest historical readings for this farm
  let effectiveRecentRows = recentSensorRows;
  let effectiveAgg = sensorAgg;
  let recentReadingsOutsideWindow = false;
  if (effectiveRecentRows.length === 0) {
    const [allTimeAgg, latestAnyRows] = await Promise.all([
      queryOne<{
        total_readings: string;
        valid_readings: string;
        invalid_readings: string;
        avg_moisture: number | null;
        min_moisture: number | null;
        max_moisture: number | null;
        avg_temp: number | null;
        avg_humidity: number | null;
      }>(
        `SELECT
            COUNT(*)::text AS total_readings,
            COUNT(*) FILTER (WHERE status = 'valid' AND COALESCE(quality_flag, 'valid') <> 'invalid')::text AS valid_readings,
            COUNT(*) FILTER (WHERE status <> 'valid' OR quality_flag = 'invalid')::text AS invalid_readings,
            AVG(moisture) FILTER (WHERE status = 'valid' AND moisture IS NOT NULL)::real AS avg_moisture,
            MIN(moisture) FILTER (WHERE status = 'valid' AND moisture IS NOT NULL)::real AS min_moisture,
            MAX(moisture) FILTER (WHERE status = 'valid' AND moisture IS NOT NULL)::real AS max_moisture,
            AVG(COALESCE(air_temperature, temperature)) FILTER (WHERE status = 'valid' AND COALESCE(air_temperature, temperature) IS NOT NULL)::real AS avg_temp,
            AVG(humidity) FILTER (WHERE status = 'valid' AND humidity IS NOT NULL)::real AS avg_humidity
           FROM sensor_readings
          WHERE farm_id = $1 AND farm_record_id = $2`,
        [farmerId, farmRecordId]
      ).catch(() => null),
      query<{
        recorded_at: string;
        moisture: number | null;
        temp: number | null;
        humidity: number | null;
        status: string;
      }>(
        `SELECT recorded_at::text, moisture, COALESCE(air_temperature, temperature) AS temp, humidity, status
           FROM sensor_readings
          WHERE farm_id = $1 AND farm_record_id = $2
          ORDER BY recorded_at DESC
          LIMIT 12`,
        [farmerId, farmRecordId]
      ).catch(() => []),
    ]);
    if (latestAnyRows.length > 0) {
      effectiveRecentRows = latestAnyRows;
      effectiveAgg = allTimeAgg ?? sensorAgg;
      recentReadingsOutsideWindow = true;
    }
  }

  const cropName = rec.crop_name?.trim() || "Unknown Crop";
  const growthStage = rec.growth_stage?.trim() || "Unknown Stage";
  const ideal = idealMoistureRange(cropName, growthStage);
  const currentMoisture = round1(latestMoistureRow?.moisture ?? null);
  const mLevel = moistureLevel(currentMoisture, ideal);

  const fcPayload = latestForecast?.payload ?? {};
  const fcList = Array.isArray(fcPayload.list) ? (fcPayload.list as Array<{ pop?: unknown; rainMm?: unknown }>) : [];
  let forecastRain24hMm: number | null =
    typeof fcPayload.forecast_rainfall_24h === "number" ? round1(fcPayload.forecast_rainfall_24h) : null;
  let forecastMaxPopPct: number | null = null;
  if (fcList.length > 0) {
    const next24 = fcList.slice(0, 8);
    if (forecastRain24hMm == null) {
      forecastRain24hMm = round1(next24.reduce((sum, item) => sum + (Number(item.rainMm) || 0), 0));
    }
    forecastMaxPopPct = Math.round(Math.max(...next24.map((item) => Number(item.pop) || 0)) * 100);
  }
  const weatherTempFallback = typeof fcPayload.air_temperature === "number" ? fcPayload.air_temperature : null;
  const weatherHumidityFallback = typeof fcPayload.humidity === "number" ? fcPayload.humidity : null;
  const weatherDescFallback = typeof fcPayload.description === "string" ? fcPayload.description : null;

  const rawConf = latestPred?.confidence ?? latestPred?.irrigation_probability ?? null;
  const confidencePct =
    rawConf == null || !Number.isFinite(rawConf)
      ? null
      : rawConf <= 1
        ? Math.round(rawConf * 100)
        : Math.round(rawConf);

  let completedSessions = 0;
  let pendingSessions = 0;
  let missedSessions = 0;
  let rescheduledSessions = 0;
  let skippedSessions = 0;
  let plannedLitres = 0;
  let completedLitres = 0;
  let missedLitres = 0;

  for (const s of scheduleRows) {
    const st = String(s.status || "").toLowerCase();
    const qty = Number(s.water_litres ?? 0) || 0;
    const actual = Number(s.actual_water_litres ?? s.water_litres ?? 0) || 0;
    if (st === "completed") {
      completedSessions += 1;
      completedLitres += actual;
      plannedLitres += qty;
    } else if (st === "missed" || st === "not_done" || st === "overdue") {
      missedSessions += 1;
      missedLitres += qty;
      plannedLitres += qty;
    } else if (st === "rescheduled") {
      rescheduledSessions += 1;
    } else if (st === "skipped" || st === "cancelled") {
      skippedSessions += 1;
    } else {
      pendingSessions += 1;
      plannedLitres += qty;
    }
  }

  const usableWater = infraRow?.available_water_qty != null ? round0(infraRow.available_water_qty) : null;
  // available_water_qty is already maintained after irrigation completions, so never double-subtract 7-day history
  const remainingAfterCompletedL = usableWater;

  const offlineCount = sensorRows.filter((s) =>
    ["offline", "faulty", "inactive", "error"].includes((s.status || "").trim().toLowerCase())
  ).length;

  return {
    generatedAt: new Date().toISOString(),
    periodDays,
    farm: {
      farmRecordId: rec.id,
      farmName: rec.farm_name?.trim() || `Farm #${rec.id}`,
      location: rec.location?.trim() || "Not specified",
      cropName,
      growthStage,
      soilType: rec.soil_type?.trim() || "Not specified",
      area: rec.farm_area,
      areaUnit: rec.area_unit,
      farmerName: farmerRow?.name ?? null,
    },
    sensors: {
      registeredCount: sensorRows.length,
      offlineCount,
      totalReadings: Number(effectiveAgg?.total_readings ?? 0),
      validReadings: Number(effectiveAgg?.valid_readings ?? 0),
      invalidReadings: Number(effectiveAgg?.invalid_readings ?? 0),
      avgMoisture: round1(effectiveAgg?.avg_moisture),
      minMoisture: round1(effectiveAgg?.min_moisture),
      maxMoisture: round1(effectiveAgg?.max_moisture),
      avgTemperature: round1(effectiveAgg?.avg_temp),
      avgHumidity: round1(effectiveAgg?.avg_humidity),
      recentReadingsOutsideWindow,
      recentReadings: effectiveRecentRows.map((r) => ({
        recordedAt: r.recorded_at,
        moisture: round1(r.moisture),
        temperature: round1(r.temp),
        humidity: round1(r.humidity),
        status: r.status,
      })),
    },
    soilMoisture: {
      currentPercent: currentMoisture,
      lastRecordedAt: latestMoistureRow?.recorded_at ?? null,
      idealMin: ideal.min,
      idealMax: ideal.max,
      level: mLevel,
      assessment: moistureAssessmentText(mLevel, currentMoisture, ideal.min, ideal.max),
    },
    weather: {
      recordedAt: latestWeather?.recorded_at ?? latestForecast?.fetched_at ?? null,
      temperatureC: round1(latestWeather?.temperature ?? weatherTempFallback),
      humidityPct: round1(latestWeather?.humidity ?? weatherHumidityFallback),
      rainfallMm: round1(latestWeather?.rainfall_mm),
      rainProbabilityPct: round0(latestWeather?.rain_probability),
      description: latestWeather?.description ?? weatherDescFallback,
      forecastRain24hMm,
      forecastMaxPopPct,
      forecastFetchedAt: latestForecast?.fetched_at ?? null,
    },
    mlPrediction: {
      predictedAt: latestPred?.created_at ?? null,
      irrigationNeeded: latestPred?.irrigation_needed ?? null,
      label: latestPred?.prediction_label ?? null,
      confidencePct,
      recommendedMm: round1(latestPred?.irrigation_amount_mm),
      recommendedLitres: round0(latestPred?.water_litres),
      note: latestPred?.note ?? null,
    },
    schedules: {
      totalSessions: scheduleRows.length,
      completedSessions,
      pendingSessions,
      missedSessions,
      rescheduledSessions,
      skippedSessions,
      rows: scheduleRows.map((s) => ({
        id: s.id,
        scheduledDate: s.scheduled_date ? String(s.scheduled_date).slice(0, 10) : "—",
        scheduledTime: s.scheduled_time ? String(s.scheduled_time).slice(0, 5) : "—",
        endTime: s.end_time ? String(s.end_time).slice(0, 5) : null,
        durationMinutes: s.duration_minutes != null ? Math.round(s.duration_minutes) : null,
        waterLitres: round0(s.water_litres),
        actualWaterLitres: round0(s.actual_water_litres),
        status: s.status,
        method: s.irrigation_method,
        reason: s.reason,
      })),
    },
    waterUsage: {
      plannedLitres: Math.round(plannedLitres),
      completedLitres: Math.round(completedLitres),
      missedLitres: Math.round(missedLitres),
      usableWaterAvailableL: usableWater,
      dailySupplyL: infraRow?.daily_water_supply_l != null ? round0(infraRow.daily_water_supply_l) : null,
      remainingAfterCompletedL,
      irrigationMethod: infraRow?.irrigation_method ?? null,
    },
    alerts: {
      active: activeAlerts.map((a) => ({
        code: a.alert_code,
        severity: a.severity,
        firstTriggeredAt: a.first_triggered_at,
        lastSentAt: a.last_sent_at,
        message: a.last_message || a.alert_code,
      })),
      resolved: resolvedAlerts.map((a) => ({
        code: a.alert_code,
        severity: a.severity,
        firstTriggeredAt: a.first_triggered_at,
        resolvedAt: a.resolved_at,
        message: a.last_message || a.alert_code,
      })),
    },
  };
}

function csvCell(val: unknown): string {
  const s = val == null ? "" : String(val);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function csvRow(cells: unknown[]): string {
  return cells.map(csvCell).join(",");
}

export function renderFieldReportCsv(report: FieldReportData): string {
  const lines: string[] = [];

  lines.push(csvRow(["BHOOMI SMART IRRIGATION — UNIFIED FIELD REPORT"]));
  lines.push(csvRow(["Generated At", fmtDate(report.generatedAt)]));
  lines.push(csvRow(["Reporting Window", `Last ${report.periodDays} days`]));
  lines.push("");

  lines.push(csvRow(["=== SECTION 1: FARM OVERVIEW ==="]));
  lines.push(csvRow(["Field", "Value"]));
  lines.push(csvRow(["Farm Name", report.farm.farmName]));
  lines.push(csvRow(["Farm Record ID", report.farm.farmRecordId]));
  lines.push(csvRow(["Farmer", report.farm.farmerName || "Not recorded"]));
  lines.push(csvRow(["Location", report.farm.location]));
  lines.push(csvRow(["Crop", report.farm.cropName]));
  lines.push(csvRow(["Growth Stage", report.farm.growthStage]));
  lines.push(csvRow(["Soil Type", report.farm.soilType]));
  lines.push(csvRow(["Area", report.farm.area ? `${report.farm.area} ${report.farm.areaUnit || ""}`.trim() : "Not recorded"]));
  lines.push("");

  lines.push(csvRow(["=== SECTION 2: SOIL MOISTURE INFORMATION ==="]));
  lines.push(csvRow(["Metric", "Value"]));
  lines.push(csvRow(["Current Soil Moisture (%)", report.soilMoisture.currentPercent ?? "Not available"]));
  lines.push(csvRow(["Ideal Moisture Range (%)", `${report.soilMoisture.idealMin} - ${report.soilMoisture.idealMax}`]));
  lines.push(csvRow(["Condition Level", report.soilMoisture.level]));
  lines.push(csvRow(["Last Reading Time", fmtDate(report.soilMoisture.lastRecordedAt)]));
  lines.push(csvRow(["Assessment", report.soilMoisture.assessment]));
  lines.push("");

  lines.push(csvRow(["=== SECTION 3: SENSOR READINGS SUMMARY & RECENT TRENDS ==="]));
  lines.push(csvRow(["Metric", "Value"]));
  lines.push(csvRow(["Registered Sensors", report.sensors.registeredCount]));
  lines.push(csvRow(["Offline / Faulty Sensors", report.sensors.offlineCount]));
  lines.push(csvRow([report.sensors.recentReadingsOutsideWindow ? "Total Readings (Latest Available)" : `Total Readings (${report.periodDays}d)`, report.sensors.totalReadings]));
  lines.push(csvRow(["Valid Readings", report.sensors.validReadings]));
  lines.push(csvRow(["Invalid Readings", report.sensors.invalidReadings]));
  lines.push(csvRow(["Average Soil Moisture (%)", report.sensors.avgMoisture ?? "Not available"]));
  lines.push(csvRow(["Min Soil Moisture (%)", report.sensors.minMoisture ?? "Not available"]));
  lines.push(csvRow(["Max Soil Moisture (%)", report.sensors.maxMoisture ?? "Not available"]));
  lines.push(csvRow(["Average Temperature (°C)", report.sensors.avgTemperature ?? "Not available"]));
  lines.push(csvRow(["Average Humidity (%)", report.sensors.avgHumidity ?? "Not available"]));
  lines.push(csvRow(["Recorded At", "Soil Moisture (%)", "Temperature (°C)", "Humidity (%)", "Status"]));
  if (report.sensors.recentReadings.length === 0) {
    lines.push(csvRow(["No recent sensor readings in this reporting window.", "", "", "", ""]));
  } else {
    for (const r of report.sensors.recentReadings) {
      lines.push(csvRow([fmtDate(r.recordedAt), r.moisture ?? "—", r.temperature ?? "—", r.humidity ?? "—", r.status]));
    }
  }
  lines.push("");

  lines.push(csvRow(["=== SECTION 4: WEATHER & RAINFALL FORECAST ==="]));
  lines.push(csvRow(["Metric", "Value"]));
  lines.push(csvRow(["Latest Weather Observed", fmtDate(report.weather.recordedAt)]));
  lines.push(csvRow(["Temperature (°C)", report.weather.temperatureC ?? "Not available"]));
  lines.push(csvRow(["Humidity (%)", report.weather.humidityPct ?? "Not available"]));
  lines.push(csvRow(["Recorded Rainfall (mm)", report.weather.rainfallMm ?? "Not available"]));
  lines.push(csvRow(["Conditions", report.weather.description || "Not available"]));
  lines.push(csvRow(["24h Forecast Rainfall (mm)", report.weather.forecastRain24hMm ?? "Not available"]));
  lines.push(csvRow(["Max 24h Rain Probability (%)", report.weather.forecastMaxPopPct ?? report.weather.rainProbabilityPct ?? "Not available"]));
  lines.push("");

  lines.push(csvRow(["=== SECTION 5: LATEST ML IRRIGATION PREDICTION & RECOMMENDATION ==="]));
  lines.push(csvRow(["Metric", "Value"]));
  lines.push(csvRow(["Predicted At", fmtDate(report.mlPrediction.predictedAt)]));
  lines.push(csvRow(["Irrigation Needed", report.mlPrediction.irrigationNeeded == null ? "Not available" : report.mlPrediction.irrigationNeeded ? "Yes" : "No"]));
  lines.push(csvRow(["Prediction Label", report.mlPrediction.label || "Not available"]));
  lines.push(csvRow(["Confidence (%)", report.mlPrediction.confidencePct ?? "Not available"]));
  lines.push(csvRow(["Recommended Depth (mm)", report.mlPrediction.recommendedMm ?? "Not available"]));
  lines.push(csvRow(["Recommended Volume (L)", report.mlPrediction.recommendedLitres ?? "Not available"]));
  lines.push(csvRow(["Notes", report.mlPrediction.note || "None"]));
  lines.push("");

  lines.push(csvRow([`=== SECTION 6: IRRIGATION SCHEDULE & COMPLETION (${report.periodDays} DAYS) ===`]));
  lines.push(csvRow(["Total Sessions", report.schedules.totalSessions, "Completed", report.schedules.completedSessions, "Pending", report.schedules.pendingSessions, "Missed", report.schedules.missedSessions, "Rescheduled", report.schedules.rescheduledSessions]));
  lines.push(csvRow(["Date", "Start Time", "End Time", "Duration (min)", "Planned Water (L)", "Actual Water (L)", "Method", "Status", "Reason"]));
  if (report.schedules.rows.length === 0) {
    lines.push(csvRow(["No irrigation sessions recorded in this period.", "", "", "", "", "", "", "", ""]));
  } else {
    for (const s of report.schedules.rows) {
      lines.push(csvRow([
        s.scheduledDate,
        s.scheduledTime,
        s.endTime ?? "—",
        s.durationMinutes ?? "—",
        s.waterLitres ?? "—",
        s.actualWaterLitres ?? "—",
        s.method ?? "—",
        s.status,
        s.reason ?? "",
      ]));
    }
  }
  lines.push("");

  lines.push(csvRow(["=== SECTION 7: WATER USAGE SUMMARY ==="]));
  lines.push(csvRow(["Metric", "Value"]));
  lines.push(csvRow(["Total Planned Water (L)", report.waterUsage.plannedLitres]));
  lines.push(csvRow(["Completed Water Applied (L)", report.waterUsage.completedLitres]));
  lines.push(csvRow(["Missed Water Volume (L)", report.waterUsage.missedLitres]));
  lines.push(csvRow(["Configured Usable Water Available (L)", report.waterUsage.usableWaterAvailableL ?? "Not configured"]));
  lines.push(csvRow(["Daily Water Supply (L)", report.waterUsage.dailySupplyL ?? "Not configured"]));
  lines.push(csvRow(["Remaining Available Water After Completed (L)", report.waterUsage.remainingAfterCompletedL ?? "Not available"]));
  lines.push(csvRow(["Irrigation Method", report.waterUsage.irrigationMethod || "Not specified"]));
  lines.push("");

  lines.push(csvRow(["=== SECTION 8: ACTIVE & RESOLVED FIELD ALERTS ==="]));
  lines.push(csvRow(["State", "Alert Code", "Severity", "Triggered At", "Sent / Resolved At", "Message"]));
  if (report.alerts.active.length === 0 && report.alerts.resolved.length === 0) {
    lines.push(csvRow(["None", "—", "—", "—", "—", "No active or resolved alerts for this farm."]));
  } else {
    for (const a of report.alerts.active) {
      lines.push(csvRow(["Active", a.code, a.severity, fmtDate(a.firstTriggeredAt), fmtDate(a.lastSentAt), a.message]));
    }
    for (const a of report.alerts.resolved) {
      lines.push(csvRow(["Resolved", a.code, a.severity, fmtDate(a.firstTriggeredAt), fmtDate(a.resolvedAt), a.message]));
    }
  }

  return lines.join("\r\n");
}

function pdfSafe(text: unknown): string {
  const raw = text == null ? "-" : String(text);
  // Map common punctuation to WinAnsi/ASCII equivalents before stripping unsupported glyphs
  return raw
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u00b7/g, "|")
    .replace(/\u2022/g, "*")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ");
}

function getLastAutoTableY(doc: jsPDF, fallbackY: number): number {
  const docAny = doc as unknown as { lastAutoTable?: { finalY?: number } };
  return typeof docAny.lastAutoTable?.finalY === "number" ? docAny.lastAutoTable.finalY : fallbackY;
}

export function renderFieldReportPdf(report: FieldReportData): Uint8Array {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 14;

  // Header Banner
  doc.setFillColor(27, 94, 32); // #1b5e20
  doc.rect(0, 0, pageW, 28, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.text("BHOOMI Smart Irrigation System", margin, 12);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(
    pdfSafe(`Unified Field Report  |  ${report.farm.farmName}  |  Last ${report.periodDays} Days`),
    margin,
    19
  );
  doc.setFontSize(8.5);
  doc.text(pdfSafe(`Generated: ${fmtDate(report.generatedAt)}`), margin, 24.5);

  let y = 34;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > 278) {
      doc.addPage();
      y = 16;
    }
  };

  const sectionHeading = (title: string) => {
    ensureSpace(16);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(27, 94, 32);
    doc.text(pdfSafe(title), margin, y);
    y += 2.5;
  };

  // 1. Farm & Soil Moisture Summary
  sectionHeading("1. Farm Profile & Soil Moisture Status");
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: "grid",
    headStyles: { fillColor: [27, 94, 32], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [30, 30, 30] },
    head: [["Field", "Details", "Soil Moisture & Condition", "Status"]],
    body: [
      [
        "Farm / Farmer",
        pdfSafe(`${report.farm.farmName}${report.farm.farmerName ? ` (${report.farm.farmerName})` : ""}`),
        "Current Moisture",
        report.soilMoisture.currentPercent != null ? `${report.soilMoisture.currentPercent}%` : "Not recorded",
      ],
      [
        "Crop & Stage",
        pdfSafe(`${report.farm.cropName} - ${report.farm.growthStage}`),
        "Ideal Range",
        `${report.soilMoisture.idealMin}% - ${report.soilMoisture.idealMax}%`,
      ],
      [
        "Location & Soil",
        pdfSafe(`${report.farm.location} | ${report.farm.soilType}`),
        "Moisture Level",
        pdfSafe(report.soilMoisture.level.toUpperCase()),
      ],
      [
        "Field Area",
        pdfSafe(report.farm.area ? `${report.farm.area} ${report.farm.areaUnit || ""}`.trim() : "Not recorded"),
        "Assessment",
        pdfSafe(report.soilMoisture.assessment),
      ],
    ],
  });
  y = getLastAutoTableY(doc, y + 30) + 7;

  // 2. Sensor Summary, Weather & ML Prediction
  sectionHeading("2. Sensor Summary, Weather Forecast & ML Prediction");
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: "grid",
    headStyles: { fillColor: [46, 125, 50], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [30, 30, 30] },
    head: [["Sensor Health & Trends", "Value", "Weather & ML Prediction", "Value"]],
    body: [
      [
        "Registered / Offline Sensors",
        `${report.sensors.registeredCount} total / ${report.sensors.offlineCount} offline`,
        "Latest Temp / Humidity",
        `${report.weather.temperatureC != null ? `${report.weather.temperatureC} °C` : "-"} / ${report.weather.humidityPct != null ? `${report.weather.humidityPct}%` : "-"}`,
      ],
      [
        report.sensors.recentReadingsOutsideWindow ? "Readings (All-Time)" : `Readings (${report.periodDays}d)`,
        `${report.sensors.totalReadings} (${report.sensors.validReadings} valid, ${report.sensors.invalidReadings} invalid)`,
        "24h Forecast Rain",
        `${report.weather.forecastRain24hMm != null ? `${report.weather.forecastRain24hMm} mm` : "-"} (POP ${report.weather.forecastMaxPopPct ?? report.weather.rainProbabilityPct ?? "-"}%)`,
      ],
      [
        "Avg / Min / Max Moisture",
        `${report.sensors.avgMoisture ?? "-"}% / ${report.sensors.minMoisture ?? "-"}% / ${report.sensors.maxMoisture ?? "-"}%`,
        "ML Irrigation Decision",
        report.mlPrediction.irrigationNeeded == null
          ? "No prediction yet"
          : `${report.mlPrediction.irrigationNeeded ? "IRRIGATION NEEDED" : "NOT REQUIRED"}${report.mlPrediction.confidencePct != null ? ` (${report.mlPrediction.confidencePct}%)` : ""}`,
      ],
      [
        "Avg Sensor Temp / Humidity",
        `${report.sensors.avgTemperature ?? "-"} °C / ${report.sensors.avgHumidity ?? "-"}%`,
        "ML Recommended Volume",
        report.mlPrediction.recommendedLitres != null
          ? `${report.mlPrediction.recommendedLitres.toLocaleString("en-IN")} L${report.mlPrediction.recommendedMm != null ? ` (${report.mlPrediction.recommendedMm} mm)` : ""}`
          : "Not available",
      ],
    ],
  });
  y = getLastAutoTableY(doc, y + 32) + 7;

  // 3. Water Usage Summary
  sectionHeading("3. Water Usage & Schedule Summary");
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: "grid",
    headStyles: { fillColor: [27, 94, 32], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [30, 30, 30] },
    head: [["Planned Water", "Completed Applied", "Missed Water", "Available Capacity", "Sessions Breakdown"]],
    body: [
      [
        `${report.waterUsage.plannedLitres.toLocaleString("en-IN")} L`,
        `${report.waterUsage.completedLitres.toLocaleString("en-IN")} L`,
        `${report.waterUsage.missedLitres.toLocaleString("en-IN")} L`,
        report.waterUsage.usableWaterAvailableL != null
          ? `${report.waterUsage.usableWaterAvailableL.toLocaleString("en-IN")} L`
          : "Not configured",
        `${report.schedules.completedSessions} done | ${report.schedules.pendingSessions} pending | ${report.schedules.missedSessions} missed`,
      ],
    ],
  });
  y = getLastAutoTableY(doc, y + 20) + 7;

  // 4. Recent Sensor Readings Table
  sectionHeading(
    report.sensors.recentReadingsOutsideWindow
      ? "4. Recent Sensor Readings (Latest Available)"
      : `4. Recent Sensor Readings (${report.periodDays}-Day Window)`
  );
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: "striped",
    headStyles: { fillColor: [56, 142, 60], textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8 },
    head: [["Timestamp", "Soil Moisture (%)", "Temp (°C)", "Humidity (%)", "Status"]],
    body:
      report.sensors.recentReadings.length === 0
        ? [["No sensor readings recorded yet.", "-", "-", "-", "-"]]
        : report.sensors.recentReadings.slice(0, 10).map((r) => [
            pdfSafe(fmtDate(r.recordedAt)),
            r.moisture != null ? String(r.moisture) : "-",
            r.temperature != null ? String(r.temperature) : "-",
            r.humidity != null ? String(r.humidity) : "-",
            pdfSafe(r.status),
          ]),
  });
  y = getLastAutoTableY(doc, y + 25) + 7;

  // 5. Irrigation Schedule Table
  sectionHeading(`5. Irrigation Schedule Sessions (${report.periodDays}-Day Window)`);
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: "striped",
    headStyles: { fillColor: [27, 94, 32], textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8 },
    head: [["Date", "Time", "Duration", "Water (L)", "Method", "Status"]],
    body:
      report.schedules.rows.length === 0
        ? [["No irrigation schedule sessions found in this period.", "-", "-", "-", "-", "-"]]
        : report.schedules.rows.slice(0, 15).map((s) => [
            pdfSafe(s.scheduledDate),
            pdfSafe(s.endTime ? `${s.scheduledTime}-${s.endTime}` : s.scheduledTime),
            s.durationMinutes != null ? `${s.durationMinutes} min` : "-",
            s.waterLitres != null ? s.waterLitres.toLocaleString("en-IN") : "-",
            pdfSafe(s.method || report.waterUsage.irrigationMethod || "-"),
            pdfSafe(s.status),
          ]),
  });
  y = getLastAutoTableY(doc, y + 25) + 7;

  // 6. Active & Resolved Field Alerts
  sectionHeading("6. Active & Resolved Field Alerts");
  const alertRows: string[][] = [];
  for (const a of report.alerts.active) {
    alertRows.push(["ACTIVE", pdfSafe(a.code), pdfSafe(a.severity), pdfSafe(fmtDate(a.firstTriggeredAt)), pdfSafe(a.message)]);
  }
  for (const a of report.alerts.resolved.slice(0, 8)) {
    alertRows.push(["RESOLVED", pdfSafe(a.code), pdfSafe(a.severity), pdfSafe(fmtDate(a.resolvedAt)), pdfSafe(a.message)]);
  }
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: "grid",
    headStyles: { fillColor: [183, 28, 28], textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 7.5 },
    columnStyles: { 4: { cellWidth: 78 } },
    head: [["State", "Alert Code", "Severity", "Timestamp", "Details"]],
    body:
      alertRows.length === 0
        ? [["CLEAR", "-", "-", "-", "No active or resolved field alerts recorded for this farm."]]
        : alertRows,
  });

  // Page footer on all pages
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(110, 110, 110);
    doc.text(
      `BHOOMI Smart Irrigation | ${pdfSafe(report.farm.farmName)} | Page ${i} of ${pageCount}`,
      margin,
      290
    );
  }

  return new Uint8Array(doc.output("arraybuffer"));
}
