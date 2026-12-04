-- Migration 009: agronomic soil/water settings per farm record (additive) and allow ml_v2 feedback
-- Settings are user-configured; no defaults invented. All columns nullable.

ALTER TABLE crop_history ADD COLUMN IF NOT EXISTS soil_water_mm_per_m DOUBLE PRECISION;
ALTER TABLE crop_history ADD COLUMN IF NOT EXISTS root_depth_m DOUBLE PRECISION;
ALTER TABLE crop_history ADD COLUMN IF NOT EXISTS depletion_fraction DOUBLE PRECISION;
ALTER TABLE crop_history ADD COLUMN IF NOT EXISTS irrigation_efficiency DOUBLE PRECISION;

-- Allow V2 classifier feedback linkage while preserving existing data.
ALTER TABLE irrigation_decision_feedback DROP CONSTRAINT IF EXISTS irrigation_decision_feedback_decision_type_check;
ALTER TABLE irrigation_decision_feedback
  ADD CONSTRAINT irrigation_decision_feedback_decision_type_check
  CHECK (decision_type IN ('ml_v1', 'ml_v2', 'agronomic'));
