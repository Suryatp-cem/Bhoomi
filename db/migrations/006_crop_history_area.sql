-- Migration 006: store farm area per crop_history (farm/crop record) so multi-record accounts
-- can have different areas. Additive/safe: existing rows backfilled from farms profile when missing.
-- Does not invent per-record differences; preserves current values. Updates can set per-record area.

ALTER TABLE crop_history ADD COLUMN IF NOT EXISTS farm_area TEXT;
ALTER TABLE crop_history ADD COLUMN IF NOT EXISTS area_unit TEXT;

-- Backfill missing record areas from the account's farm profile (preserves existing/current behavior).
UPDATE crop_history ch
SET farm_area = COALESCE(NULLIF(ch.farm_area, ''), NULLIF(f.farm_area, '')),
    area_unit = COALESCE(NULLIF(ch.area_unit, ''), NULLIF(f.area_unit, ''), 'acres')
FROM farms f
WHERE ch.farm_id = f.id
  AND (COALESCE(NULLIF(ch.farm_area, ''), '') = '' OR COALESCE(NULLIF(ch.area_unit, ''), '') = '');
