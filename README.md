# BHOOMI – Complete Guide (Modules, Fields & How It Works)

BHOOMI is a web application for farmers to register their farm and sensors, record sensor readings, store historical data, and view weather and farm insights in one place. It is built with **Next.js (App Router)**, **React**, **TypeScript**, and **PostgreSQL**.

This README explains **every module/page**, **why each field was added and what it does**, **how data flows**, and includes a **worked example** so you can understand the app by reading it.

---

## 1. What BHOOMI does (in simple terms)

1. A farmer **creates an account** (register) and **logs in**.
2. The farmer **registers farm details** (location, crop, soil, area, etc.).
3. The farmer **registers sensors** installed on the farm and can submit readings.
4. Sensor readings are **validated, normalized, and stored as history** in PostgreSQL (not overwritten).
5. The app fetches **weather for the farm location** (OpenWeatherMap) and can show forecast data.
6. The **Dashboard and monitoring pages** show summaries, latest readings, charts, and status based on actual stored/API data.

**Languages:** English, Hindi (हिन्दी), Kannada (ಕನ್ನಡ). You can switch language from the top area/language settings.

---

## 2. Tech stack & project structure

| Layer | Technology |
|---|---|
| Frontend/UI | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS, lucide-react icons |
| Backend/API | Next.js Route Handlers in `src/app/api/**/route.ts` |
| Database | PostgreSQL via `pg` (`src/lib/db.ts`) |
| Auth | Session-based: JWT in httpOnly cookie `bhoomi_session` (`jose`, `src/lib/auth.ts`) |
| Weather | OpenWeatherMap (server-side, `src/lib/weather.ts`, `/api/weather`) |
| Validation | Sensor validation/normalization in `src/lib/sensorValidation.ts` |

**Key folders**
- `src/app/...` – pages (UI) and API routes
- `src/components/...` – shared UI (AppShell/sidebar, charts, guards, etc.)
- `src/lib/...` – DB, auth, validation, weather, insights, i18n
- `src/translations/...` – English/Hindi/Kannada strings
- `db/migrations/...` & `scripts/migrate.ts` – database migrations

---

## 3. Setup and running the project

### Prerequisites
- Node.js (v18+) and npm
- PostgreSQL (local or hosted)
- OpenWeatherMap API key (for live weather)

### Install
```bash
npm install
```

### Environment variables (`.env.local`)
```env
DATABASE_URL=postgresql://<user>:<password>@localhost:5432/bhoomi
AUTH_SECRET=<long-random-secret-at-least-32-chars>
OPENWEATHER_API_KEY=<your_openweathermap_api_key>
```
- `DATABASE_URL` (**required**): PostgreSQL connection used by auth, farms, sensors, readings, weather.
- `AUTH_SECRET` (**required**, ≥32 chars): signs session cookies. Generate e.g. `openssl rand -base64 32`.
- `OPENWEATHER_API_KEY`: needed for live current/forecast weather. Keep server-side; do not commit `.env.local`.

### Database
```bash
createdb bhoomi        # example
npm run migrate        # apply migrations (recommended for full features)
```
Base tables may be created on first access, but migrations add extended columns/tables used by history quality, weather cache, and ML features.

### Run
```bash
npm run dev
# open http://localhost:3000
```
Other scripts: `npm run build`, `npm start`, `npm run lint`, `npm test`, `npm run migrate`, `npm run simulate`.

> **Note:** DB-backed pages/APIs need PostgreSQL reachable and env vars set. Weather needs a valid active API key and a farm location/coordinates.

---

## 4. How the system works (end-to-end data flow)

1. **Register/Login** → creates a farmer record in `farms` and a secure session cookie (`bhoomi_session`). Protected pages require a valid session.
2. **Farm Registration** → saves/updates farm and crop details for the logged-in farmer (`POST /api/farm`); crop entries are recorded to crop history for My Farms records.
3. **Sensor Registration** → loads existing sensors for the farm and saves the full sensor set (`POST /api/sensors`). A current reading is optional for existing sensors and, when provided, is validated/stored via `/api/sensor-data`.
4. **Sensor data ingestion** → readings are sent to `/api/sensor-data` or `/api/sensors/readings`, **validated and normalized** (`src/lib/sensorValidation.ts`), then **appended** to `sensor_readings` with timestamps (history is kept, not overwritten).
5. **Weather** → `/api/weather` resolves farm coordinates/location, fetches current/forecast from OpenWeatherMap, and stores/caches results for reuse and resilience.
6. **Viewing** → Dashboard, My Farms, Field Monitoring, Sensor History, Weather, etc. read from session-scoped APIs/DB so each farmer sees only their own data. The dashboard refetches on load and when returning (focus/tab visible) so counts reflect recent changes.

