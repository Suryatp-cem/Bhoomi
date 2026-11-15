# Milestone 1 — Current State

## Completed
- Farmer registration (`POST /api/register`) with mobile validation, password hashing (scrypt), unique mobile check
- Login (`POST /api/login`) returning `farmerId`, `name`, `mobile`
- Farm registration (`POST /api/farm`) storing farm details in `farms` table
- Sensor registration (`POST /api/sensors`) with validation before save
- Sensor data ingestion (`POST /api/sensor-data`, `POST /api/sensors/readings`) with validation/normalization
- Historical sensor data storage (`sensor_readings`, append-only with `recorded_at`)
- Weather forecast integration (`/api/weather`) via OpenWeatherMap with error handling (401, 429, network)
- Weather records storage (`weather_records`)
- i18n: English, Hindi, Kannada (`src/translations/{en,hi,kn}.ts`)
- Multilingual UI on all pages

## Database
- Tables auto-created on first DB access: `farms`, `sensors`, `sensor_readings`, `weather_records`
- Connection via `pg` Pool, `DATABASE_URL` env var

## Not Yet Implemented (Target Structure)
- Route groups `(public)` / `(portal)`
- Sidebar + Topbar portal layout
- Drizzle/Prisma schema (currently raw SQL in `src/lib/db.ts`)
- `src/lib/auth.ts`, `normalize.ts`, `alerts.ts`, `advisory.ts`, `crop-rules.ts`
- `src/components/ui/*`, `src/components/forms/*`, `src/components/layout/*`
- `src/tests/*`
- Automated sensor simulation script (`scripts/simulate-sensors.ts` added as stub)
