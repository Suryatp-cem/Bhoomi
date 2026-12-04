-- Migration 019: Add normalized pending/missed status support, rain adjustment metadata,
-- and persisted optimizer run summaries per farm and date.
-- Additive only; existing data is preserved.

ALTER TABLE irrigation_schedules ADD COLUMN IF NOT EXISTS weather_adjustment_action TEXT;
ALTER TABLE irrigation_schedules ADD COLUMN IF NOT EXISTS weather_forecast_rain_mm REAL;
ALTER TABLE irrigation_schedules ADD COLUMN IF NOT EXISTS weather_adjustment_reason TEXT;

ALTER TABLE irrigation_schedules DROP CONSTRAINT IF EXISTS irrigation_schedules_status_check;
ALTER TABLE irrigation_schedules ADD CONSTRAINT irrigation_schedules_status_check
  CHECK (status IN (
    'pending','suggested','scheduled','confirmed','completed',
    'missed','not_done','overdue','rescheduled','partially_completed',
    'cancelled','skipped'
  ));

CREATE TABLE IF NOT EXISTS irrigation_schedule_runs (
  id SERIAL PRIMARY KEY,
  farmer_id INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  farm_record_id INTEGER NOT NULL REFERENCES crop_history(id) ON DELETE CASCADE,
  optimize_date DATE NOT NULL,
  summary TEXT NOT NULL,
  daily_frequency INTEGER NOT NULL DEFAULT 0,
  total_water_litres REAL NOT NULL DEFAULT 0,
  total_duration_minutes INTEGER NOT NULL DEFAULT 0,
  recommended_water_litres REAL,
  water_available_litres REAL,
  remaining_water_litres REAL,
  water_deficit_litres REAL,
  rain_action TEXT,
  forecast_rain_mm REAL,
  effective_rain_mm REAL,
  rain_explanation TEXT,
  irrigation_method TEXT,
  flow_rate_lpm REAL,
  constraints JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (farmer_id, farm_record_id, optimize_date)
);

CREATE INDEX IF NOT EXISTS idx_irrigation_schedule_runs_lookup
  ON irrigation_schedule_runs(farmer_id, farm_record_id, optimize_date DESC);
