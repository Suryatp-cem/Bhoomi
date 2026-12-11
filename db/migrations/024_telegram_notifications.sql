-- Migration 024: Telegram Bot account linking, notification settings, and delivery tracking
-- Reuses alert_notification_settings and notification_delivery_logs without duplicating tables.

ALTER TABLE farms
  ADD COLUMN IF NOT EXISTS telegram_chat_id TEXT,
  ADD COLUMN IF NOT EXISTS telegram_username TEXT,
  ADD COLUMN IF NOT EXISTS telegram_first_name TEXT,
  ADD COLUMN IF NOT EXISTS telegram_connected_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS telegram_notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE;

CREATE INDEX IF NOT EXISTS idx_farms_telegram_chat_id
  ON farms (telegram_chat_id)
  WHERE telegram_chat_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS telegram_link_tokens (
  id SERIAL PRIMARY KEY,
  farmer_id INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  farm_record_id INTEGER REFERENCES crop_history(id) ON DELETE SET NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_telegram_link_tokens_farmer
  ON telegram_link_tokens (farmer_id, created_at DESC);

ALTER TABLE alert_notification_settings
  ADD COLUMN IF NOT EXISTS telegram_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS telegram_chat_id TEXT;

ALTER TABLE notification_delivery_logs
  ADD COLUMN IF NOT EXISTS telegram_message_id BIGINT;
