# BHOOMI – Farmer Dashboard & Smart Agriculture App

BHOOMI is a web application for farmers to manage farm/crop records, register sensors, submit and review sensor readings, view weather information by farm location, and get irrigation guidance. It is built with **Next.js (App Router)**, **React**, **TypeScript**, **Tailwind CSS**, **PostgreSQL**, and a separate **Python FastAPI ML service** for irrigation prediction.

> **Data integrity:** The app displays stored/API-backed data and does not fabricate sensor readings. ML irrigation outputs are **provisional (not scientifically validated)** and are decision support only. Rule-based guidance and clearly labeled empty/example states are used where appropriate.

---

## 1. Features (current)

- **Authentication:** farmer registration/login/logout with secure session cookie (`bhoomi_session`, JWT via `jose`), session-scoped APIs, and protected routes.
- **Farm & crop records (per-record):** farm profile with saved crop/farm history records (`crop_history`). Each record stores its own crop/stage/soil/location and **farm area/unit** (`farm_area`, `area_unit`, migration 006) so records can have different areas; sensor readings, weather records/cache, and monitoring views are scoped per farm record (with safe handling of legacy data).
- **My Farms:** lists saved farm/crop records for the account (deduplicated) with area, and provides **Update** per record (`/farm-registration?recordId=<id>`) to edit that specific record’s details (including area) used by calculations; a generic add/update path is also available.
- **Dashboard:** overview of farm records count, sensor counts/status, latest field metrics (per selected record where applicable), irrigation overview (rule-based + ML prediction summary when available), recent sensor history, and data readiness.
- **Sensors:**
  - Sensor registration preloads existing sensors and saves the sensor set per farm record.
  - Sensor Management shows registered sensors and sensors with previous recorded readings, with last reading time/count.
  - Sensor Data Input submits only filled measurements (`soil_moisture`, `soil_temperature`, `air_temperature`, `humidity`, `water_level`, `rainfall`) with validation/error feedback.
  - Sensor History and Field Monitoring display stored readings/charts and clear empty states when metrics/readings are not recorded (`–` means not recorded).
- **Weather (per farm/location):** OpenWeatherMap-based current weather and forecast. Weather Information shows sections per farm record/saved location, fetches per-section on demand/refresh, caches and stores results per farm record, and distinguishes saved location from provider-resolved area when different.
- **Irrigation prediction (ML):** `/irrigation-prediction` shows ML predictions per farm record (from available stored data via the FastAPI service) with confidence, probabilities, input/missing-feature details, and a provisional-model notice; plus rule-based guidance and irrigation schedule (saved on device). No fake sensor data is used.
- **Irrigation recommendations:** `/irrigation-recommendations` shows, per selected farm record, **rule-based advice** (sensor/weather thresholds from `/api/sensors/summary`, not ML) alongside the **separate ML prediction** (provisional) when available—clearly distinguished as independent decision-support signals.
- **Water requirement analysis (FAO-56):** `/water-requirement` calls `GET /api/water-requirement?farmRecordId=<id>` to compute a server-side FAO-56-based estimate for the selected farm/crop record (`ETc = ET0 × Kc`, effective rainfall approximation, net irrigation, and volume in litres from record area). ET0/rainfall are fetched from **Open-Meteo** (`et0_fao_evapotranspiration`, `precipitation_sum`) using stored/geocoded coordinates when available. Returns `ok|partial|unavailable` with explicit missing inputs/assumptions/notes; never fabricates ET0, rainfall, Kc, or efficiency. Gross irrigation/volume is shown only if a real irrigation efficiency is configured (currently not configured). Crop/stage Kc mappings are configurable (reference/provisional, with stage normalization and provenance); estimates may be marked provisional.
- **I18n:** English, Hindi (हिन्दी), Kannada (ಕನ್ನಡ) for app navigation/titles and key labels; full content translation across every page is partial.
- **Other modules:** Crop Information, Field Monitoring, Farmer Profile, Language Settings.

---

## 2. Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS, lucide-react |
| Backend (web) | Next.js Route Handlers (`src/app/api/**/route.ts`) |
| ML service | Python FastAPI (`ml-service/`) loading a joblib/scikit-learn model from `ml-model/` |
| Database | PostgreSQL via `pg` (`src/lib/db.ts`) |
| Auth | `jose` JWT in httpOnly cookie (`src/lib/auth.ts`) |
| Weather | OpenWeatherMap server-side (`src/lib/weather.ts`, `/api/weather`) for app weather; Open-Meteo for FAO-56 ET0/rainfall in water requirement (`src/lib/waterRequirement.ts`) |
| Validation | Sensor validation/normalization (`src/lib/sensorValidation.ts`) |
| i18n | `src/lib/i18n.tsx`, `src/translations/{en,hi,kn}.ts` |

