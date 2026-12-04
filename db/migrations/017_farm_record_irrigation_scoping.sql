-- Migration 017: Strict farm_record_id scoping for water availability and irrigation events,
-- plus full schedule slot persistence columns and water quantity in litres on irrigation_events.
-- Additive and idempotent only; existing records are preserved safely.

-- 1. Scope irrigation_infrastructure by farm_record_id (crop_history.id)
ALTER TABLE irrigation_infrastructure
  ADD COLUMN IF NOT EXISTS farm_record_id INTEGER REFERENCES crop_history(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_irrigation_infrastructure_farm_record
  ON irrigation_infrastructure(farm_id, farm_record_id);

-- Backfill farm_record_id ONLY when the farmer account has unambiguously ONE farm record.
WITH single AS (
  SELECT farm_id, MIN(id) AS rid
  FROM crop_history
  GROUP BY farm_id
  HAVING COUNT(*) = 1
)
UPDATE irrigation_infrastructure inf
   SET farm_record_id = single.rid
  FROM single
 WHERE inf.farm_id = single.farm_id
   AND inf.farm_record_id IS NULL;

-- 2. Scope irrigation_events by farm_record_id and store water_quantity_litres + not_irrigated_yet
ALTER TABLE irrigation_events
  ADD COLUMN IF NOT EXISTS farm_record_id INTEGER REFERENCES crop_history(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS water_quantity_litres REAL,
  ADD COLUMN IF NOT EXISTS not_irrigated_yet BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_irrigation_events_farm_record_time
  ON irrigation_events(farm_id, farm_record_id, started_at DESC);

-- Unambiguous backfill for existing single-farm accounts only.
WITH single AS (
  SELECT farm_id, MIN(id) AS rid
  FROM crop_history
  GROUP BY farm_id
  HAVING COUNT(*) = 1
)
UPDATE irrigation_events ev
   SET farm_record_id = single.rid
  FROM single
 WHERE ev.farm_id = single.farm_id
   AND ev.farm_record_id IS NULL;

-- 3. Add session slot persistence columns to irrigation_schedules so optimized plans persist cleanly
ALTER TABLE irrigation_schedules
  ADD COLUMN IF NOT EXISTS end_time TIME,
  ADD COLUMN IF NOT EXISTS duration_minutes INTEGER,
  ADD COLUMN IF NOT EXISTS flow_rate_lpm REAL,
  ADD COLUMN IF NOT EXISTS irrigation_method TEXT;