### Authentication & data isolation
- Session cookie is **httpOnly**; APIs identify the farmer from the session (client-supplied farmer IDs are ignored for protected data).
- Middleware protects app routes and redirects unauthenticated users to `/login`.
- **Isolation:** each farmer can only access their own farm, sensors, and readings.

### Validation & normalization (sensor readings)
Readings are checked before storage/displayed status:
- **Ranges (typical):** soil moisture 0–100%, temperature -50–60°C (and related temp metrics), humidity 0–100%, rainfall/water-level as supported by rules.
- **Unit normalization:** supported conversions (e.g. °F/K to °C, inches/cm to mm, fractions to %) where applicable.
- **Status/quality:** valid, invalid, missing; richer records may carry `quality_flag` (ok/warning/invalid), warnings, and raw payload.
- Invalid/out-of-range/duplicate/timestamp issues are rejected or flagged per endpoint rules.

---

## 5. Navigation & sidebar (authenticated app)

After login you see a **common left sidebar** (collapsible on desktop, menu button on mobile) with the active module highlighted. Sections/modules:

| Section | Module (route) | Purpose |
|---|---|---|
| MAIN | Dashboard (`/dashboard`) | Overall overview: farm, sensors, weather, quick status |
| FARM MANAGEMENT | My Farms (`/farms`) | View registered farm/crop records with per-row update |
| | Crop Information (`/crop-information`) | View current crop details and crop history |
| MONITORING | Field Monitoring (`/field-monitoring`) | Latest/current field conditions and recent trend |
| | Sensor Management (`/sensor-management`) | Manage/view registered sensors and last readings |
| | Sensor History (`/sensor-history`) | Historical table + graphs from stored readings |
| | Weather Information (`/weather`) | Current weather and forecast for farm |
| SMART IRRIGATION | Irrigation & Schedule (`/irrigation-prediction`) | Rule-based watering guidance and schedule planner |
| | Water Requirement Analysis (`/water-requirement`) | Rule-based/context analysis from available data |
| | Irrigation Recommendations (`/irrigation-recommendations`) | Farmer-friendly rule-based guidance |
| ACCOUNT | Farmer Profile (`/profile`) | Farmer registration details |
| | Language Settings (`/language-settings`) | Choose English/Hindi/Kannada |
| | Logout (sidebar action) | Ends session and returns to login |

**Public pages:** `/` (home), `/register`, `/login`. Farm registration is available at `/farm-registration` (from My Farms actions/links). Dataset/ML pages may exist via direct routes but are not shown in the sidebar.

> Modules without backend/model data show unavailable/not-integrated states rather than fabricated predictions. app-level navigation/titles support English/Hindi/Kannada; full content translation across every module is partial.

---

## 6. Modules and fields explained (page by page)

### 6.1 Home (`/`)
- **Purpose:** Introduce BHOOMI and let users register or log in.
- **What you see:** Hero/marketing content, benefits/how-it-works, links to **Register** and **Login**, language switcher.
- **Why:** Entry point for new and returning farmers.

### 6.2 Farmer Registration (`/register`)
Creates your account (saved in the database; password stored securely/hashed).

| Field | Why added / what it does |
|---|---|
| Farmer Name | Identifies the farmer in the app/profile. |
| Mobile Number | Your login ID and unique account identifier (validated format). |
| Password | Secures the account (minimum length enforced); stored hashed, not plain text. Show/Hide toggles visibility while typing. |
| Village | Part of your location; helps describe farm context and supports location/weather resolution. |
| District | Location detail for farm/weather context. |
| State | Location detail for farm/weather context. |
| Preferred Language | Sets initial UI language (English/Hindi/Kannada). |

**Actions:** Submit → account created (and session established in current flow) then proceed to farm registration. Errors shown for missing/invalid/duplicate fields.

### 6.3 Login (`/login`)
| Field | Why added / what it does |
|---|---|
| Mobile Number | Identifies which farmer account to sign in. |
| Password | Verifies identity against stored secure credentials. |
| Show/Hide | Lets you confirm typed password. |

**Actions:** Login → session cookie set → redirect to Dashboard. Invalid/missing credentials show a clear message. Rate limiting protects against repeated failed attempts.

### 6.4 Farm Registration (`/farm-registration`)
Stores farm and crop details used across monitoring, weather, and insights.

