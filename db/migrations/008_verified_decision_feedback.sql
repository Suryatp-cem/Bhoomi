-- Migration 008: verified irrigation decision feedback (additive only)
--
-- Stores farmer/verifier feedback on agronomic irrigation decisions. Keeps
-- "irrigation need judged necessary" and "irrigation actually performed" as
-- separate fields. Never auto-generated from soil moisture thresholds or
-- actuator events; recorded only by an authenticated verifier.

CREATE TABLE IF NOT EXISTS irrigation_decision_feedback (
  id BIGSERIAL PRIMARY KEY,
  farm_id INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  farm_record_id INTEGER REFERENCES crop_history(id) ON DELETE SET NULL,
  decision_id TEXT,               -- reference to ml_prediction_history.id or agronomic decision run id
  decision_type TEXT NOT NULL CHECK (decision_type IN ('ml_v1', 'agronomic')),
  irrigation_necessary BOOLEAN NOT NULL,   -- independently judged: was irrigation necessary?
  reason TEXT NOT NULL,                    -- verifier's reason for the judgement
  verified_by TEXT NOT NULL,               -- person who recorded/verified the feedback
  irrigation_performed BOOLEAN NOT NULL,   -- whether irrigation was actually performed
  actual_water_quantity_mm REAL,           -- actual water applied, if known
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_irrigation_decision_feedback_farm_created
  ON irrigation_decision_feedback(farm_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_irrigation_decision_feedback_record_created
  ON irrigation_decision_feedback(farm_id, farm_record_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_irrigation_decision_feedback_decision_id
  ON irrigation_decision_feedback(decision_id, decision_type);
