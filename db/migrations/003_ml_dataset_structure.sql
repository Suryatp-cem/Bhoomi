-- Migration 003: dataset structure for ML irrigation prediction (additive only)
--
-- ml_datasets       one row per imported dataset (Kaggle CSV, synthetic sample, BHOOMI export)
-- ml_training_data  one row per observation, in one common feature layout
-- irrigation_events what the farmer actually did, used later to build labels from BHOOMI's own data
-- ml_features_bhoomi (view) BHOOMI's own validated readings joined with the weather at that time,
--                   in the same layout as ml_training_data

CREATE TABLE IF NOT EXISTS ml_datasets (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL UNIQUE,
  source        TEXT NOT NULL,             -- e.g. "Kaggle", "synthetic", "bhoomi"
  source_url    TEXT,
  license       TEXT,
  is_synthetic  BOOLEAN NOT NULL DEFAULT FALSE,
  description   TEXT,
  column_mapping JSONB,                    -- how the CSV columns were mapped
  row_count     INTEGER NOT NULL DEFAULT 0,
  rejected_rows INTEGER NOT NULL DEFAULT 0,
  imported_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ml_training_data (
  id            BIGSERIAL PRIMARY KEY,
  dataset_id    INTEGER NOT NULL REFERENCES ml_datasets(id) ON DELETE CASCADE,
  farm_id       INTEGER REFERENCES farms(id) ON DELETE SET NULL,
  observed_at   TIMESTAMPTZ,

  -- context
  crop_type     TEXT,
  growth_stage  TEXT,
  soil_type     TEXT,

  -- features (standard units: percent, degrees Celsius, millimetres)
  soil_moisture         REAL,
  soil_temperature      REAL,
  air_temperature       REAL,
  humidity              REAL,
  rainfall_mm           REAL,   -- rain that already fell
  rain_forecast_mm      REAL,   -- rain expected in the next 24 hours
  wind_speed            REAL,
  pressure              REAL,
  water_level           REAL,
  days_since_irrigation REAL,

  -- labels (what the model learns to predict)
  irrigation_needed BOOLEAN,    -- classification target
  water_volume_mm   REAL,       -- regression target

  split         TEXT CHECK (split IN ('train', 'validation', 'test')),
  raw           JSONB                      -- original CSV row, kept for traceability
);

CREATE INDEX IF NOT EXISTS idx_ml_data_dataset ON ml_training_data (dataset_id);
CREATE INDEX IF NOT EXISTS idx_ml_data_split   ON ml_training_data (dataset_id, split);

CREATE TABLE IF NOT EXISTS irrigation_events (
  id           SERIAL PRIMARY KEY,
  farm_id      INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  started_at   TIMESTAMPTZ NOT NULL,
  duration_min REAL,
  water_volume_mm REAL,
  method       TEXT,
  notes        TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_irrigation_events_farm_time ON irrigation_events (farm_id, started_at DESC);

CREATE OR REPLACE VIEW ml_features_bhoomi AS
SELECT
  sr.farm_id,
  sr.recorded_at                                   AS observed_at,
  f.crop_name                                      AS crop_type,
  f.growth_stage,
  f.soil_type,
  sr.moisture                                      AS soil_moisture,
  sr.soil_temperature,
  COALESCE(sr.air_temperature, sr.temperature)     AS air_temperature,
  sr.humidity,
  sr.rainfall                                      AS rainfall_mm,
  w.wind_speed,
  w.pressure,
  sr.water_level,
  EXTRACT(EPOCH FROM (sr.recorded_at - ev.started_at)) / 86400.0 AS days_since_irrigation
FROM sensor_readings sr
JOIN farms f ON f.id = sr.farm_id
LEFT JOIN LATERAL (
  SELECT wind_speed, pressure
    FROM weather_records w
   WHERE w.farm_id = sr.farm_id AND w.city IS NOT NULL AND w.recorded_at <= sr.recorded_at
   ORDER BY w.recorded_at DESC LIMIT 1
) w ON TRUE
LEFT JOIN LATERAL (
  SELECT started_at
    FROM irrigation_events e
   WHERE e.farm_id = sr.farm_id AND e.started_at <= sr.recorded_at
   ORDER BY e.started_at DESC LIMIT 1
) ev ON TRUE
WHERE sr.status = 'valid' AND sr.moisture IS NOT NULL;
