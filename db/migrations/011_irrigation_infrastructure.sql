-- Migration 011: irrigation infrastructure / pump configuration
-- Supports multi-field scheduling with shared pump constraints and daily water limits.
-- Additive only; existing tables and data are preserved.

CREATE TABLE IF NOT EXISTS irrigation_infrastructure (
  id                          SERIAL PRIMARY KEY,
  farmer_id                   INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  farm_id                     INTEGER REFERENCES farms(id) ON DELETE CASCADE,
  pump_name                   TEXT NOT NULL DEFAULT 'Main Pump',
  pump_flow_rate_lps          REAL,               -- litres per second
  pump_operating_start_time   TIME,               -- e.g. 06:00
  pump_operating_end_time     TIME,               -- e.g. 18:00
  daily_water_limit_litres    REAL,               -- max water per day across all fields
  shared_pump                 BOOLEAN NOT NULL DEFAULT FALSE,
  irrigation_method           TEXT,               -- drip, sprinkler, flood, basin, furrow, other
  irrigation_efficiency       REAL,               -- fraction (e.g. 0.85)
  water_source                TEXT,
  available_water_qty         REAL,               -- litres available
  water_storage_capacity      REAL,
  tank_water_level            REAL,
  notes                       TEXT,
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_irrigation_infrastructure_farmer ON irrigation_infrastructure(farmer_id);
CREATE INDEX IF NOT EXISTS idx_irrigation_infrastructure_farm ON irrigation_infrastructure(farm_id);

-- Add helpful columns to irrigation_schedules if not present (idempotent)
ALTER TABLE irrigation_schedules ADD COLUMN IF NOT EXISTS priority TEXT;
ALTER TABLE irrigation_schedules ADD COLUMN IF NOT EXISTS reason TEXT;
ALTER TABLE irrigation_schedules ADD COLUMN IF NOT EXISTS weather_consideration TEXT;
ALTER TABLE irrigation_schedules ADD COLUMN IF NOT EXISTS actual_start_time TIMESTAMPTZ;
ALTER TABLE irrigation_schedules ADD COLUMN IF NOT EXISTS actual_end_time TIMESTAMPTZ;
ALTER TABLE irrigation_schedules ADD COLUMN IF NOT EXISTS actual_water_litres REAL;
ALTER TABLE irrigation_schedules ADD COLUMN IF NOT EXISTS completion_notes TEXT;

CREATE INDEX IF NOT EXISTS idx_irrigation_schedules_priority ON irrigation_schedules(priority);