| Field | Why added / what it does |
|---|---|
| Farm Name | A friendly name to identify the farm. |
| Farm Location | Specific location/landmark; used (with village/district/state) to resolve weather coordinates. |
| Village | Location granularity for records and geocoding context. |
| District | Regional location for records/weather lookup. |
| Farm Area | Size of cultivated area; needed for planning/records. |
| Area Unit | Unit for area (e.g. acres/hectares/cents) so the number is meaningful. |
| Soil Type | Affects crop behavior and advisory context (e.g. loamy, clay, sandy). |
| Crop Name | Which crop is grown; used in crop info and rule-based insights. |
| Planting Date | When crop was planted; helps interpret growth stage/timing. |
| Crop Growth Stage | Current stage (e.g. newly planted/growing/flowering/fruiting/harvest); used for context/advice ranges. |

**Actions:** Save → stores/updates farm for the logged-in farmer (API). Data feeds Dashboard, Crop Information, Weather, Field Monitoring.

### 6.5 My Farms (`/farms`)
- **Purpose:** View registered farm/crop records for the account.
- **Shows:** A table of registered records (from crop history/current farm data) with farm, location, crop, soil, planting date, growth stage, and an **Update** action on each row; record count and option to register/add farm details.
- **Why:** Quick access to past/current records and per-row update without a separate current-farm details block. Note: the app maintains one farm profile per account; registrations/updates are tracked as records.

### 6.6 Crop Information (`/crop-information`)
- **Purpose:** Focused view of crop-related details.
- **Shows:** Crop name, planting date, growth stage, soil type, farm, location (labels translated where applicable).
- **Why:** Farmers can quickly check crop/soil/stage without scanning all farm fields. Empty values shown as “Not set” with prompt to update farm details.

### 6.7 Sensor Registration (`/sensor-registration`)
Registers sensor devices for the farm. Existing sensors are preloaded so you can add or edit sensors and save the full set without losing previously registered sensors.

| Field | Why added / what it does |
|---|---|
| Sensor Name | Human-friendly name (e.g. “North field moisture sensor”). |
| Sensor ID | Unique identifier/code for the physical/logical sensor; used to tag readings and history. |
| Sensor Type | What it measures (e.g. soil moisture, temperature, humidity, etc.) so values are validated correctly. |
| Associated Farm | Links the sensor to the correct farm. |
| Sensor Location | Where on the farm the sensor is installed (helps interpret readings). |
| Installation Date | When installed; useful for maintenance/history context. |
| Status | Active/Inactive — indicates whether the sensor should be considered in use. |
| Current Reading Value | Optional current reading to validate/store now (recommended for new sensors; not required when saving existing sensor details). |

**Actions:** Add another sensor, remove, submit. Provided readings are validated before save; saved sensors are summarized on success. Dashboard counts reflect the saved sensor set when you return to the dashboard.

### 6.8 Sensor Management (`/sensor-management`)
- **Purpose:** Professional overview of registered sensors.
- **Table columns:** Sensor ID, sensor name, type, associated farm, location, registration/install date, status, last received reading.
- **Why:** Track devices, status, and whether data is arriving. Provides actions/links to register/update sensors and input data per available functionality.

### 6.9 Sensor Data Input (`/sensor-data-input`)
Manual entry of readings (kept as a functional page; accessible from Sensor Management). Uses ingestion API with validation/normalization and stores historical records.

| Field | Why added / what it does |
|---|---|
| Sensor ID | Select/identify which sensor the reading belongs to. |
| Soil moisture (%) | Soil water content; key for irrigation decisions (validated range). |
| Soil temperature (°C) | Soil condition affecting roots/growth. |
| Air temperature (°C) | Ambient condition context. |
| Humidity (%) | Air moisture; affects evapotranspiration/weather context. |
| Rainfall (mm) | Precipitation amount affecting irrigation need. |
| Water level (%) | Water availability indicator (if applicable). |

**Actions:** Submit → API validates/normalizes and stores reading(s) with quality/status/warnings as applicable.

### 6.10 Sensor History (`/sensor-history`) – high priority
Shows **actual historical readings from PostgreSQL** for your farm (no fabricated data). Filters and graphs update the view.

**Controls/filters**
| Control | Why / what it does |
|---|---|
| From / To (date range) | Limits records and charts to a period you care about. |
| Farm | Shows which farm’s data is displayed (session farm context). |
| Sensor | Focus on one sensor or view all. |
| Data quality | Filter by valid/ok, warning, or invalid readings. |
| Status | Filter by reading validity status (where supported). |
| Search | Quickly find rows by sensor/source/quality/status/time text. |
| Pagination / Latest-first | Navigate large histories; newest readings shown first. |
| Export CSV | Download filtered history for records/analysis (if supported by API). |

