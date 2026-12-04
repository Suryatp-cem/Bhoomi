-- Migration 010: irrigation_schedules table
-- Stores farmer-confirmed irrigation events linked to predictions.

CREATE TABLE IF NOT EXISTS irrigation_schedules (
  id                          SERIAL PRIMARY KEY,
  farmer_id                   INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  farm_id                     INTEGER REFERENCES farms(id) ON DELETE CASCADE,
  farm_record_id              INTEGER,
  crop_name                   TEXT,
  growth_stage                TEXT,
  status                      TEXT NOT NULL DEFAULT 'suggested'
                                CHECK (status IN ('suggested','scheduled','confirmed','completed','cancelled','skipped')),
  suggested_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  scheduled_date              DATE,
  scheduled_time              TIME,
  confirmed_at                TIMESTAMPTZ,
  completed_at                TIMESTAMPTZ,
  prediction_id               TEXT,
  soil_moisture_at_prediction REAL,
  irrigation_amount_mm        REAL,
  water_litres                REAL,
  irrigation_probability      REAL,
  notes                       TEXT,
  reminder_sent               BOOLEAN NOT NULL DEFAULT FALSE,
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_irrigation_schedules_farmer_id    ON irrigation_schedules(farmer_id);
CREATE INDEX IF NOT EXISTS idx_irrigation_schedules_farm_id      ON irrigation_schedules(farm_id);
CREATE INDEX IF NOT EXISTS idx_irrigation_schedules_farm_record  ON irrigation_schedules(farm_record_id);
CREATE INDEX IF NOT EXISTS idx_irrigation_schedules_status       ON irrigation_schedules(status);
CREATE INDEX IF NOT EXISTS idx_irrigation_schedules_scheduled    ON irrigation_schedules(scheduled_date);
