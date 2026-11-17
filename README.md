# BHOOMI – Complete Guide (Modules, Fields & How It Works)

BHOOMI is a web application for farmers to register their farm and sensors, record sensor readings, store historical data, and view weather and farm insights in one place. It is built with **Next.js (App Router)**, **React**, **TypeScript**, and **PostgreSQL**.

This README explains the **modules/pages**, **key fields and actions**, **how data flows**, and includes a **worked example**.

---

## 1. What BHOOMI does

1. A farmer **creates an account** and **logs in** (session-based auth).
2. The farmer **registers/updates farm and crop details** (one farm profile per account; crop updates are recorded in crop history).
3. The farmer **registers sensors** and can submit readings.
4. Sensor readings are **validated, normalized, and appended as history** in PostgreSQL (not overwritten).
5. The app fetches **weather for the farm location** from OpenWeatherMap when configured.
6. **Dashboard and monitoring pages** show summaries, latest readings, charts, and status based on stored/API data. The dashboard includes farm/sensor counts, weather overview, and a sensor history preview (recent records or a labeled example when no readings exist). Some pages show clearly labeled example/demo data when no real data exists.

**Languages:** English, Hindi (हिन्दी), Kannada (ಕನ್ನಡ). App navigation/titles and key labels support the selected language; content translation is not yet complete across every module page.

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
- `DATABASE_URL` (**required**): PostgreSQL connection for auth, farms, sensors, readings, weather, and history.
- `AUTH_SECRET` (**required**, ≥32 chars): signs session cookies. Generate e.g. `openssl rand -base64 32`.
- `OPENWEATHER_API_KEY`: needed for live current/forecast weather (server-side only). Placeholder/empty values are treated as not configured. After setting/changing the key, restart the dev server. Weather is shown on the Dashboard (weather overview) and Weather Information module when the farm location can be geocoded/has coordinates.

### Database
```bash
createdb bhoomi        # example
npm run migrate        # apply migrations (recommended)
```
Migrations add extended reading/weather/ML tables and `crop_history` used by farm/crop records.

### Run
```bash
npm run dev
# open http://localhost:3000
```
Other scripts: `npm run build`, `npm start`, `npm run lint`, `npm test`, `npm run migrate`, `npm run simulate`, `npm run generate:sample`, `npm run import:dataset`, `npm run test:integration`.

> **Note:** DB-backed pages/APIs require PostgreSQL and env vars. Live weather requires a valid active `OPENWEATHER_API_KEY`, a geocodable farm location/coordinates, and a server restart after env changes.

---

## 4. How the system works (end-to-end data flow)

1. **Register/Login** → creates a farmer record in `farms` and a secure session cookie (`bhoomi_session`). Protected pages require a valid session.
2. **Farm Registration** → saves/updates farm and crop details for the logged-in farmer (`POST /api/farm`); crop entries are recorded to crop history for My Farms records.
3. **Sensor Registration** → loads existing sensors for the farm and saves the full sensor set (`POST /api/sensors`). A current reading is optional for existing sensors and, when provided, is validated/stored via `/api/sensor-data`.
4. **Sensor data ingestion** → readings are sent to `/api/sensor-data` or `/api/sensors/readings`, **validated and normalized** (`src/lib/sensorValidation.ts`), then **appended** to `sensor_readings` with timestamps (history is kept, not overwritten).
5. **Weather** → `/api/weather` resolves farm coordinates/location, fetches current/forecast from OpenWeatherMap, and stores/caches results for reuse and resilience.
6. **Viewing** → Dashboard, My Farms, Field Monitoring, Sensor History, Weather, etc. read from session-scoped APIs/DB so each farmer sees only their own data. The dashboard refetches on load and when returning (focus/tab visible) so counts reflect recent changes, and shows a recent sensor history preview (or labeled example records if none exist).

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
| Farm Name | Identifies the farm. |
| Farm Location | Specific location/landmark; used (with village/district/state) to resolve weather coordinates. |
| Village / District | Location details for records and geocoding context. |
| Farm Area / Area Unit | Cultivated area and unit (acres/hectares/cents). |
| Soil Type | Crop/advisory context (e.g. loamy, clay, sandy). |
| Crop Name | Current crop; used in crop info and rule-based insights. |
| Planting Date | Helps interpret crop timing/growth stage. |
| Crop Growth Stage | Current stage (e.g. newly planted/growing/flowering/fruiting/harvest). |

