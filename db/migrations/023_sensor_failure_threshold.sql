-- Migration 023: Configurable sensor staleness threshold for sensor_failure alerts

ALTER TABLE alert_notification_settings
  ADD COLUMN IF NOT EXISTS sensor_stale_hours REAL NOT NULL DEFAULT 6;
