import { query, queryOne } from "@/lib/db";
import type { JsonObj } from "@/lib/aiChat";

function asObj(v: unknown): JsonObj {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as JsonObj) : {};
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function toPosInt(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Loads farm, sensor, weather, prediction, water infrastructure, generated schedule,
 * and session tracking data from PostgreSQL for the authenticated farmer, then merges
 * with any fresher live UI context sent by the client.
 */
export async function loadFarmerAiContext(farmerId: number, clientContext: JsonObj): Promise<JsonObj> {
  const ctx = { ...clientContext };
  const clientFarm = asObj(ctx.farm);
  const clientInputs = asObj(ctx.inputs ?? ctx.features ?? ctx.inputConditions);

  let farmRecordId =
    toPosInt(ctx.farmRecordId) ??
    toPosInt(clientFarm.id) ??
    toPosInt(clientInputs.farm_record_id);

  // 1. All registered farms/crops + selected farm (crop_history + farms)
  type CropRow = {
    id: number;
    farm_name: string | null;
    crop_name: string | null;
    growth_stage: string | null;
    soil_type: string | null;
    farm_area: string | number | null;
    area_unit: string | null;
    location: string | null;
    planting_date: string | null;
  };
  let allCropRows: CropRow[] = [];
  let farmRow: CropRow | null = null;
  try {
    allCropRows = await query<CropRow>(
      `SELECT id, farm_name, crop_name, growth_stage, soil_type, farm_area, area_unit, location, planting_date
         FROM crop_history
        WHERE farm_id = $1
        ORDER BY COALESCE(NULLIF(planting_date, ''), NULL) DESC NULLS LAST, created_at DESC, id DESC`,
      [farmerId]
    );
    if (farmRecordId) {
      farmRow = allCropRows.find((r) => r.id === farmRecordId) ?? null;
    }
    if (!farmRow && allCropRows.length > 0) {
      farmRow = allCropRows[0];
      farmRecordId = farmRow.id;
    }
  } catch {
    allCropRows = [];
    farmRow = null;
  }

  type AccountFarmRow = {
    farmer_name: string | null;
    farm_name: string | null;
    farm_location: string | null;
    village: string | null;
    district: string | null;
    state: string | null;
    crop_name: string | null;
    growth_stage: string | null;
    soil_type: string | null;
    farm_area: string | null;
    area_unit: string | null;
    planting_date: string | null;
  };
  let accountRow: AccountFarmRow | null = null;
  try {
    accountRow = await queryOne<AccountFarmRow>(
      `SELECT farmer_name, farm_name, farm_location, village, district, state, crop_name, growth_stage, soil_type, farm_area, area_unit, planting_date
         FROM farms
        WHERE id = $1
        LIMIT 1`,
      [farmerId]
    );
  } catch {
    accountRow = null;
  }

  const defaultLocation = accountRow
    ? [...new Set([accountRow.farm_location, accountRow.village, accountRow.district, accountRow.state].map((p) => (p || "").trim()).filter(Boolean))].join(", ") || null
    : null;

  const farmDedupKey = (r: {
    farm_name?: string | null;
    location?: string | null;
    crop_name?: string | null;
    soil_type?: string | null;
    planting_date?: string | null;
    growth_stage?: string | null;
  }) =>
    [r.farm_name, r.location, r.crop_name, r.soil_type, r.planting_date, r.growth_stage]
      .map((v) => (v || "").trim().toLowerCase())
      .join("|");

  let combinedFarms: CropRow[] = [...allCropRows];
  if (accountRow && (accountRow.farm_name || accountRow.crop_name)) {
    const accountAsCrop: CropRow = {
      id: 0,
      farm_name: accountRow.farm_name || null,
      crop_name: accountRow.crop_name || null,
      growth_stage: accountRow.growth_stage || null,
      soil_type: accountRow.soil_type || null,
      farm_area: accountRow.farm_area || null,
      area_unit: accountRow.area_unit || null,
      location: defaultLocation,
      planting_date: accountRow.planting_date || null,
    };
    const ak = farmDedupKey(accountAsCrop);
    if (!combinedFarms.some((r) => farmDedupKey(r) === ak)) {
      combinedFarms = [accountAsCrop, ...combinedFarms];
    }
  }
  const seenFarms = new Set<string>();
  combinedFarms = combinedFarms.filter((r) => {
    const k = farmDedupKey(r);
    if (seenFarms.has(k)) return false;
    seenFarms.add(k);
    return true;
  });

  if (accountRow?.farmer_name && !ctx.farmerName) {
    ctx.farmerName = accountRow.farmer_name;
  }
  ctx.totalFarmsCount = combinedFarms.length;
  ctx.allFarms = combinedFarms.map((r) => ({
    id: r.id,
    farm_name: r.farm_name,
    crop_name: r.crop_name,
    growth_stage: r.growth_stage,
    soil_type: r.soil_type,
    farm_area: r.farm_area,
    area_unit: r.area_unit,
    location: r.location,
    planting_date: r.planting_date,
    is_currently_selected: farmRecordId != null ? r.id === farmRecordId : false,
  }));

  const mergedFarm: JsonObj = {
    ...(accountRow
      ? {
          farm_name: accountRow.farm_name || null,
          crop_name: accountRow.crop_name || null,
          growth_stage: accountRow.growth_stage || null,
          soil_type: accountRow.soil_type || null,
          farm_area: accountRow.farm_area || null,
          area_unit: accountRow.area_unit || null,
          location: defaultLocation,
        }
      : {}),
    ...(farmRow ?? {}),
    ...clientFarm,
  };
  if (farmRecordId && ctx.farmRecordId == null) ctx.farmRecordId = farmRecordId;
  if (Object.keys(mergedFarm).length > 0) ctx.farm = mergedFarm;
  if (!ctx.farmName && mergedFarm.farm_name) ctx.farmName = mergedFarm.farm_name;
  if (!ctx.cropType && mergedFarm.crop_name) ctx.cropType = mergedFarm.crop_name;

  // 2. Latest sensor reading (soil moisture, temp, pH, EC)
  try {
    const sensorRow = await queryOne<{
      moisture: number | null;
      soil_temperature: number | null;
      air_temperature: number | null;
      temperature: number | null;
      humidity: number | null;
      rainfall: number | null;
      recorded_at: string | null;
      raw_payload: JsonObj | null;
    }>(
      farmRecordId
        ? `SELECT moisture, soil_temperature, air_temperature, temperature, humidity, rainfall, recorded_at::text, raw_payload
             FROM sensor_readings
            WHERE farm_id = $1 AND (farm_record_id = $2 OR farm_record_id IS NULL) AND status = 'valid'
            ORDER BY (farm_record_id IS NOT NULL) DESC, recorded_at DESC
            LIMIT 1`
        : `SELECT moisture, soil_temperature, air_temperature, temperature, humidity, rainfall, recorded_at::text, raw_payload
             FROM sensor_readings
            WHERE farm_id = $1 AND status = 'valid'
            ORDER BY recorded_at DESC
            LIMIT 1`,
      farmRecordId ? [farmerId, farmRecordId] : [farmerId]
    );
    if (sensorRow) {
      if (ctx.soilMoisture == null && sensorRow.moisture != null) {
        ctx.soilMoisture = sensorRow.moisture;
      }
      if (!ctx.sensorRecordedAt && sensorRow.recorded_at) {
        ctx.sensorRecordedAt = sensorRow.recorded_at;
      }
      const payload = asObj(sensorRow.raw_payload);
      ctx.features = {
        ...(sensorRow.soil_temperature != null ? { soil_temperature: sensorRow.soil_temperature } : {}),
        ...(payload.soil_ph != null ? { soil_ph: payload.soil_ph } : {}),
        ...(payload.soil_ec != null ? { soil_ec: payload.soil_ec } : {}),
        ...clientInputs,
      };
    }
  } catch {
    // Non-fatal: keep client context
  }

  // 3. Weather & 24h forecast
  try {
    const clientWeather = asObj(ctx.weatherData ?? ctx.weather);
    if (Object.keys(clientWeather).length === 0) {
      const fcRow = await queryOne<{ payload: JsonObj; fetched_at: string }>(
        farmRecordId
          ? `SELECT payload, fetched_at::text
               FROM weather_forecast_cache
              WHERE farm_id = $1 AND (farm_record_id = $2 OR farm_record_id IS NULL)
              ORDER BY (farm_record_id IS NOT NULL) DESC, fetched_at DESC
              LIMIT 1`
          : `SELECT payload, fetched_at::text
               FROM weather_forecast_cache
              WHERE farm_id = $1
              ORDER BY fetched_at DESC
              LIMIT 1`,
        farmRecordId ? [farmerId, farmRecordId] : [farmerId]
      );
      const fcPayload = asObj(fcRow?.payload);
      const currentWeather = asObj(fcPayload.current ?? fcPayload);
      const weatherRow = await queryOne<{
        temperature: number | null;
        humidity: number | null;
        wind_speed: number | null;
        rainfall_mm: number | null;
        city: string | null;
        provider: string | null;
        recorded_at: string | null;
      }>(
        farmRecordId
          ? `SELECT temperature, humidity, wind_speed, rainfall_mm, city, provider, recorded_at::text
               FROM weather_records
              WHERE farm_id = $1 AND (farm_record_id = $2 OR farm_record_id IS NULL)
              ORDER BY (farm_record_id IS NOT NULL) DESC, recorded_at DESC
              LIMIT 1`
          : `SELECT temperature, humidity, wind_speed, rainfall_mm, city, provider, recorded_at::text
               FROM weather_records
              WHERE farm_id = $1
              ORDER BY recorded_at DESC
              LIMIT 1`,
        farmRecordId ? [farmerId, farmRecordId] : [farmerId]
      );
      if (fcRow || weatherRow) {
        ctx.weatherData = {
          air_temperature: fcPayload.air_temperature ?? currentWeather.temp ?? weatherRow?.temperature ?? null,
          air_humidity: fcPayload.air_humidity ?? currentWeather.humidity ?? weatherRow?.humidity ?? null,
          wind_speed: fcPayload.wind_speed ?? currentWeather.wind_speed ?? weatherRow?.wind_speed ?? null,
          rainfall_today: fcPayload.rainfall_today ?? weatherRow?.rainfall_mm ?? null,
          forecast_rainfall_24h: fcPayload.forecast_rainfall_24h ?? null,
          forecast_temperature: fcPayload.forecast_temperature ?? null,
          et0_mm: fcPayload.et0_mm ?? null,
          location: weatherRow?.city ?? mergedFarm.location ?? null,
          source: fcPayload.source ?? weatherRow?.provider ?? null,
          fetched_at: fcRow?.fetched_at ?? weatherRow?.recorded_at ?? null,
        };
      }
    }
  } catch {
    // Non-fatal
  }

  // 4. Latest ML prediction (if not passed live by client)
  try {
    const hasClientMl =
      Object.keys(asObj(ctx.mlResult)).length > 0 ||
      Object.keys(asObj(asObj(ctx.result).ml)).length > 0;
    if (!hasClientMl) {
      const predRow = await queryOne<{
        crop_type: string | null;
        irrigation_needed: boolean | null;
        prediction_label: string | null;
        confidence: number | null;
        probabilities: JsonObj | null;
        irrigation_amount_mm: number | null;
        water_litres: number | null;
        irrigation_probability: number | null;
        note: string | null;
        created_at: string;
      }>(
        farmRecordId
          ? `SELECT crop_type, irrigation_needed, prediction_label, confidence, probabilities,
                    irrigation_amount_mm, water_litres, irrigation_probability, note, created_at::text
               FROM ml_prediction_history
              WHERE farm_id = $1 AND (farm_record_id = $2 OR farm_record_id IS NULL)
              ORDER BY (farm_record_id IS NOT NULL) DESC, created_at DESC
              LIMIT 1`
          : `SELECT crop_type, irrigation_needed, prediction_label, confidence, probabilities,
                    irrigation_amount_mm, water_litres, irrigation_probability, note, created_at::text
               FROM ml_prediction_history
              WHERE farm_id = $1
              ORDER BY created_at DESC
              LIMIT 1`,
        farmRecordId ? [farmerId, farmRecordId] : [farmerId]
      );
      if (predRow) {
        ctx.mlResult = {
          irrigation_required: predRow.irrigation_needed,
          label: predRow.prediction_label,
          confidence: predRow.confidence,
          irrigation_probability: predRow.irrigation_probability,
          irrigation_amount_mm: predRow.irrigation_amount_mm,
          water_litres: predRow.water_litres,
          probabilities: predRow.probabilities,
          note: predRow.note,
          predictedAt: predRow.created_at,
        };
      }
    }
  } catch {
    // Non-fatal
  }

  // 5. Water availability / infrastructure
  try {
    if (Object.keys(asObj(ctx.waterAvailability)).length === 0) {
      const infra = await queryOne<JsonObj>(
        farmRecordId
          ? `SELECT water_source, available_water_qty, water_storage_capacity, tank_water_level,
                    daily_water_supply_l, water_flow_rate_lpm, available_pumping_hours_per_day,
                    irrigation_system_type, irrigation_efficiency, pump_capacity_hp
               FROM irrigation_infrastructure
              WHERE farmer_id = $1 AND (farm_record_id = $2 OR farm_record_id IS NULL)
              ORDER BY (farm_record_id IS NOT NULL) DESC, updated_at DESC
              LIMIT 1`
          : `SELECT water_source, available_water_qty, water_storage_capacity, tank_water_level,
                    daily_water_supply_l, water_flow_rate_lpm, available_pumping_hours_per_day,
                    irrigation_system_type, irrigation_efficiency, pump_capacity_hp
               FROM irrigation_infrastructure
              WHERE farmer_id = $1
              ORDER BY updated_at DESC
              LIMIT 1`,
        farmRecordId ? [farmerId, farmRecordId] : [farmerId]
      );
      if (infra) ctx.waterAvailability = infra;
    }
  } catch {
    // Non-fatal
  }

  // 6. Generated irrigation schedule & session tracking counts (completed, missed/overdue, pending)
  try {
    const clientSched = asObj(ctx.scheduleResult ?? ctx.schedule);
    if (Object.keys(clientSched).length === 0) {
      const latestRun = farmRecordId
        ? await queryOne<JsonObj>(
            `SELECT optimize_date::text, summary, daily_frequency, total_water_litres,
                    total_duration_minutes, recommended_water_litres, water_available_litres,
                    remaining_water_litres, water_deficit_litres, rain_action, forecast_rain_mm,
                    rain_explanation, irrigation_method, flow_rate_lpm
               FROM irrigation_schedule_runs
              WHERE farmer_id = $1 AND farm_record_id = $2
              ORDER BY optimize_date DESC, updated_at DESC
              LIMIT 1`,
            [farmerId, farmRecordId]
          ).catch(() => null)
        : null;

      const slotRows = await query<JsonObj>(
        farmRecordId
          ? `SELECT id, scheduled_date::text, scheduled_time::text, end_time::text, duration_minutes,
                    water_litres AS water_quantity_litres, irrigation_amount_mm AS water_quantity_mm,
                    irrigation_method, status, priority, reason, weather_consideration,
                    weather_adjustment_reason, missed_reason
               FROM irrigation_schedules
              WHERE farmer_id = $1 AND (farm_record_id = $2 OR farm_record_id IS NULL)
              ORDER BY scheduled_date DESC, scheduled_time ASC
              LIMIT 12`
          : `SELECT id, scheduled_date::text, scheduled_time::text, end_time::text, duration_minutes,
                    water_litres AS water_quantity_litres, irrigation_amount_mm AS water_quantity_mm,
                    irrigation_method, status, priority, reason, weather_consideration,
                    weather_adjustment_reason, missed_reason
               FROM irrigation_schedules
              WHERE farmer_id = $1
              ORDER BY scheduled_date DESC, scheduled_time ASC
              LIMIT 12`,
        farmRecordId ? [farmerId, farmRecordId] : [farmerId]
      );

      if (latestRun || slotRows.length > 0) {
        ctx.scheduleResult = {
          ...(latestRun ?? {}),
          rain_adjustment: latestRun?.rain_action
            ? {
                action: latestRun.rain_action,
                forecastRainMm: latestRun.forecast_rain_mm,
                explanation: latestRun.rain_explanation,
              }
            : null,
          slots: slotRows,
        };
      }
    }

    if (!ctx.scheduleStats) {
      const statsRow = await queryOne<JsonObj>(
        farmRecordId
          ? `SELECT
               COUNT(*)::int AS total_sessions,
               COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
               COUNT(*) FILTER (WHERE status IN ('missed','not_done','overdue'))::int AS missed_or_overdue,
               COUNT(*) FILTER (WHERE status IN ('pending','scheduled','confirmed','suggested'))::int AS pending,
               COUNT(*) FILTER (WHERE status = 'rescheduled')::int AS rescheduled
             FROM irrigation_schedules
             WHERE farmer_id = $1 AND (farm_record_id = $2 OR farm_record_id IS NULL)`
          : `SELECT
               COUNT(*)::int AS total_sessions,
               COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
               COUNT(*) FILTER (WHERE status IN ('missed','not_done','overdue'))::int AS missed_or_overdue,
               COUNT(*) FILTER (WHERE status IN ('pending','scheduled','confirmed','suggested'))::int AS pending,
               COUNT(*) FILTER (WHERE status = 'rescheduled')::int AS rescheduled
             FROM irrigation_schedules
             WHERE farmer_id = $1`,
        farmRecordId ? [farmerId, farmRecordId] : [farmerId]
      );
      if (statsRow) ctx.scheduleStats = statsRow;
    }

    if (asArray(ctx.overdueSchedules).length === 0) {
      const overdueRows = await query<JsonObj>(
        farmRecordId
          ? `SELECT id, farm_record_id, crop_name, scheduled_date::text, scheduled_time::text,
                    status, water_litres, missed_reason, notes
               FROM irrigation_schedules
              WHERE farmer_id = $1 AND (farm_record_id = $2 OR farm_record_id IS NULL)
                AND (
                  status IN ('missed','not_done','overdue')
                  OR (status IN ('pending','scheduled','confirmed','suggested')
                      AND (scheduled_date < CURRENT_DATE
                           OR (scheduled_date = CURRENT_DATE AND scheduled_time < LOCALTIME)))
                )
              ORDER BY scheduled_date DESC, scheduled_time DESC
              LIMIT 8`
          : `SELECT id, farm_record_id, crop_name, scheduled_date::text, scheduled_time::text,
                    status, water_litres, missed_reason, notes
               FROM irrigation_schedules
              WHERE farmer_id = $1
                AND (
                  status IN ('missed','not_done','overdue')
                  OR (status IN ('pending','scheduled','confirmed','suggested')
                      AND (scheduled_date < CURRENT_DATE
                           OR (scheduled_date = CURRENT_DATE AND scheduled_time < LOCALTIME)))
                )
              ORDER BY scheduled_date DESC, scheduled_time DESC
              LIMIT 8`,
        farmRecordId ? [farmerId, farmRecordId] : [farmerId]
      );
      if (overdueRows.length > 0) ctx.overdueSchedules = overdueRows;
    }

    if (asArray(ctx.historyEvents).length === 0) {
      const eventRows = await query<{
        started_at: string | null;
        duration_min: number | null;
        water_quantity_litres: number | null;
        status: string | null;
        source: string | null;
        not_irrigated_yet: boolean | null;
      }>(
        farmRecordId
          ? `SELECT started_at::text, duration_min, water_quantity_litres, status, source, not_irrigated_yet
               FROM irrigation_events
              WHERE farm_id = $1 AND (farm_record_id = $2 OR farm_record_id IS NULL)
              ORDER BY started_at DESC NULLS LAST, created_at DESC
              LIMIT 8`
          : `SELECT started_at::text, duration_min, water_quantity_litres, status, source, not_irrigated_yet
               FROM irrigation_events
              WHERE farm_id = $1
              ORDER BY started_at DESC NULLS LAST, created_at DESC
              LIMIT 8`,
        farmRecordId ? [farmerId, farmRecordId] : [farmerId]
      ).catch(() => []);
      if (eventRows.length > 0) {
        ctx.historyEvents = eventRows.map((ev) => ({
          date: ev.started_at ? ev.started_at.slice(0, 10) : null,
          time: ev.started_at && ev.started_at.length >= 16 ? ev.started_at.slice(11, 16) : null,
          water_quantity_litres: ev.water_quantity_litres,
          duration_min: ev.duration_min,
          status: ev.status,
          source: ev.source,
          not_irrigated_yet: ev.not_irrigated_yet,
        }));
      }
    }
  } catch {
    // Non-fatal
  }

  return ctx;
}
