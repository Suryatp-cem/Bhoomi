-- Migration 014: Add missing columns for water availability and irrigation events
-- Water availability: daily water supply, flow rate, pumping hours, application rate
ALTER TABLE irrigation_infrastructure
  ADD COLUMN IF NOT EXISTS daily_water_supply_l real,
  ADD COLUMN IF NOT EXISTS water_flow_rate_lpm real,
  ADD COLUMN IF NOT EXISTS available_pumping_hours_per_day real,
  ADD COLUMN IF NOT EXISTS water_application_rate_mm_h real;

-- Irrigation events: source (farmer_entered/system_generated), type, status
ALTER TABLE irrigation_events
  ADD COLUMN IF NOT EXISTS source text DEFAULT 'system_generated',
  ADD COLUMN IF NOT EXISTS irrigation_type text,
  ADD COLUMN IF NOT EXISTS status text DEFAULT 'completed';

CREATE INDEX IF NOT EXISTS idx_irrigation_events_source ON irrigation_events(source);
CREATE INDEX IF NOT EXISTS idx_irrigation_events_status ON irrigation_events(status);

-- Add comment for clarity
COMMENT ON COLUMN irrigation_events.source IS 'farmer_entered or system_generated';
COMMENT ON COLUMN irrigation_events.status IS 'completed or skipped';
