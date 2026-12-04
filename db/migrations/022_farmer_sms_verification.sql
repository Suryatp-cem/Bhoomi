-- Migration 022: Farmer mobile verification, SMS consent, and Twilio SID/status logging
-- Reuses existing farms.mobile column without duplicating user/phone columns.

ALTER TABLE farms
  ADD COLUMN IF NOT EXISTS mobile_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS mobile_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS mobile_verification_code_hash TEXT,
  ADD COLUMN IF NOT EXISTS mobile_verification_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sms_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS sms_opt_in_at TIMESTAMPTZ;

ALTER TABLE notification_delivery_logs
  ADD COLUMN IF NOT EXISTS twilio_sid TEXT,
  ADD COLUMN IF NOT EXISTS delivery_status TEXT;
