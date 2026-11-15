# BHOOMI

BHOOMI is an AI-powered smart irrigation support web app built with Next.js and PostgreSQL. It lets farmers register, manage farm and sensor details, ingest and validate sensor readings, store historical sensor/weather data, and view weather information for their farm location.

## Features

- Farmer registration and login (password hashed and stored securely)
- Farm and sensor registration
- Multilingual UI: English, Hindi, Kannada
- Dashboard with farm details, registered sensors, and farm-location weather
- Sensor data validation and normalization
- Historical sensor data storage (append-only readings with timestamps)
- Weather integration via OpenWeatherMap (current weather and forecast)

## Tech Stack

- **Frontend:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS
- **Backend:** Next.js Route Handlers (`src/app/api`)
- **Database:** PostgreSQL (`pg`)
- **Weather:** OpenWeatherMap API

## Prerequisites

- Node.js (v18+ recommended) and npm
- PostgreSQL running locally or a hosted PostgreSQL instance
- OpenWeatherMap API key (for live weather)

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Create `.env.local` in the project root:

```env
DATABASE_URL=postgresql://<user>:<password>@localhost:5432/bhoomi
OPENWEATHER_API_KEY=<your_openweathermap_api_key>
```

- `DATABASE_URL` is required for DB-backed features (auth, farms, sensors, readings, weather records).
- `OPENWEATHER_API_KEY` is required for live weather data. Keep it server-side only; do not expose it in frontend code and do not commit `.env.local`.

See `.env.example` for reference.

### 3. Create the database

Example (local PostgreSQL):

```bash
createdb bhoomi
```

Database tables are created automatically on first DB access.

## Run

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000)

Other scripts:

```bash
npm run build   # production build
npm run start   # start production server
npm run lint    # lint
```

## Main Pages

- `/` — landing/home
- `/register` — farmer registration
- `/login` — farmer login
- `/farm-registration` — farm details
- `/sensor-registration` — sensor registration and reading validation/ingest
- `/dashboard` — farm, sensors, and weather for registered farm location

## API Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| POST | `/api/register` | Register farmer |
| POST | `/api/login` | Login |
| GET | `/api/me?farmerId=` | Get farmer, farm, and sensors |
| GET/POST | `/api/farm` | Get/update farm details |
| GET/POST | `/api/sensors` | Get/register sensors for a farm |
| GET/POST | `/api/sensor-data` | Ingest validated sensor readings batch / fetch historical readings |
| GET/POST | `/api/sensors/readings` | Ingest combined reading (`soil_moisture`, `temperature`, `humidity`) / fetch readings by `farm_id` |
| GET | `/api/weather` | Current weather or forecast (OpenWeatherMap) |

### Weather API

- Current weather by farm: `GET /api/weather?farmerId=<id>`
- Forecast by farm: `GET /api/weather?farmerId=<id>&forecast=true`
- By coordinates: `GET /api/weather?lat=<lat>&lon=<lon>` (`&forecast=true` optional)

Returns real OpenWeatherMap data when configured; returns clear errors for missing key (`503`), unauthorized key (`401`), rate limiting (`429`), and network/upstream issues.

### Sensor Data

- Readings are validated and normalized (e.g. soil moisture 0–100%, temperature -50–60°C, humidity 0–100%).
- Sensor readings are stored historically in PostgreSQL (`sensor_readings`) with timestamps (append-only, not overwritten).
- Weather responses fetched for farms can be stored in `weather_records`.

Example:

```bash
curl -X POST http://localhost:3000/api/sensors/readings \
  -H "Content-Type: application/json" \
  -d '{"farm_id":5,"sensor_id":"SENSOR001","soil_moisture":35.5,"temperature":28.4,"humidity":70}'
```

```bash
curl "http://localhost:3000/api/sensor-data?farmerId=5"
```

## Database (PostgreSQL)

Main tables:

- `farms` — farmer and farm details (including location/coordinates)
- `sensors` — sensors linked to farms
- `sensor_readings` — historical sensor readings (moisture, temperature, humidity, value/unit/status, `recorded_at`)
- `weather_records` — stored weather snapshots for farms

## Notes

- Keep `.env.local` out of version control.
- PostgreSQL must be running and `DATABASE_URL` must be valid for DB-backed routes.
- Weather API calls require a valid, active `OPENWEATHER_API_KEY`.
- Project: `BHOOMI – AI-Powered Smart Irrigation System`
