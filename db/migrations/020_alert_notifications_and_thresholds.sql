-- Migration 020: Multi-channel alert notification settings, push subscriptions, and delivery logs

CREATE TABLE IF NOT EXISTS alert_notification_settings (
  id SERIAL PRIMARY KEY,
  farmer_id INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  farm_record_id INTEGER NOT NULL REFERENCES crop_history(id) ON DELETE CASCADE,
  moisture_low_threshold REAL NOT NULL DEFAULT 25,
  moisture_high_threshold REAL NOT NULL DEFAULT 80,
  heat_stress_temp_c REAL NOT NULL DEFAULT 38,
  rain_skip_mm REAL NOT NULL DEFAULT 5,
  ml_confidence_min REAL NOT NULL DEFAULT 0.6,
  push_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  sms_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  sms_phone TEXT,
  email_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  supervisor_email TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (farmer_id, farm_record_id)
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id SERIAL PRIMARY KEY,
  farmer_id INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_farmer
  ON push_subscriptions (farmer_id);

CREATE TABLE IF NOT EXISTS notification_delivery_logs (
  id SERIAL PRIMARY KEY,
  farmer_id INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  farm_record_id INTEGER,
  channel TEXT NOT NULL,
  alert_code TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'warning',
  recipient TEXT,
  message TEXT NOT NULL,
  status TEXT NOT NULL,
  provider_response TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notification_logs_farmer_created
  ON notification_delivery_logs (farmer_id, created_at DESC);