**Actions:** Save → stores/updates the farm profile for the logged-in farmer (`POST /api/farm`) and records crop entries to history when applicable.
- `/farm-registration?new=1`: clean/blank add flow.
- `/farm-registration`: preloads current farm for update. Access from My Farms actions/links.

### 6.5 My Farms (`/farms`)
- **Purpose:** View registered farm/crop records for the account.
- **Shows:** A table of registered records (from crop history/current farm data) with farm, location, crop, soil, planting date, growth stage, and an **Update** action on each row; record count and option to register/add farm details.
- **Why:** Quick access to past/current records and per-row update without a separate current-farm details block. Note: the app maintains one farm profile per account; registrations/updates are tracked as records.

### 6.6 Crop Information (`/crop-information`)
- **Purpose:** View and manage crop details and planting history.
- **Shows:** Current crop details, **crop history (all crops planted)** for the account, and a separate form to add/update crop details (farm name, crop, planting date, growth stage, soil type, location).
- **Why:** Keeps a record of crops planted over time (`GET /api/crop-history`, recorded via farm/crop updates) without a separate calendar/alerts module. Empty states guide the user to add details.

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
- **Purpose:** Overview of registered sensors for the farm.
- **Shows:** Sensor ID, name, type, associated farm, location, registration/install date, status, and last received reading.
- **Why:** Track devices and whether data is arriving. When no sensors are registered, clearly labeled **example sensors** are shown to illustrate the layout, with links to register sensors or input data.

### 6.9 Sensor Data Input (`/sensor-data-input`)
Manual entry of readings (accessible from Sensor Management). Uses ingestion APIs with validation/normalization and stores historical records.

| Field | What it does |
|---|---|
| Sensor ID | Identifies which sensor the reading belongs to. |
| Soil moisture (%) | Soil water content (validated range). |
| Air/soil temperature, humidity, rainfall, water level | Environmental/field metrics as supported by the API. |

**Actions:** Submit → validates/normalizes and stores reading(s). The form is prefilled with **sample values** for testing and submits real readings to `/api/sensors/readings`.

### 6.10 Sensor History (`/sensor-history`)
Shows historical readings for your farm from PostgreSQL.

- **Table:** timestamped sensor readings (e.g. moisture, temperature, humidity as available) without quality/status/search filter columns.
- **Charts:** “Sensor metric trends” and related trend views based on available stored readings.
- **When empty:** clearly labeled **example readings/charts** are shown to illustrate the layout; real data appears after readings are submitted. No fabricated production data is presented as real.

### 6.11 Field Monitoring (`/field-monitoring`)
- **Purpose:** Current conditions snapshot.
- **Shows:** Latest conditions, sensor/reading counts, and soil moisture trend based on stored readings (no registered-sensors table/filter column).
- **When empty:** clearly labeled **example data/trend** is shown to illustrate the layout. Real values appear after sensors submit readings.

### 6.12 Weather Information (`/weather`)
- **Purpose:** Weather for the registered farm location (server-side OpenWeatherMap integration).
- **Shows:** Current temperature/condition, humidity, rainfall (if available), wind speed/pressure (if available), forecast details and trend charts, last updated/refreshed state, loading/error handling.
- **Why:** Weather affects irrigation need; shown per farm context. Requires a valid `OPENWEATHER_API_KEY` in `.env.local` (restart server), a registered farm with geocodable location/coordinates, and network access to OpenWeatherMap. If unavailable/misconfigured, clear error states are shown (or cached saved weather when available). Dashboard shows the same weather overview for the farm.

### 6.13 Dashboard (`/dashboard`)
- **Purpose:** Single overview after login.
- **Sections/cards:** overview counts (farm profile, total/active sensors), current key metrics (moisture/temperature/humidity when available), farm overview, weather overview (current weather + short forecast from OpenWeatherMap when configured), sensor monitoring summary, **sensor history** preview (recent stored readings table, or labeled example records when no readings exist), and irrigation/status summaries.
- **Why:** Fast status check without opening every module. Uses actual API/DB data and refetches on load and on return (window focus/tab visible) so counts and latest values stay current after changes. Total farms reflects the single farm profile per account (0/1); sensor counts reflect registered sensors.
- **Example (sensor history preview when empty):** shows sample rows such as `SENSOR-001 | moisture 42% | temp 29°C | humidity 68%` labeled as example data until real readings are submitted.

