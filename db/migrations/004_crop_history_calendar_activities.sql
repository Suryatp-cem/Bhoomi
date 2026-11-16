-- Migration 004: crop planting history and crop growth/activity calendar (additive only)

-- Snapshot of crops recorded for a farm (keeps all planted crops over time).
CREATE TABLE IF NOT EXISTS crop_history (
  id SERIAL PRIMARY KEY,
  farm_id INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  farm_name TEXT NOT NULL DEFAULT '',
  crop_name TEXT NOT NULL DEFAULT '',
  planting_date TEXT,
  harvest_date TEXT,
  growth_stage TEXT NOT NULL DEFAULT '',
  soil_type TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_crop_history_farm_created ON crop_history(farm_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_crop_history_farm_planting ON crop_history(farm_id, planting_date DESC NULLS LAST);

-- One saved crop calendar per farm+crop+sowing plan (latest/active view per record).
CREATE TABLE IF NOT EXISTS crop_calendars (
  id SERIAL PRIMARY KEY,
  farm_id INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  crop_type TEXT NOT NULL,
  sowing_date DATE NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_crop_calendars_farm ON crop_calendars(farm_id, updated_at DESC);

-- Farmer-entered/illustrative activities shown on the calendar timeline.
CREATE TABLE IF NOT EXISTS crop_calendar_activities (
  id SERIAL PRIMARY KEY,
  calendar_id INTEGER NOT NULL REFERENCES crop_calendars(id) ON DELETE CASCADE,
  farm_id INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  activity_type TEXT NOT NULL CHECK (activity_type IN ('tillage', 'sowing', 'fertilizer', 'pesticide', 'harvest')),
  title TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT crop_calendar_activity_dates CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_crop_calendar_activities_calendar ON crop_calendar_activities(calendar_id, start_date, sort_order);
CREATE INDEX IF NOT EXISTS idx_crop_calendar_activities_farm ON crop_calendar_activities(farm_id, start_date);
