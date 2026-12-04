-- Migration 018: Time-series optimization & optional TimescaleDB hypertables
-- Idempotent migration:
--   1. Adds BRIN time-series indexes for historical sensor & weather queries.
--   2. Creates an hourly time-series aggregation view (sensor_readings_hourly).
--   3. Enables TimescaleDB hypertables automatically when the timescaledb
--      extension is available on the PostgreSQL server.

CREATE INDEX IF NOT EXISTS idx_sensor_readings_recorded_brin
  ON sensor_readings USING brin (recorded_at);

CREATE INDEX IF NOT EXISTS idx_weather_records_recorded_brin
  ON weather_records USING brin (recorded_at);

CREATE OR REPLACE VIEW sensor_readings_hourly AS
SELECT
  farm_id,
  farm_record_id,
  sensor_id,
  date_trunc('hour', recorded_at) AS bucket_hour,
  COUNT(*)::int AS sample_count,
  ROUND(AVG(moisture)::numeric, 2)::double precision AS avg_moisture,
  ROUND(MIN(moisture)::numeric, 2)::double precision AS min_moisture,
  ROUND(MAX(moisture)::numeric, 2)::double precision AS max_moisture,
  ROUND(AVG(COALESCE(air_temperature, temperature))::numeric, 2)::double precision AS avg_air_temp,
  ROUND(AVG(soil_temperature)::numeric, 2)::double precision AS avg_soil_temp,
  ROUND(AVG(humidity)::numeric, 2)::double precision AS avg_humidity,
  ROUND(SUM(COALESCE(rainfall, 0))::numeric, 2)::double precision AS total_rainfall_mm
FROM sensor_readings
WHERE status = 'valid'
GROUP BY farm_id, farm_record_id, sensor_id, date_trunc('hour', recorded_at);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'timescaledb') THEN
    CREATE EXTENSION IF NOT EXISTS timescaledb CASCADE;

    -- Hypertable partitioning requires recorded_at in primary keys.
    IF EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'sensor_readings'::regclass AND contype = 'p'
        AND pg_get_constraintdef(oid) NOT LIKE '%recorded_at%'
    ) THEN
      ALTER TABLE sensor_readings DROP CONSTRAINT sensor_readings_pkey;
      ALTER TABLE sensor_readings ADD PRIMARY KEY (id, recorded_at);
    END IF;

    IF EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'weather_records'::regclass AND contype = 'p'
        AND pg_get_constraintdef(oid) NOT LIKE '%recorded_at%'
    ) THEN
      ALTER TABLE weather_records DROP CONSTRAINT weather_records_pkey;
      ALTER TABLE weather_records ADD PRIMARY KEY (id, recorded_at);
    END IF;

    PERFORM create_hypertable('sensor_readings', 'recorded_at', if_not_exists => TRUE, migrate_data => TRUE);
    PERFORM create_hypertable('weather_records', 'recorded_at', if_not_exists => TRUE, migrate_data => TRUE);
  END IF;
END$$;
