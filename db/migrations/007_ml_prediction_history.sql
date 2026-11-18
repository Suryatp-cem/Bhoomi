-- Migration 007: store actual ML irrigation prediction results (additive only)
-- Used by the ML Irrigation Predictor UI and prediction history/analytics.

CREATE TABLE IF NOT EXISTS ml_prediction_history (
  id BIGSERIAL PRIMARY KEY,
  farm_id INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  farm_record_id INTEGER REFERENCES crop_history(id) ON DELETE SET NULL,
  crop_type TEXT,
  input_features JSONB NOT NULL,
  prediction_value INTEGER,
  irrigation_needed BOOLEAN,
  prediction_label TEXT,
  confidence DOUBLE PRECISION,
  probabilities JSONB,
  missing_features JSONB,
  provisional_label BOOLEAN NOT NULL DEFAULT TRUE,
  label_rule TEXT,
  note TEXT,
  source TEXT NOT NULL DEFAULT 'manual', -- manual | auto | scenario
  scenario_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ml_pred_hist_farm_created ON ml_prediction_history(farm_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ml_pred_hist_record_created ON ml_prediction_history(farm_id, farm_record_id, created_at DESC);
