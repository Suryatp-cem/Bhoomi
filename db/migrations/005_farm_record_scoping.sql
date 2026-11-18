-- Migration 005: associate sensors/readings/weather with individual farm records (crop_history)
-- Safe/additive: adds nullable farm_record_id, backfills only when unambiguous (exactly 1 crop_history per farm_id).
-- Existing rows are NEVER deleted or reassigned incorrectly. Multi-record accounts keep farm_record_id NULL
-- until data is recorded/managed for a specific selected farm record via the app.

ALTER TABLE sensors ADD COLUMN IF NOT EXISTS farm_record_id INTEGER REFERENCES crop_history(id) ON DELETE CASCADE;
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS farm_record_id INTEGER REFERENCES crop_history(id) ON DELETE CASCADE;
ALTER TABLE weather_records ADD COLUMN IF NOT EXISTS farm_record_id INTEGER REFERENCES crop_history(id) ON DELETE CASCADE;
ALTER TABLE weather_forecast_cache ADD COLUMN IF NOT EXISTS farm_record_id INTEGER REFERENCES crop_history(id) ON DELETE CASCADE;

-- Unambiguous backfill: only where the farmer account has exactly one farm/crop record.
WITH single AS (
  SELECT farm_id, MIN(id) AS rid
  FROM crop_history
  GROUP BY farm_id
  HAVING COUNT(*) = 1
)
UPDATE sensors s SET farm_record_id = single.rid
FROM single WHERE s.farm_id = single.farm_id AND s.farm_record_id IS NULL;

WITH single AS (
  SELECT farm_id, MIN(id) AS rid
  FROM crop_history
  GROUP BY farm_id
  HAVING COUNT(*) = 1
)
UPDATE sensor_readings r SET farm_record_id = single.rid
FROM single WHERE r.farm_id = single.farm_id AND r.farm_record_id IS NULL;

WITH single AS (
  SELECT farm_id, MIN(id) AS rid
  FROM crop_history
  GROUP BY farm_id
  HAVING COUNT(*) = 1
)
UPDATE weather_records w SET farm_record_id = single.rid
FROM single WHERE w.farm_id = single.farm_id AND w.farm_record_id IS NULL;

-- weather_forecast_cache: allow per-record cache rows alongside legacy (farm_id-only) row.
-- Existing PK is (farm_id). Replace with unique coverage for legacy and per-record.
ALTER TABLE weather_forecast_cache DROP CONSTRAINT IF EXISTS weather_forecast_cache_pkey;
CREATE UNIQUE INDEX IF NOT EXISTS weather_forecast_cache_farm_legacy_uidx
  ON weather_forecast_cache (farm_id) WHERE farm_record_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS weather_forecast_cache_farm_record_uidx
  ON weather_forecast_cache (farm_id, farm_record_id) WHERE farm_record_id IS NOT NULL;

-- Backfill legacy cache row when unambiguous
WITH single AS (
  SELECT farm_id, MIN(id) AS rid
  FROM crop_history
  GROUP BY farm_id
  HAVING COUNT(*) = 1
)
UPDATE weather_forecast_cache c SET farm_record_id = single.rid
FROM single WHERE c.farm_id = single.farm_id AND c.farm_record_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_sensors_farm_record ON sensors(farm_id, farm_record_id);
CREATE INDEX IF NOT EXISTS idx_readings_farm_record_time ON sensor_readings(farm_id, farm_record_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_weather_farm_record_time ON weather_records(farm_id, farm_record_id, recorded_at DESC);
