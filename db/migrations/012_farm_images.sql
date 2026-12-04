-- Migration 012: farm_images table
-- Stores photos uploaded by farmers for their farms.

CREATE TABLE IF NOT EXISTS farm_images (
  id            SERIAL PRIMARY KEY,
  farmer_id     INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  farm_id       INTEGER REFERENCES farms(id) ON DELETE CASCADE,
  farm_record_id INTEGER,
  image_url     TEXT NOT NULL,
  caption       TEXT,
  taken_at      TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_farm_images_farmer_id ON farm_images(farmer_id);
CREATE INDEX IF NOT EXISTS idx_farm_images_farm_id ON farm_images(farm_id);
CREATE INDEX IF NOT EXISTS idx_farm_images_farm_record_id ON farm_images(farm_record_id);