**Historical Sensor Readings table (example layout)**
| Column | Meaning |
|---|---|
| Timestamp | Date and time the reading was recorded. |
| Sensor | Sensor ID that reported the value. |
| Moisture | Soil moisture (%) at that time. |
| Humidity | Relative humidity (%) at that time. |

**Detailed readings table** (when supported by stored data): includes soil/air temperature, rainfall, water level, data source, data quality/status, farm, etc.

**Graphs (actual data, responsive to filters/range)**
- **Soil moisture trend:** line chart of moisture over time (see changes clearly).
- **Temperature & humidity/rainfall trends:** selectable metric line charts.
- **Multiple sensor comparison:** compare the same metric across sensors over the selected period.

**Why:** Helps farmers/reviewers understand patterns over time, not just the latest value. If no data exists, a clear empty state explains readings will appear after sensors submit data.

### 6.11 Field Monitoring (`/field-monitoring`)
- **Purpose:** Current conditions snapshot.
- **Shows:** Latest soil moisture, soil/air temperature, humidity, rainfall, water level (as available), sensor status/count, last reading time, and recent trend chart from stored readings.
- **Why:** Quick “what is happening now” view; distinguishes latest readings from historical trends (history page gives deeper analysis).

### 6.12 Weather Information (`/weather`)
- **Purpose:** Weather for the registered farm location (server-side OpenWeatherMap integration).
- **Shows:** Current temperature/condition, humidity, rainfall (if available), wind speed/pressure (if available), forecast details and trend charts, last updated/refreshed state, loading/error handling.
- **Why:** Weather affects irrigation need; shown per farm context. If key/location/service unavailable, a neutral/unavailable state is shown.

### 6.13 Dashboard (`/dashboard`)
- **Purpose:** Single overview after login.
- **Sections/cards:** overview counts (farm profile, total/active sensors), current key metrics (moisture/temperature/humidity when available), farm overview, weather overview, sensor monitoring summary, and irrigation/status summaries.
- **Why:** Fast status check without opening every module. Uses actual API/DB data and refetches on load and on return (window focus/tab visible) so counts and latest values stay current after changes. Total farms reflects the single farm profile per account (0/1).

### 6.14 Irrigation modules
| Module | What it shows / why |
|---|---|
| Irrigation Prediction (`/irrigation-prediction`) | Displays real ML predictions only if a model/API is integrated; otherwise clearly states not available (no fabricated output). |
| Irrigation Schedule (`/irrigation-schedule`) | Shows actual schedules if available; otherwise unavailable (no fabricated schedules). |
| Water Requirement Analysis (`/water-requirement`) | Explains context using available farm/crop/moisture/weather/rule-based insights; no invented quantitative calculations if backend does not compute them. |
| Irrigation Recommendations (`/irrigation-recommendations`) | Farmer-friendly **rule-based** guidance from available insights (not AI), when data exists. |

### 6.15 Data & AI modules
| Module | What it shows / why |
|---|---|
| Dataset Management (`/dataset-management`) | Dataset/import/readiness info and preview/download when ML dataset APIs/data exist; otherwise shows unavailable/migration/import state. |
| ML Model Information (`/ml-model`) | Model/readiness/training status if available; otherwise not integrated/unavailable. |
| Prediction History (`/prediction-history`) | Historical predictions if stored; otherwise unavailable. |

### 6.16 Account modules
| Module | What it shows / why |
|---|---|
| Farmer Profile (`/profile`) | Confirms logged-in farmer and farm summary details. |
| Language Settings (`/language-settings`) | Select app language (English/Hindi/Kannada), saved for consistent multilingual use. |

---

## 7. Worked example (end-to-end)

**Example scenario:** Farmer “Ravi” wants to track moisture for his paddy field.

1. **Register (`/register`)**
   - Name: `Ravi Kumar`, Mobile: `9876543210`, Password: `********` (≥8 chars), Village: `Kollengode`, District: `Palakkad`, State: `Kerala`, Language: `English`.
   - *Result:* account created, Ravi proceeds/logs in.

2. **Login (`/login`)**
   - Mobile `9876543210` + password → session created → redirected to Dashboard.

3. **Farm Registration (`/farm-registration`)**
   - Farm Name: `Ravi Paddy Field`, Location: `Near canal road`, Village: `Kollengode`, District: `Palakkad`, Area: `2`, Unit: `acres`, Soil: `Clay`, Crop: `Rice`, Planting Date: `2026-06-01`, Stage: `Growing`.
   - *Result:* farm saved; used for weather and crop/monitoring context.

