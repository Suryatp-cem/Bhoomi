# BHOOMI API Reference

Base URL: `http://localhost:3000/api`

All routes are Next.js Route Handlers (`src/app/api/**/route.ts`).  
There is **no authentication middleware** — any `farmerId` passed in a query string or body is trusted by the server.

## Auth

### POST /api/register
Register a new farmer. Returns `{ ok, farmerId, name }`.
Body: `{ name, mobile, password, village, district, state, preferredLanguage }`
Validates mobile `^[6-9]\d{9}$`, password ≥ 4 chars, unique mobile.

### POST /api/login
Login. Returns `{ ok, farmerId, name, mobile }`.
Body: `{ mobile, password }`

## Farmer & Farm

### GET /api/me?farmerId=
Returns `{ ok, farmer, farm, sensors }`.

### POST /api/farm
Create/update farm details for a farmer. Body: `{ farmerId, farmName, farmLocation, village, district, farmArea, areaUnit, soilType, cropName, plantingDate, growthStage }`

### GET /api/farm?farmerId=
Returns `{ ok, farm }`.

## Sensors

### POST /api/sensors
Register/replace sensors for a farm. Body: `{ farmerId, sensors: [{ sensorName, sensorId, sensorType, associatedFarm, sensorLocation, installationDate, status }] }`

### GET /api/sensors?farmerId=
Returns `{ ok, sensors }`.

## Sensor Data (Historical)

### POST /api/sensor-data
Ingest a batch of validated readings. Body: `{ farmerId, readings: [{ sensorId, sensorType, value }] }`
Validates soil (0–100%), temp (-50–60°C), humidity (0–100%). Appends rows to `sensor_readings`.

### GET /api/sensor-data?farmerId=&sensorId=&sensorType=&limit=
Returns `{ ok, readings, count }`.

### POST /api/sensors/readings
Ingest combined reading. Body: `{ farm_id, sensor_id, soil_moisture?, temperature?, humidity?, recorded_at? }`

### GET /api/sensors/readings?farm_id=&limit=
Returns `{ ok, readings, count }`.

## Weather

### GET /api/weather?farmerId=&lat=&lon=&forecast=true
Current weather or 5-day/3-hour forecast from OpenWeatherMap.  
Requires `OPENWEATHER_API_KEY` in `.env.local`. Stores snapshots in `weather_records`.

## Errors

All error responses: `{ ok: false, error: string, code?: string }` with appropriate HTTP status (400, 401, 404, 409, 502, 503).