**Key folders:** `src/app` (pages + APIs), `src/components`, `src/lib`, `src/translations`, `db/migrations`, `ml-model` (saved models), `ml-service` (FastAPI).

---

## 3. ML models & services (current state)

Two model artifacts exist in `ml-model/`:

| File | Contract | Features | Notes |
|---|---|---|---|
| `bhoomi_irrigation_model.pkl` | **Active (v1)** — used by `ml-service` and Next.js integration | 17 features (`soil_temperature_0-7cm`, `soil_temperature_7-18cm`, `ec`, `ph`, `weather_temp`, `weather_humidity`, `weather_rain`, `weather_pressure`, `weather_wind_speed`, `weather_radiation`, `water_vol_past_4h`, `hour`, `month`, `day_of_year`, `zone_id_Zone 1/2/4`) | Provisional label (e.g. `soil_moisture <= 30`), not scientifically validated. |
| `bhoomi_irrigation_model_v3.pkl` | **Artifact present (not website-integrated)** | 5 features: `crop type` (int 1–2), `Temperature` (air), `Humidity` (0–100), `Soil Moisture` (0–100), `Soil Tempertuer` (soil) | Random Forest v3, target `irrigation`, provisional (not scientifically validated). |

- **FastAPI service (`ml-service/main.py`)** currently loads the **v1** model by default (`../ml-model/bhoomi_irrigation_model.pkl`, override with `BHOOMI_MODEL_PATH`) and exposes: `GET /health`, `GET /model-info`, `POST /predict` for the 17-feature contract (returns prediction/label, irrigation decision, confidence/probabilities, missing-feature info as applicable).
- **Next.js website integration** (`GET /api/ml/predict` → `ml-service /predict`, and irrigation/dashboard UI) is aligned to the **v1 17-feature contract** and shows provisional predictions from available stored sensor/weather data (no fake data).
- **v3 integration is pending:** adopting `bhoomi_irrigation_model_v3.pkl` on the website requires verified mapping of its 5 inputs from existing data (notably `crop type` 1/2 is undocumented/unverified in the app) and updated request/response handling. Do not invent crop-type mappings or fabricate inputs; unsupported predictions must be refused until verified. No embedded evaluation metrics/baseline are documented in the artifacts; no irrigation-duration regression model was found.

---

## 4. Setup

### Prerequisites
- Node.js 18+
- npm
- PostgreSQL
- Python 3.10+ (for ML service)
- OpenWeatherMap API key (for live weather)

### Install (Next.js app)
```bash
npm install
```

### Environment (`.env.local`)
```env
DATABASE_URL=postgresql://<user>:<password>@localhost:5432/bhoomi
AUTH_SECRET=<long-random-secret-at-least-32-chars>
OPENWEATHER_API_KEY=<your_openweathermap_api_key>

# Optional: FastAPI ML service base URL (default used if omitted)
ML_SERVICE_URL=http://127.0.0.1:8000
```

- `DATABASE_URL` **required** for DB-backed features.
- `AUTH_SECRET` **required** (≥ 32 chars). Example: `openssl rand -base64 32`.
- `OPENWEATHER_API_KEY` required for live weather fetches (server-side). Restart the dev server after changing `.env.local`.
- `ML_SERVICE_URL` points Next.js `/api/ml/predict` to the FastAPI service.

### Database
```bash
createdb bhoomi
npm run migrate
```
Runs migrations in `db/migrations/` (including per-farm-record scoping `005_farm_record_scoping.sql` and per-record farm area `006_crop_history_area.sql`).

### ML service setup (`ml-service/`)
```bash
cd ml-service
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

- Default model (current): `ml-model/bhoomi_irrigation_model.pkl` (v1, 17 features), matching the current website integration.
- Optional env: `BHOOMI_MODEL_PATH` to override the model path (e.g. to point to `ml-model/bhoomi_irrigation_model_v3.pkl` for the 5-feature artifact; **website v3 integration/mapping is not yet implemented**).

### Run locally (both services)

**Recommended (saved):** run Next.js + ML service together (starts ML on `127.0.0.1:8000` if `ml-service/.venv` is set up and the port is free; Ctrl+C stops both):
```bash
npm run dev:all      # http://localhost:3000
```

**Or run separately:**

Terminal 1 – **FastAPI ML service**:
```bash
npm run ml           # or: npm run ml:dev  (auto-reload)
# equivalent: cd ml-service && source .venv/bin/activate && uvicorn main:app --host 127.0.0.1 --port 8000
```
- Health: `http://127.0.0.1:8000/health`
- Model info: `http://127.0.0.1:8000/model-info`
- Predict: `POST http://127.0.0.1:8000/predict`

