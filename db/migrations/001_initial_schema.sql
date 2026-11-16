-- Migration 001: Initial schema (baseline snapshot)
-- Uses IF NOT EXISTS throughout so running against an existing database
-- simply records 001 as applied and makes no structural changes.

CREATE TABLE IF NOT EXISTS farms (
  id SERIAL PRIMARY KEY,
  farmer_name TEXT NOT NULL,
  mobile TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  farm_name TEXT NOT NULL DEFAULT '',
  farm_location TEXT NOT NULL DEFAULT '',
  village TEXT NOT NULL,
  district TEXT NOT NULL,
  state TEXT NOT NULL,
  farm_area TEXT NOT NULL DEFAULT '',
  area_unit TEXT NOT NULL DEFAULT 'acres',
  soil_type TEXT NOT NULL DEFAULT '',
  crop_name TEXT NOT NULL DEFAULT '',
  planting_date TEXT NOT NULL DEFAULT '',
  growth_stage TEXT NOT NULL DEFAULT '',
  preferred_language TEXT NOT NULL DEFAULT 'en',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sensors (
  id SERIAL PRIMARY KEY,
  farm_id INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  sensor_name TEXT NOT NULL,
  sensor_id TEXT NOT NULL,
  sensor_type TEXT NOT NULL,
  associated_farm TEXT NOT NULL,
  sensor_location TEXT NOT NULL,
  installation_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS sensor_readings (
  id SERIAL PRIMARY KEY,
  farm_id INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  sensor_id TEXT NOT NULL,
  sensor_type TEXT NOT NULL,
  moisture REAL,
  temperature REAL,
  humidity REAL,
  value REAL,
  unit TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'valid',
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS weather_records (
  id SERIAL PRIMARY KEY,
  farm_id INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  city TEXT,
  country TEXT,
  temperature REAL,
  feels_like REAL,
  humidity REAL,
  pressure REAL,
  wind_speed REAL,
  description TEXT,
  icon TEXT,
  payload JSONB,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sensor_readings_farm_id    ON sensor_readings(farm_id);
CREATE INDEX IF NOT EXISTS idx_sensor_readings_sensor_id  ON sensor_readings(sensor_id);
CREATE INDEX IF NOT EXISTS idx_sensor_readings_recorded_at ON sensor_readings(recorded_at);
CREATE INDEX IF NOT EXISTS idx_sensors_farm_id            ON sensors(farm_id);
CREATE INDEX IF NOT EXISTS idx_weather_records_farm_id    ON weather_records(farm_id);
CREATE INDEX IF NOT EXISTS idx_weather_records_recorded_at ON weather_records(recorded_at);
