-- Migration 002: richer sensor readings + weather storage (additive only)
--
-- Nothing is dropped or renamed. Existing rows keep working, and the existing
-- columns (moisture, temperature, humidity, value, unit, status) are still filled in.

-- ── sensor_readings: multi-parameter columns, source, quality, raw payload ─────
ALTER TABLE sensor_readings
  ADD COLUMN IF NOT EXISTS soil_temperature REAL,
  ADD COLUMN IF NOT EXISTS air_temperature   REAL,
  ADD COLUMN IF NOT EXISTS water_level       REAL,
  ADD COLUMN IF NOT EXISTS rainfall          REAL,
  ADD COLUMN IF NOT EXISTS source            TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS quality_flag      TEXT NOT NULL DEFAULT 'ok',
  ADD COLUMN IF NOT EXISTS warnings          JSONB,
  ADD COLUMN IF NOT EXISTS raw_payload       JSONB;

-- Old rows: the single "temperature" column was air temperature.
UPDATE sensor_readings SET air_temperature = temperature
 WHERE air_temperature IS NULL AND temperature IS NOT NULL;

-- Old rows that failed validation are flagged as invalid.
UPDATE sensor_readings SET quality_flag = 'invalid'
 WHERE status <> 'valid' AND quality_flag = 'ok';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sensor_readings_source_check') THEN
    ALTER TABLE sensor_readings ADD CONSTRAINT sensor_readings_source_check
      CHECK (source IN ('manual', 'iot_gateway_rest', 'simulator', 'seed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sensor_readings_quality_check') THEN
    ALTER TABLE sensor_readings ADD CONSTRAINT sensor_readings_quality_check
      CHECK (quality_flag IN ('ok', 'warning', 'invalid'));
  END IF;
END$$;

CREATE INDEX IF NOT EXISTS idx_readings_farm_sensor_time
  ON sensor_readings (farm_id, sensor_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_readings_farm_time
  ON sensor_readings (farm_id, recorded_at DESC);

-- ── weather_records: rainfall + provider ──────────────────────────────────────
ALTER TABLE weather_records
  ADD COLUMN IF NOT EXISTS rainfall_mm REAL,
  ADD COLUMN IF NOT EXISTS rain_probability REAL,
  ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'openweathermap';

CREATE INDEX IF NOT EXISTS idx_weather_farm_time_real
  ON weather_records (farm_id, recorded_at DESC) WHERE city IS NOT NULL;

-- Forecast cache: one row per farm, replaced on every successful fetch.
-- Used when OpenWeatherMap is unreachable or rate limited.
CREATE TABLE IF NOT EXISTS weather_forecast_cache (
  farm_id    INTEGER PRIMARY KEY REFERENCES farms(id) ON DELETE CASCADE,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload    JSONB NOT NULL
);