Terminal 2 – **Next.js app**:
```bash
npm run dev          # http://localhost:3000
```

> **Note:** ML predictions require the FastAPI service to be running (`ML_SERVICE_URL`, default `http://127.0.0.1:8000`). If it is not running/reachable, `/irrigation-prediction` shows “Could not reach ML service…” and data unavailable—start it with `npm run ml` or use `npm run dev:all`. Keep the ML process running while using the app.

Other checks:
```bash
npm run build    # production build/typecheck
npm run lint
npm test
```

---

## 5. How it works

1. **Register/Login:** creates/validates farmer account and sets session cookie.
2. **Farm registration/update:** saves farm profile (`farms`) and records crop/farm history (`crop_history`) per record. Use **My Farms → Update** on a specific row (`/farm-registration?recordId=<id>`, `GET/POST /api/farm?farmRecordId=<id>`) to edit that record’s crop/area/stage; its `farm_area/area_unit` is stored per record and used by calculations (e.g. water requirement).
3. **Sensor registration:** stores the sensor set per farm record. Previously recorded sensor IDs remain visible via reading history.
4. **Sensor ingestion:** readings posted to `/api/sensors/readings` (or supported endpoints) are validated/normalized and appended to `sensor_readings` (scoped per farm record). Missing metrics are stored as null/`–` in UI.
5. **Weather (app):** `/api/weather` resolves coordinates from the farm/record location, fetches current/forecast from OpenWeatherMap, and caches/stores results per farm record.
6. **ML irrigation prediction:** `GET /api/ml/predict` (session-scoped) gathers each farm record’s latest stored sensor/weather inputs, calls the FastAPI `/predict` service, and returns per-farm prediction, confidence/probabilities, and input/missing-feature details with a provisional notice (v1 17-feature contract; v3 website integration pending — see section 3).
7. **Water requirement (FAO-56):** `GET /api/water-requirement?farmRecordId=<id>` reads the selected record’s crop/stage/area (and coordinates/location), fetches daily ET0 and rainfall from Open-Meteo, applies configured/validated Kc and effective-rainfall logic to compute `ETc`, net irrigation, and volume (litres). Returns `ok|partial|unavailable` with explicit missing items/assumptions/provenance; does not compute gross irrigation without configured efficiency and does not fabricate missing values.
8. **Views:** Dashboard, My Farms, Field/Sensor/Weather/Irrigation pages read session-scoped data for the logged-in farmer.

### Auth & isolation
- APIs resolve the farmer from the verified session (JWT cookie), not frontend-supplied user IDs; protected data is scoped to that farmer and, where applicable, to the selected farm record.

---

## 6. Main modules & routes

| Area | Route | Purpose |
|---|---|---|
| Public | `/`, `/register`, `/login` | Landing, account creation, login |
| Main | `/dashboard` | Overview, counts, latest metrics, irrigation overview (rule-based + ML), sensor history |
| Farm | `/farms`, `/farm-registration` (`?recordId=<id>` to edit a specific record), `/crop-information` | Saved farm/crop records (with per-record area), add/update details, crop info/history |
| Monitoring | `/field-monitoring`, `/sensor-management`, `/sensor-history`, `/sensor-data-input`, `/weather` | Field conditions, sensors, historical readings, manual input, weather by location/record |
| Irrigation | `/irrigation-prediction`, `/water-requirement`, `/irrigation-recommendations` | ML prediction (provisional), FAO-56 water requirement estimate (per record), and rule-based/ML recommendations shown separately; schedule planning |
| Account | `/profile`, `/language-settings` | Farmer details and language selection |

---

## 7. API overview (main endpoints)

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/register`, `/api/login`, `/api/logout` | Auth/session |
| GET | `/api/me` | Session farmer, farm profile, sensors |
| GET/POST | `/api/farm` | Get/update farm profile and crop-history records; supports `?farmRecordId=<id>` / `farmRecordId` to load/update a specific farm/crop record (including per-record area) |
| GET | `/api/crop-history` | Saved crop/farm history records (including per-record `farm_area`/`area_unit`) |
| GET/POST | `/api/sensors` | List/register sensors per farm record |
| GET/POST | `/api/sensors/readings` | Store readings / fetch historical readings (filters/export) |
| GET/POST | `/api/sensor-data` | Sensor data ingestion (validated) |
| GET | `/api/sensors/summary` | Aggregated latest/counts/series/insights (rule-based) |
| GET | `/api/weather` | Current/forecast weather (per farm record or location) |
| GET | `/api/ml/predict` | Session-scoped ML irrigation prediction via FastAPI service (v1 contract) |
| GET | `/api/water-requirement` | FAO-56 water requirement estimate per farm record (`?farmRecordId=<id>`, Open-Meteo ET0/rainfall, explicit ok/partial/unavailable) |
| GET | `/api/ml/dataset-summary` | ML dataset/training-data availability summary |

**FastAPI ML service** (default `http://127.0.0.1:8000`): `GET /health`, `GET /model-info`, `POST /predict`.