### 6.14 Irrigation modules
| Module | What it shows / why |
|---|---|
| Irrigation & Schedule (`/irrigation-prediction`) | Merged module: rule-based watering need/chance (from available summary/advisory data) and a detailed schedule planner (frequency/times/days/duration/quantity/notes/status). Schedules are saved client-side (`localStorage`) because no backend schedule API exists. `/irrigation-schedule` redirects here. |
| Water Requirement Analysis (`/water-requirement`) | Context from available farm/crop, latest moisture, ideal range/advisory, and rain/weather info (rule-based). No fabricated calculations. |
| Irrigation Recommendations (`/irrigation-recommendations`) | Farmer-friendly **rule-based** guidance from available insights (not AI). |

### 6.15 Dataset / ML pages (not in sidebar)
Dataset/ML-related pages may exist via direct routes but are not shown in the sidebar:
- **Dataset Management (`/dataset-management`)** – dataset status/preview from available APIs only.
- **ML Model (`/ml-model`)** and **Prediction History (`/prediction-history`)** – redirect to Dataset Management. No fabricated ML predictions are shown.

### 6.16 Account modules
| Module | What it shows / why |
|---|---|
| Farmer Profile (`/profile`) | Farmer registration details only (name, mobile, village, district, state, address, preferred language). |
| Language Settings (`/language-settings`) | Select app language (English/Hindi/Kannada), saved for consistent use across supported UI. |

---

## 7. Worked example (end-to-end)

**Example scenario:** Farmer “Ravi” wants to track moisture for his paddy field.

1. **Register (`/register`)** – create account (name, mobile, password, village/district/state, preferred language) and proceed.
2. **Farm Registration (`/farm-registration`)** – save farm/crop details (e.g. `Ravi Paddy Field`, Palakkad, 2 acres, clay, rice, planting date, stage). This sets the farm profile and records crop history.
3. **Sensor Registration (`/sensor-registration`)** – add sensor `S01` (soil moisture, North plot, active). Optionally provide a current reading to validate/store now.
4. **Submit readings** via Sensor Data Input or APIs – readings are validated/normalized and appended to `sensor_readings` with timestamps.
5. **View data** – Dashboard shows farm/sensor counts and latest metrics (refetches on return), Field Monitoring and Sensor History show trends/tables from stored data (or labeled examples when empty), Weather shows current/forecast when a valid API key and geocodable location are configured.
6. **My Farms (`/farms`)** – review registered farm/crop records and use per-row **Update** to edit farm details. Irrigation & Schedule provides rule-based guidance and a local schedule planner.

---

## 8. API overview (main endpoints)

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/register` | Create farmer account |
| POST | `/api/login` | Login (sets session) |
| POST | `/api/logout` | Logout (clears session) |
| GET | `/api/me` | Current farmer, farm, sensors (session-scoped) |
| GET/POST | `/api/farm` | Get/update farm details (records crop history on update) |
| GET | `/api/crop-history` | Crop history records for the logged-in farm/account |
| GET/POST | `/api/sensors` | List/register sensors (saves full sensor set) |
| GET/POST | `/api/sensor-data` | Validate/ingest readings / fetch readings |
| GET/POST | `/api/sensors/readings` | Ingest readings / fetch history with filters, pagination, CSV |
| GET | `/api/sensors/summary` | Aggregated latest/series/counts/insights for dashboard/monitoring |
| GET | `/api/weather` | Current weather/forecast for farm or coordinates |
| GET | `/api/ml/*` | Dataset/ML endpoints when available (migrated/configured) |

> Protected endpoints require a valid session; data is scoped to the logged-in farmer. See `docs/api.md` for additional details (may lag behind current behavior).

---

## 9. Database (high-level)

- **`farms`** – farmer account + farm/crop/location/language/coordinates.
- **`sensors`** – registered sensors linked to farm.
- **`sensor_readings`** – append-only historical readings (metrics, value/unit/status, quality/source/warnings, timestamps).
- **`weather_records` / `weather_forecast_cache`** – stored weather snapshots/forecast cache.
- **`crop_history`** – recorded crop/farm planting entries shown in My Farms/Crop Information (migration 004; calendar-related tables may exist but calendar UI/routes are removed).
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
