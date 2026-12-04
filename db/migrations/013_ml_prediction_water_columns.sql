-- Migration 013: Add irrigation_amount_mm, water_litres, irrigation_probability to ml_prediction_history
-- Needed by the schedule optimizer to read water requirement from predictions.

ALTER TABLE ml_prediction_history ADD COLUMN IF NOT EXISTS irrigation_amount_mm REAL;
ALTER TABLE ml_prediction_history ADD COLUMN IF NOT EXISTS water_litres REAL;
ALTER TABLE ml_prediction_history ADD COLUMN IF NOT EXISTS irrigation_probability REAL;