---

## 8. Database (high level)

- `farms` – farmer account/profile, location, crop/farm details (profile-level area), coordinates, language.
- `crop_history` – saved farm/crop records (scoped via `farm_record_id` associations in migration 005) including per-record `farm_area`/`area_unit` (migration 006).
- `sensors` – registered sensors per farm/record.
- `sensor_readings` – append-only readings (metrics, status/quality, source, timestamps), scoped per farm record.
- `weather_records`, `weather_forecast_cache` – stored weather snapshots and forecast cache (per farm record).
- Additional migration tables/views support ML/dataset/irrigation features where enabled.

Run `npm run migrate` after schema changes or on new environments.

---

## 9. Notes & limitations

- **ML (provisional):** model outputs are **not scientifically validated** and depend on available stored inputs; missing features may be reported/handled by the service. No fake sensor data is used.
- **v3 integration status:** `ml-service`/website currently use the **v1 (17-feature)** model contract; `bhoomi_irrigation_model_v3.pkl` (5-feature) is present but **not integrated** into the website. Full v3 integration requires a verified `crop type` (1/2) mapping and updated handling—do not guess mappings or fabricate inputs. No embedded evaluation metrics/baseline are documented in artifacts; no irrigation-duration regression model was found.
- **ML service availability:** if `ml-service` is not running/reachable or inputs are unavailable, prediction endpoints/UI show a clear unavailable/no-data state (rule-based guidance remains available).
- **Water requirement:** FAO-56 estimate only; **gross irrigation depth/volume unavailable** until a real irrigation efficiency is configured (`CONFIGURED_IRRIGATION_EFFICIENCY` is null by design). ET0/rainfall come from Open-Meteo and require resolvable coordinates (missing/unavailable values are never treated as zero). Kc/stage mappings and effective-rainfall approximation are configurable reference/provisional (not site-validated); some crops/stages may be `provisional_unvalidated` or unavailable—shown explicitly. Crop `vegetables` uses a generic mapping.
- **Per-record area:** water requirement uses the **selected crop_history record’s** `farm_area/area_unit`; update it via **My Farms → Update** on that record (`?recordId=<id>`). Changes made only to the profile/generic path may not update a different record until saved for that record.
- **Sensor history:** only metrics actually recorded are shown; blank fields indicate missing/not-submitted values.
- **Weather:** depends on valid `OPENWEATHER_API_KEY`, server restart after env changes, network access, and a geocodable/specific location or saved coordinates.
- **i18n:** navigation and key UI labels are localized; not all page content is fully translated.
- **Known warnings:** Next.js may report `middleware` file convention deprecation (`proxy` migration pending).
- **Build:** `npx tsc --noEmit` and `npm run build` pass in the current state (warnings may remain).

---

## 10. Troubleshooting

- **ML prediction unavailable:** start the FastAPI service (`npm run ml`, or `npm run dev:all` to run it with Next.js), confirm `ML_SERVICE_URL` (default `http://127.0.0.1:8000`), and check `GET /health`/`/model-info`. Current website integration expects the **v1 17-feature** service/model contract. If predictions appear then disappear later, the ML process likely stopped—restart it (or use `npm run dev:all`, which keeps it running with the dev server).
- **ML prediction no data:** submit valid sensor readings and ensure required stored sensor/weather data is available for the selected farm record.
- **Water requirement unavailable/partial:** ensure the selected farm/crop record has crop, growth stage, and **its own** farm area/unit saved (edit via My Farms → that record), and that the farm has resolvable coordinates/location for Open-Meteo ET0/rainfall. Missing/unsupported crops/stages or unconfigured efficiency are reported explicitly (gross irrigation remains unavailable until efficiency is configured).
- **Water requirement shows old area:** save the area on the **specific record** (My Farms → Update for that row, `?recordId=<id>`), then reload Water Requirement for that same record.
- **Weather unavailable/unauthorized:** verify `OPENWEATHER_API_KEY` in `.env.local`, restart dev server, ensure farm location is specific/geocodable, then refresh Weather.
- **Missing sensor values (`–`):** submit a new reading including that metric in Sensor Data Input.
- **DB errors/missing tables/columns:** run `npm run migrate` and confirm `DATABASE_URL`.
- **Auth issues:** confirm `AUTH_SECRET` is set (≥32 chars) and session cookies are available.
