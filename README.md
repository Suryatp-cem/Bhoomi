# BHOOMI – Farmer Dashboard & Smart Agriculture App

BHOOMI is a web application for farmers to manage farm/crop records, register sensors, submit and review sensor readings, view weather information by farm location, and get irrigation guidance. It is built with **Next.js (App Router)**, **React**, **TypeScript**, **Tailwind CSS**, **PostgreSQL**, and a separate **Python FastAPI ML service** for irrigation prediction.

> **Data integrity:** The app displays stored/API-backed data. It does not fabricate sensor readings. The integrated ML irrigation model uses a **provisional label** (`soil_moisture <= 30` from its training setup) and is **not scientifically validated**; predictions are decision support only. Rule-based guidance and clearly labeled example/empty states are used where appropriate.

---

## 1. Features (current)

- **Authentication:** farmer registration/login/logout with secure session cookie (`bhoomi_session`, JWT via `jose`), session-scoped APIs, and protected routes.
- **Farm & crop records:** one farm profile per account with saved crop/farm history records (`crop_history`). Farm updates can preserve history, update the latest matching snapshot, or append a new record when crop/planting details change.
- **My Farms:** lists all saved farm/crop records for the account (deduplicated), shows current/latest details, and provides per-row **Update** to farm registration.
- **Dashboard:** overview of farm records count, sensor counts/status, latest field metrics, irrigation overview (rule-based + ML prediction summary when available), recent sensor history (or labeled example preview when no readings exist), and data readiness.
- **Sensors:**
  - Sensor registration preloads existing sensors and saves the full sensor set for the farm.
  - Sensor Management shows currently registered sensors **and** sensors with previous recorded readings (marked previously recorded), with last reading time/count.
  - Sensor Data Input submits only filled measurements (`soil_moisture`, `soil_temperature`, `air_temperature`, `humidity`, `water_level`, `rainfall`) with validation/error feedback.
  - Sensor History and Field Monitoring display stored readings/charts and clear empty states when metrics/readings are not recorded (`–` means not recorded).
- **Weather:** OpenWeatherMap-based current weather and forecast per farm/location. Weather Information shows sections for the **current farm** and saved farm/crop record locations, fetches per-section on demand/refresh, and distinguishes saved location from provider-resolved area when different.
- **Irrigation prediction:** `/irrigation-prediction` shows an **ML prediction** (from the FastAPI service, using available stored sensor/weather/farm-context inputs for the logged-in farmer) with confidence, missing-feature details, and provisional-label notice; plus existing **rule-based guidance** and **irrigation schedule** (saved on device). No fake sensor data is used for predictions.
- **I18n:** English, Hindi (हिन्दी), Kannada (ಕನ್ನಡ) for app navigation/titles and key labels; full content translation across every page is partial.
- **Other modules:** Crop Information, Field Monitoring, Water Requirement Analysis, Irrigation Recommendations (rule-based), Farmer Profile, Language Settings.

---

## 2. Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS, lucide-react |
| Backend (web) | Next.js Route Handlers (`src/app/api/**/route.ts`) |
| ML service | Python FastAPI (`ml-service/`) loading `ml-model/bhoomi_irrigation_model.pkl` (joblib/scikit-learn) |
| Database | PostgreSQL via `pg` (`src/lib/db.ts`) |
| Auth | `jose` JWT in httpOnly cookie (`src/lib/auth.ts`) |
| Weather | OpenWeatherMap server-side (`src/lib/weather.ts`, `/api/weather`) |
| Validation | Sensor validation/normalization (`src/lib/sensorValidation.ts`) |
| i18n | `src/lib/i18n.tsx`, `src/translations/{en,hi,kn}.ts` |

**Key folders:** `src/app` (pages + APIs), `src/components`, `src/lib`, `src/translations`, `db/migrations`, `ml-model` (saved model), `ml-service` (FastAPI).

---

## 3. Setup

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

### ML service setup (`ml-service/`)
```bash
cd ml-service
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

Model used: `ml-model/bhoomi_irrigation_model.pkl` (loaded via `joblib`). Optional env: `BHOOMI_MODEL_PATH` to override the model path.

### Run locally (both services)

Terminal 1 – **FastAPI ML service**:
```bash
cd ml-service
source .venv/bin/activate
uvicorn main:app --reload --port 8000
```
- Health: `http://127.0.0.1:8000/health`
- Model info: `http://127.0.0.1:8000/model-info`
- Predict: `POST http://127.0.0.1:8000/predict`

Terminal 2 – **Next.js app**:
```bash
npm run dev      # http://localhost:3000
```

Other checks:
```bash
npm run build    # production build/typecheck
npm run lint
npm test
```

---

## 4. How it works

