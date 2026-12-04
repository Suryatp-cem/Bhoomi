-- Migration 021: Active unresolved alert tracking for deduplication + HTTP status in delivery logs

ALTER TABLE notification_delivery_logs
  ADD COLUMN IF NOT EXISTS http_status INTEGER;

CREATE TABLE IF NOT EXISTS active_field_alerts (
  id SERIAL PRIMARY KEY,
  farmer_id INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  farm_record_id INTEGER NOT NULL REFERENCES crop_history(id) ON DELETE CASCADE,
  alert_code TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'warning',
  first_triggered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_sent_at TIMESTAMPTZ,
  resolved_at TIMESTAMPTZ,
  last_message TEXT,
  UNIQUE (farmer_id, farm_record_id, alert_code)
);

CREATE INDEX IF NOT EXISTS idx_active_field_alerts_unresolved
  ON active_field_alerts (farmer_id, farm_record_id)
  WHERE resolved_at IS NULL;