4. **Sensor Registration (`/sensor-registration`)**
   - Sensor Name: `Field Moisture 1`, Sensor ID: `S01`, Type: `Soil moisture`, Associated Farm: `Ravi Paddy Field`, Location: `North plot`, Install Date: `2026-06-05`, Status: `Active`, Current Reading: `45`.
   - *Result:* reading validated/stored and sensor registered (API behavior applies).

5. **Submit more readings (`/sensor-data-input` or APIs)**
   - `S01` at 10:00 → moisture 42%, humidity 70%
   - `S01` at 11:00 → moisture 38%, humidity 68%
   - *Result:* each valid reading appended to `sensor_readings` with timestamps.

6. **View Sensor History (`/sensor-history`)**
   - Table shows (example): `09:00 AM | S01 | 45% | 72%`, `10:00 AM | S01 | 42% | 70%`, `11:00 AM | S01 | 38% | 68%` (illustrative format).
   - Soil moisture trend graph plots these actual points over time so Ravi can see moisture dropping.
   - Filters/date range/sensor selection update table and charts.

7. **Dashboard/Weather/Monitoring**
   - Dashboard shows farm, sensor counts, latest metrics, and weather for farm location (if API key/location valid).
   - Field Monitoring shows latest conditions; Weather page shows current/forecast when available.

---

## 8. API overview (main endpoints)

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/register` | Create farmer account |
| POST | `/api/login` | Login (sets session) |
| POST | `/api/logout` | Logout (clears session) |
| GET | `/api/me` | Current farmer, farm, sensors (session-scoped) |
| GET/POST | `/api/farm` | Get/update farm details |
| GET/POST | `/api/sensors` | List/register sensors |
| GET/POST | `/api/sensor-data` | Batch ingest validated readings / fetch readings |
| GET/POST | `/api/sensors/readings` | Ingest combined/historical readings / fetch with filters, pagination, CSV |
| GET | `/api/sensors/summary` | Aggregated latest/series/counts/insights for dashboard/monitoring |
| GET | `/api/weather` | Current weather/forecast for farm or coordinates |
| GET | `/api/ml/*` | ML dataset/training readiness endpoints (when migrated/available) |

> Protected endpoints require a valid session; data is scoped to the logged-in farmer.

---

## 9. Database (high-level)

- **`farms`** – farmer account + farm/crop/location/language/coordinates.
- **`sensors`** – registered sensors linked to farm.
- **`sensor_readings`** – append-only historical readings (metrics, value/unit/status, quality/source/warnings, timestamps).
- **`weather_records` / `weather_forecast_cache`** – stored weather snapshots/forecast cache.
- **ML tables/views** (migrations) – dataset/training/feature support when enabled.

---

## 10. Important notes & limitations

- **Real data only:** tables/charts display actual DB/API data. Modules/pages without backend support show unavailable/not-integrated states rather than fabricated predictions or “scientifically verified” claims.
- **Farm model:** one farm profile per account (dashboard farm count is 0/1). Farm/crop registrations and updates are recorded and listed in My Farms/crop history.
- **Sensor registration:** existing sensors are preloaded and the submitted form saves the full sensor set shown; provide a reading value only when you want to validate/store a current reading.
- **Weather:** requires valid `OPENWEATHER_API_KEY` and resolvable farm location/coordinates; placeholder/missing keys and service errors are handled with clear messages.
- **Migrations:** run `npm run migrate` to ensure full schema for extended readings/weather/crop-history features.
- **i18n:** English/Hindi/Kannada supported for app navigation/titles and key labels; content translation is not yet complete across all module pages.
- **Security:** keep `.env.local` private, never expose API keys in frontend, and use a strong `AUTH_SECRET`.
- **Docs/tests:** `docs/api.md` and some tests may lag behind current behavior; verify in your environment (DB, env, server running).

---

## 11. Quick troubleshooting

- **Can’t login / 401:** ensure DB is running, `DATABASE_URL`/`AUTH_SECRET` set, user exists with correct password.
- **No readings/charts:** submit readings via Sensor Data Input or APIs; check selected date range/filters.
- **Weather not loading:** set valid `OPENWEATHER_API_KEY`, restart server, ensure farm location can be geocoded/has coordinates.
- **Missing columns/table errors:** run `npm run migrate`.
- **Build/dev issues:** `npm install`, verify Node version, check `.env.local`.