1. **Register/Login:** creates/validates farmer account and sets session cookie.
2. **Farm registration/update:** saves farm profile (`farms`) and records crop/farm history (`crop_history`). Location/state/coordinates can be stored; if coordinates are missing, the API attempts geocoding. Weather caches/records are cleared on farm updates.
3. **Sensor registration:** stores the current sensor set for the farm (`POST /api/sensors` replaces farm sensors). Previously recorded sensor IDs remain visible in Sensor Management via reading history.
4. **Sensor ingestion:** readings posted to `/api/sensors/readings` (or supported endpoints) are validated/normalized and appended to `sensor_readings`. Missing metrics are stored as null/`–` in UI.
5. **Weather:** `/api/weather` resolves coordinates from farm/location, fetches current/forecast from OpenWeatherMap, caches/stores results.
6. **ML irrigation prediction:** `GET /api/ml/predict` (session-scoped) collects the logged-in farmer’s latest stored sensor/weather/farm-available inputs, maps them to the model’s training features (no fake sensor data; unavailable features sent as null and may be imputed by the pipeline), calls the FastAPI `/predict` service, and returns prediction, confidence/probabilities, missing-feature/source details, and a provisional-label notice. UI shows this on `/irrigation-prediction` and dashboard.
7. **Views:** Dashboard, My Farms, Field/Sensor/Weather/Irrigation pages read session-scoped data for the logged-in farmer.

### Auth & isolation
- APIs resolve the farmer from the verified session (JWT cookie), not frontend-supplied user IDs; protected data is scoped to that farmer.

---

## 5. Main modules & routes

| Area | Route | Purpose |
|---|---|---|
| Public | `/`, `/register`, `/login` | Landing, account creation, login |
| Main | `/dashboard` | Overview, counts, latest metrics, irrigation overview (rule-based + ML), sensor history preview |
| Farm | `/farms`, `/farm-registration`, `/crop-information` | Saved farm/crop records, add/update farm details, crop info/history |
| Monitoring | `/field-monitoring`, `/sensor-management`, `/sensor-history`, `/sensor-data-input`, `/weather` | Field conditions, sensors, historical readings, manual input, weather by location |
| Irrigation | `/irrigation-prediction`, `/water-requirement`, `/irrigation-recommendations` | ML prediction (provisional) + rule-based guidance, schedule planning, water/recommendations |
| Account | `/profile`, `/language-settings` | Farmer details and language selection |

---

## 6. API overview (main endpoints)

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/register`, `/api/login`, `/api/logout` | Auth/session |
| GET | `/api/me` | Session farmer, farm profile, sensors |
| GET/POST | `/api/farm` | Get/update farm profile; manage weather cache/history side effects |
| GET | `/api/crop-history` | Saved crop/farm history records |
| GET/POST | `/api/sensors` | List sensors + reading-history summary / replace farm sensor set |
| GET/POST | `/api/sensors/readings` | Store readings / fetch historical readings (filters/export supported) |
| GET/POST | `/api/sensor-data` | Sensor data ingestion (validated) |
| GET | `/api/sensors/summary` | Aggregated latest/counts/series/insights (rule-based) |
| GET | `/api/weather` | Current/forecast weather for current farm or specified location |
| GET | `/api/ml/predict` | Session-scoped ML irrigation prediction via FastAPI service (uses stored sensor/weather data) |
| GET | `/api/ml/dataset-summary` | ML dataset/training-data availability summary |

FastAPI ML service (`ml-service`, default `http://127.0.0.1:8000`): `GET /health`, `GET /model-info`, `POST /predict`.

---

## 7. Database (high level)

- `farms` – farmer account/profile, location, crop/farm details, coordinates, language.
- `crop_history` – saved farm/crop records.
- `sensors` – currently registered sensors per farm.
- `sensor_readings` – append-only readings (metrics, status/quality, source, timestamps).
- `weather_records`, `weather_forecast_cache` – stored weather snapshots and forecast cache.
- Additional migration tables/views support ML/dataset/irrigation features where enabled.

Run `npm run migrate` after schema changes or on new environments.

---

## 8. Notes & limitations

- **ML model:** trained with a **provisional label** (e.g. `soil_moisture <= 30` per model metadata) and **not scientifically validated**. Predictions depend on available stored inputs; missing features may be imputed by the pipeline and are reported. No fake sensor data is used.
- **ML service availability:** if `ml-service` is not running or unreachable, `/api/ml/predict` and UI show a clear unavailable/no-data state (rule-based guidance remains available).
- **Farm model:** one farm profile per account; dashboard “total farms” reflects saved/unique farm-crop records for that account.
- **Sensor history:** only metrics actually recorded are shown; blank fields indicate missing/not-submitted values.
- **Weather:** depends on valid `OPENWEATHER_API_KEY`, server restart after env changes, network access, and a geocodable/specific location or saved coordinates.
- **i18n:** navigation and key UI labels are localized; not all page content is fully translated.
- **Known project warnings:** Next.js reports `middleware` file convention deprecation (`proxy` migration pending).
- **Build status:** `npx tsc --noEmit` and `npm run build` pass in the current state (middleware deprecation warning only).

---

## 9. Troubleshooting

- **ML prediction unavailable:** start FastAPI (`uvicorn main:app --port 8000` in `ml-service`), confirm `ML_SERVICE_URL`, and check `GET /health`/`/model-info`.
- **ML prediction no data:** submit valid sensor readings and ensure weather data is available for the farm (no fake data is generated).
- **Weather unavailable/unauthorized:** verify `OPENWEATHER_API_KEY` in `.env.local`, restart dev server, ensure farm location is specific/geocodable, then refresh Weather.
- **Missing sensor values (`–`):** submit a new reading including that metric in Sensor Data Input.
- **DB errors/missing tables/columns:** run `npm run migrate` and confirm `DATABASE_URL`.
- **Auth issues:** confirm `AUTH_SECRET` is set (≥32 chars) and session cookies are available.
