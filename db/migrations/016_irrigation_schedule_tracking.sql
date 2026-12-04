-- Migration 016: irrigation schedule tracking - missed irrigation, rescheduling, overdue detection
-- Additive only; existing tables and data are preserved.

-- Add missed irrigation and rescheduling columns to irrigation_schedules
ALTER TABLE irrigation_schedules ADD COLUMN IF NOT EXISTS missed_reason TEXT;
ALTER TABLE irrigation_schedules ADD COLUMN IF NOT EXISTS missed_at TIMESTAMPTZ;
ALTER TABLE irrigation_schedules ADD COLUMN IF NOT EXISTS rescheduled_from_id INTEGER REFERENCES irrigation_schedules(id) ON DELETE SET NULL;
ALTER TABLE irrigation_schedules ADD COLUMN IF NOT EXISTS actual_water_litres REAL;
ALTER TABLE irrigation_schedules ADD COLUMN IF NOT EXISTS actual_start_time TIMESTAMPTZ;
ALTER TABLE irrigation_schedules ADD COLUMN IF NOT EXISTS actual_end_time TIMESTAMPTZ;
ALTER TABLE irrigation_schedules ADD COLUMN IF NOT EXISTS irrigation_method_used TEXT;
ALTER TABLE irrigation_schedules ADD COLUMN IF NOT EXISTS farmer_remarks TEXT;
ALTER TABLE irrigation_schedules ADD COLUMN IF NOT EXISTS next_soil_check_date DATE;

-- Add priority check for existing statuses (Add overdue, not_done, partially_completed, rescheduled)
ALTER TABLE irrigation_schedules DROP CONSTRAINT IF EXISTS irrigation_schedules_status_check;
ALTER TABLE irrigation_schedules ADD CONSTRAINT irrigation_schedules_status_check
  CHECK (status IN ('suggested','scheduled','confirmed','completed','not_done','overdue','rescheduled','partially_completed','cancelled','skipped'));

-- Indexes for overdue detection
CREATE INDEX IF NOT EXISTS idx_irrigation_schedules_overdue ON irrigation_schedules(scheduled_date, scheduled_time, status) WHERE status IN ('scheduled','confirmed','suggested');
CREATE INDEX IF NOT EXISTS idx_irrigation_schedules_missed_reason ON irrigation_schedules(missed_reason);
CREATE INDEX IF NOT EXISTS idx_irrigation_schedules_rescheduled_from ON irrigation_schedules(rescheduled_from_id);

-- Performance stats view (read-only, helpful for dashboard queries)
CREATE OR REPLACE VIEW irrigation_performance_stats AS
SELECT
  farmer_id,
  farm_record_id,
  COUNT(*) FILTER (WHERE status = 'completed') AS completed_sessions,
  COUNT(*) FILTER (WHERE status = 'not_done') AS not_done_sessions,
  COUNT(*) FILTER (WHERE status = 'overdue') AS overdue_sessions,
  COUNT(*) FILTER (WHERE status = 'rescheduled') AS rescheduled_sessions,
  COUNT(*) FILTER (WHERE status = 'partially_completed') AS partially_completed_sessions,
  COUNT(*) FILTER (WHERE status IN ('scheduled','confirmed','suggested')) AS pending_sessions,
  SUM(water_litres) FILTER (WHERE status = 'completed') AS actual_water_used_litres,
  SUM(water_litres) AS total_planned_water_litres,
  ROUND(
    CASE WHEN COUNT(*) > 0
      THEN COUNT(*) FILTER (WHERE status = 'completed')::numeric / COUNT(*)::numeric * 100
      ELSE 0 END, 2
  ) AS schedule_completion_rate_pct
FROM irrigation_schedules
GROUP BY farmer_id, farm_record_id;

COMMENT ON VIEW irrigation_performance_stats IS 'Irrigation performance statistics by farmer and farm record.';
