import Database from "better-sqlite3";
import path from "path";
import fs from "fs";
import crypto from "crypto";

const dataDir = path.join(process.cwd(), "data");
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
const dbPath = path.join(dataDir, "bhoomi.db");

const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS farmers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  mobile TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  village TEXT NOT NULL,
  district TEXT NOT NULL,
  state TEXT NOT NULL,
  preferred_language TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS farms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL,
  farm_name TEXT NOT NULL,
  farm_location TEXT NOT NULL,
  village TEXT NOT NULL,
  district TEXT NOT NULL,
  farm_area TEXT NOT NULL,
  area_unit TEXT NOT NULL,
  soil_type TEXT NOT NULL,
  crop_name TEXT NOT NULL,
  planting_date TEXT NOT NULL,
  growth_stage TEXT NOT NULL,
  FOREIGN KEY(farmer_id) REFERENCES farmers(id)
);
CREATE TABLE IF NOT EXISTS sensors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL,
  sensor_name TEXT NOT NULL,
  sensor_id TEXT NOT NULL,
  sensor_type TEXT NOT NULL,
  associated_farm TEXT NOT NULL,
  sensor_location TEXT NOT NULL,
  installation_date TEXT NOT NULL,
  status TEXT NOT NULL,
  FOREIGN KEY(farmer_id) REFERENCES farmers(id)
);
CREATE TABLE IF NOT EXISTS sensor_readings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id INTEGER NOT NULL,
  sensor_id TEXT NOT NULL,
  sensor_type TEXT NOT NULL,
  value REAL NOT NULL,
  unit TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'valid',
  recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY(farmer_id) REFERENCES farmers(id)
);
`);

export function hashPassword(password: string, salt?: string) {
  const s = salt ?? crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, s, 64).toString("hex");
  return { hash, salt: s };
}

export function verifyPassword(password: string, salt: string, hash: string) {
  const { hash: h } = hashPassword(password, salt);
  return crypto.timingSafeEqual(Buffer.from(h, "hex"), Buffer.from(hash, "hex"));
}

export default db;
