-- Persistent server runtime configuration (e.g. auto-generated VAPID keypair when env keys are absent)
CREATE TABLE IF NOT EXISTS system_runtime_config (
  config_key TEXT PRIMARY KEY,
  config_value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
