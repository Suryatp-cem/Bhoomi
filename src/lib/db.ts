import { Pool, type QueryResultRow } from "pg";
import crypto from "crypto";

const connectionString = process.env.DATABASE_URL;

const globalForDb = globalThis as unknown as { __bhoomiPool?: Pool };

function getPool(): Pool {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      "DATABASE_URL is not set. Configure a PostgreSQL connection string in .env.local (e.g. postgresql://postgres:postgres@localhost:5432/bhoomi)"
    );
  }
  if (!globalForDb.__bhoomiPool) {
    globalForDb.__bhoomiPool = new Pool({ connectionString: process.env.DATABASE_URL });
  }
  return globalForDb.__bhoomiPool;
}

export const pool = {
  get query() {
    return getPool().query.bind(getPool());
  },
} as unknown as Pool;

let initialized = false;
let initPromise: Promise<void> | null = null;

export async function initDb(): Promise<void> {
  if (initialized) return;
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const p = getPool();
    await p.query(`
      CREATE TABLE IF NOT EXISTS farms (
        id SERIAL PRIMARY KEY,
        farmer_name TEXT NOT NULL,
        mobile TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        farm_name TEXT NOT NULL DEFAULT '',
        farm_location TEXT NOT NULL DEFAULT '',
        village TEXT NOT NULL,
        district TEXT NOT NULL,
        state TEXT NOT NULL,
        farm_area TEXT NOT NULL DEFAULT '',
        area_unit TEXT NOT NULL DEFAULT 'acres',
        soil_type TEXT NOT NULL DEFAULT '',
        crop_name TEXT NOT NULL DEFAULT '',
        planting_date TEXT NOT NULL DEFAULT '',
        growth_stage TEXT NOT NULL DEFAULT '',
        preferred_language TEXT NOT NULL DEFAULT 'en',
        latitude DOUBLE PRECISION,
        longitude DOUBLE PRECISION,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE farms ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
      ALTER TABLE farms ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;

      CREATE TABLE IF NOT EXISTS sensors (
        id SERIAL PRIMARY KEY,
        farm_id INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
        sensor_name TEXT NOT NULL,
        sensor_id TEXT NOT NULL,
        sensor_type TEXT NOT NULL,
        associated_farm TEXT NOT NULL,
        sensor_location TEXT NOT NULL,
        installation_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active'
      );

      CREATE TABLE IF NOT EXISTS sensor_readings (
        id SERIAL PRIMARY KEY,
        farm_id INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
        sensor_id TEXT NOT NULL,
        sensor_type TEXT NOT NULL,
        moisture REAL,
        temperature REAL,
        humidity REAL,
        value REAL,
        unit TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'valid',
        recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS weather_records (
        id SERIAL PRIMARY KEY,
        farm_id INTEGER NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
        latitude DOUBLE PRECISION NOT NULL,
        longitude DOUBLE PRECISION NOT NULL,
        city TEXT,
        country TEXT,
        temperature REAL,
        feels_like REAL,
        humidity REAL,
        pressure REAL,
        wind_speed REAL,
        description TEXT,
        icon TEXT,
        payload JSONB,
        recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_sensor_readings_farm_id ON sensor_readings(farm_id);
      CREATE INDEX IF NOT EXISTS idx_sensor_readings_sensor_id ON sensor_readings(sensor_id);
      CREATE INDEX IF NOT EXISTS idx_sensor_readings_recorded_at ON sensor_readings(recorded_at);
      CREATE INDEX IF NOT EXISTS idx_sensors_farm_id ON sensors(farm_id);
      CREATE INDEX IF NOT EXISTS idx_weather_records_farm_id ON weather_records(farm_id);
      CREATE INDEX IF NOT EXISTS idx_weather_records_recorded_at ON weather_records(recorded_at);

      ALTER TABLE crop_history ADD COLUMN IF NOT EXISTS farm_area TEXT;
      ALTER TABLE crop_history ADD COLUMN IF NOT EXISTS area_unit TEXT;
    `);
    initialized = true;
  })();
  try {
    await initPromise;
  } finally {
    initPromise = null;
  }
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<T[]> {
  await initDb();
  const res = await getPool().query<T>(text, params);
  return res.rows;
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

export async function execute(text: string, params?: unknown[]): Promise<number> {
  await initDb();
  const res = await getPool().query(text, params);
  return res.rowCount ?? 0;
}

export function hashPassword(password: string, salt?: string) {
  const s = salt ?? crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, s, 64).toString("hex");
  return { hash, salt: s };
}

export function verifyPassword(password: string, salt: string, hash: string) {
  const { hash: h } = hashPassword(password, salt);
  try {
    return crypto.timingSafeEqual(Buffer.from(h, "hex"), Buffer.from(hash, "hex"));
  } catch {
    return false;
  }
}
