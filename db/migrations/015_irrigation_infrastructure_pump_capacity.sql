-- Migration 015: Add pump capacity to irrigation infrastructure
ALTER TABLE irrigation_infrastructure
  ADD COLUMN IF NOT EXISTS pump_capacity_hp real;

COMMENT ON COLUMN irrigation_infrastructure.pump_capacity_hp IS 'Pump capacity in horsepower (HP)';
