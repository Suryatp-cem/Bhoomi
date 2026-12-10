# BHOOMI — Farmer Dashboard & Smart Agriculture (Web + ML)

BHOOMI is a full-stack web application that helps farmers manage farm/crop records, register sensors, submit and review readings, view weather by location, and get irrigation decision support. It includes a **Next.js (App Router)** web app, a **PostgreSQL** database, and a separate **Python FastAPI ML service** for prediction.

> **Data integrity & safety (read first)**
> - The app displays stored/API-backed data and does **not** fabricate sensor readings. Missing metrics are shown as `–` / “not recorded”.
> - **ML outputs are provisional decision support, not scientifically validated.** The active classifier is trained/packaged as a provisional model; labels in the original labeled dataset are documented as threshold-derived in analysis. Do not treat predictions as agronomic ground truth.
> - Rule-based guidance, FAO-56 water requirement estimates, and ML predictions are presented as **separate** signals where shown (see “Irrigation & water features”).

---

## 1) Features (current)

### Authentication & access
- Farmer registration/login/logout with a secure httpOnly session cookie (`bhoomi_session`, JWT via `jose`), session-scoped APIs, and protected routes.

### Farm & crop records (per-record)
- Farm profile plus saved crop/farm history records in `crop_history`. Each record can carry its own crop/stage/soil/location and **farm area/unit** (`farm_area`, `area_unit`, migration `006`).
- **My Farms** lists saved records (deduplicated in the UI flow) and allows **Update** per record (`/farm-registration?recordId=<id>`) to edit that record’s details (including area) used by calculations. A generic add/update path also exists.

### Dashboard & monitoring
- **Dashboard**: farm-record counts, sensor summary/status, latest field metrics (per selected record context where applicable), irrigation overview (rule-based + ML summaries where available), recent sensor history, and data-readiness messaging.
- **Field Monitoring**, **Sensor Management**, **Sensor History**, **Sensor Data Input**: register sensors per record, review registered/readings, submit validated readings (only filled fields), view history/charts with clear empty states.
- **Crop Information** and supporting pages for crop context.

### Weather
- OpenWeatherMap-backed current weather/forecast via server APIs (`/api/weather`), cached/stored per farm record. Weather Information shows sections per record/location with refresh; UI notes when resolved provider area differs from saved location.

### Irrigation prediction (ML — trained LightGBM model + multi-factor assessment)
- **`/irrigation-prediction`** uses the trained **LightGBM classifier + Extra Trees regressor** bundle (`ml-service/models/bhoomi_irrigation_model.joblib`) via **`POST /api/ml/predict-irrigation`** → FastAPI **`POST /predict-irrigation`**:
  - The UI collects all 18 trained-model inputs (crop/stage/soil + numeric features including ET₀, forecast rain, forecast temperature, wind speed), derives engineered features (hour, month, temp_gap, rain_net, dryness), and posts them to the ML service.
  - The **classifier** decides irrigation (probability ≥ saved threshold **0.30**); when required, the **regressor** estimates water in **mm**, and litres are computed as `mm × field_area_acres × 4046.86`.
  - **The ML service must be running** (`npm run ml` or `npm run dev:all`). If unreachable, the assessment clearly reports "ML Service Unavailable" — no fallback prediction is fabricated.
  - Inputs outside the model’s observed training ranges return **warnings** and are **never clipped**. Outputs are labeled as model estimates, not guaranteed prescriptions.
- **Multi-factor assessment** (`POST /api/irrigation-assess`) combines the ML prediction with FAO-56 agronomic estimates and field conditions into a clear result:
  - **Irrigation Recommended / Irrigation Not Required / Monitor Your Field / Delay Irrigation — Rain Expected / Excess Soil Moisture**
  - Shows ML confidence percentage only when genuinely returned by the model
  - Displays 12 assessment factors: Soil Moisture, Water Loss (ET₀), Rain Forecast, Crop Water Need (ETc), Soil Temperature, Soil pH, Soil EC, Soil Nutrients (NPK), Soil Organic Matter, Soil Water Holding Capacity, Last Irrigation, Water Availability
  - Each factor shows actual input value and a brief, meaningful explanation
- **Schedule generation** (`POST /api/irrigation-schedule/optimize`):
  - **Generate Irrigation Schedule** button creates actual schedule sessions saved to `irrigation_schedules`
  - Considers water requirement, available water, pump flow rate, daily supply, irrigation efficiency, application rate, pumping hours, field area
  - Never schedules more water than available supply permits
  - Shows water deficit warning when available water is insufficient
- **24-Hour Watering Plan graph**: displays actual generated sessions with date/time, water quantity (L), duration, and tooltips. Empty state when no schedule exists.
- **Daily Irrigation Summary**: frequency, total water, total duration, available water, water deficit — all computed from actual saved records for the selected farm.
- **Irrigation Schedule table**: farm, crop, date, start/end time, duration, water (L), depth (mm), method, status, priority, reason, with "Mark Complete" action.
- **Irrigation History**: actual saved records with source badges ("Demo Data" for system-generated, "Farmer Entered" for manual).

### Irrigation recommendations
- **`/irrigation-recommendations`** shows **rule-based** advice (from sensor/weather summaries, not ML) alongside **separate ML** context/results when relevant; signals are presented distinctly.

### Water requirement (FAO-56)
- **`/water-requirement`** calls **`GET /api/water-requirement?farmRecordId=<id>`** for a FAO-56-based estimate (`ETc = ET0 × Kc`, effective rainfall approximation, net irrigation, volume in litres from record area). ET0/rainfall come from **Open-Meteo** (`et0_fao_evapotranspiration`, `precipitation_sum`) using resolvable coordinates. Responses are `ok | partial | unavailable` with explicit missing inputs/assumptions/notes; values are never fabricated. **Gross irrigation/volume is not shown unless a real irrigation efficiency is configured** (currently null in TS path). Kc/stage mappings are configurable/reference/provisional with provenance (some crops/stages may be `provisional_unvalidated`).

### Feedback (verified)
- Verified irrigation-decision feedback APIs/UI support recording farmer/authorized judgements (e.g. `irrigation_decision_feedback`, migrations `008`/`009`) and can be linked to saved V2 prediction records when applicable; feedback is **not** auto-generated from thresholds/actuators/moisture alone.

### i18n & other
- Languages: English, Hindi (हिन्दी), Kannada (ಕನ್ನಡ) for navigation/key labels; full coverage across all pages is partial.
- Other pages/modules: Farmer Profile, Language Settings, etc., as in the app navigation.

### Multi-channel Alerts & Notifications (`/alerts`)
- **Web Push** (primary): VAPID-authenticated browser Push API via `public/sw.js`; farmers subscribe/unsubscribe; subscriptions stored in `push_subscriptions`; notifications open `/alerts` on click; expired subscriptions auto-removed.
- **SMS** (Twilio): sends to the farmer's registered mobile (`farms.mobile`) only when SMS consent is on; E.164 normalization (+91); real Twilio response/SID/status logged; trial errors 572006/572002/21608 detected and explained (upgrade/verification required); never fakes delivery; never retries permanent failures.
- **Email** (Resend, modular): supervisor email alerts; `Not Configured` until `RESEND_API_KEY` + `RESEND_FROM_EMAIL` are set; provider architecture (`EMAIL_PROVIDER`) so other providers can be added later; never fakes delivery. Professional HTML emails with BHOOMI branding, plain-text fallback.
- **ML alert engine**: evaluates latest sensor/weather/ML data per farm against per-farm thresholds; alert types `low_moisture`, `high_moisture`, `heat_stress`, `rain_skip`, `ml_irrigation_needed`, `low_water_availability`; severities INFO/WARNING/CRITICAL.
- **Duplicate prevention**: one active alert per farm+alert code; re-notification suppressed until resolved; auto-resolves when condition clears; manual resolve via `/api/notifications/resolve`.
- **Per-farm thresholds**: editable low/high moisture, heat stress, rain delay, min ML confidence; saved in `alert_notification_settings` per `farm_record_id`.
- **Farmer contact settings**: masked mobile, verification status, SMS consent, push subscription status.
- **Delivery logs**: `notification_delivery_logs` with channel, recipient (masked), status, provider response, HTTP status, Twilio SID; latest 5 shown, View All option, channel/status filters, expandable error details.
- **Test notifications**: separate Send Test Push/SMS/Email with confirm dialog and recipient display.
- APIs: `POST/GET/DELETE /api/notifications/push-subscribe`, `GET/PUT /api/notifications/settings`, `GET/POST /api/notifications/dispatch`, `POST /api/notifications/resolve`.
- Backend logic: `src/lib/notifications.ts` (push/Twilio/Resend services, alert engine, dispatcher, threshold loader, delivery logger).

---

## 2) Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS, lucide-react |
| Web API | Next.js Route Handlers (`src/app/api/**/route.ts`) |
| ML service | Python FastAPI (`ml-service/`), joblib/scikit-learn/XGBoost as packaged by artifacts (see below) |
| Database | PostgreSQL via `pg` (`src/lib/db.ts`) |
| Auth | `jose` JWT in httpOnly cookie (`src/lib/auth.ts`) |
| Weather (app) | OpenWeatherMap server-side (`src/lib/weather.ts`, `/api/weather`) |
| Water requirement (FAO-56) | Open-Meteo for daily ET0/precipitation in water-requirement logic (`src/lib/waterRequirement.ts`, agronomic routes/services) |
| Validation | Sensor validation/normalization (`src/lib/sensorValidation.ts`) |
| i18n | `src/lib/i18n.tsx`, `src/translations/{en,hi,kn}.ts` |
| Tests | Vitest (`npm test`, integration config available), ML service has `pytest` under `ml-service/tests/` |

Key directories: `src/app`, `src/components`, `src/lib`, `src/translations`, `db/migrations`, `ml-model`, `ml-service`, `scripts`, `docs`.

---

## 3) ML models & services

### Artifacts in `ml-model/` and `ml-service/models/`
| Artifact | Role (current) | Notes |
|---|---|---|
| `ml-service/models/bhoomi_irrigation_model.joblib` | **Active trained irrigation model** (LightGBM classifier + Extra Trees regressor, single bundle) | 18-feature contract (15 numeric + 3 categorical); saved decision threshold **0.30**; `dataset_rows` 16,000. Loaded once at ML-service startup. Trained externally (Colab); **not** retrained/substituted by the app. |
| `bhoomi_irrigation_classifier_provisional.pkl` | **V2 classifier** (loaded by FastAPI as classifier v2) | 12-feature contract; bundled with metadata. **Provisional** (labels/threshold history documented in project analysis). |
| `bhoomi_future_moisture_regressor.pkl` | **Experimental V2 regressor** (separate endpoint) | 24h soil-moisture estimate; treat as experimental, not validated. |
| `model_metadata.json` | Metadata for V2 bundle/models | Referenced by ML service and repo copies under `ml-model/` and related tooling. |
| `bhoomi_irrigation_model.pkl` | **Legacy v1 Random Forest** (kept as backup) | 17-feature contract used by legacy `POST /predict` path in ML service; **not** the active website flow. |

### FastAPI service (`ml-service/`)
- Default model path env: `BHOOMI_MODEL_PATH` (legacy). V2 paths configurable via env in `ml-service/main.py` (e.g. `BHOOMI_CLASSIFIER_V2_PATH`, `BHOOMI_REGRESSOR_V2_PATH`, `BHOOMI_CLASSIFIER_V2_META_PATH`). Trained irrigation bundle path env: `BHOOMI_IRRIGATION_MODEL_PATH` (default `ml-service/models/bhoomi_irrigation_model.joblib`).
- Dependencies: `requirements.txt` includes `lightgbm` (required to load the trained bundle).
- Typical endpoints include:
  - `GET /health` — service/model load status (including trained irrigation + V2 model status)
  - `GET /model-info` — legacy/v1 model info where applicable
  - `POST /predict` — **legacy v1** 17-feature prediction (provisional)
  - `POST /predict-v2` — **V2 classifier** (12 features)
  - `POST /predict-v2-regressor` — **experimental regressor** (12 features)
  - `POST /predict-irrigation` — **trained LightGBM classifier + Extra Trees regressor** (18 features; threshold 0.30; returns mm + litres + range warnings)
  - Agronomic/FAO-56 related endpoints may exist in the service (e.g. `/agronomic/decision`) used by Next.js agronomic APIs

See `ml-service/README.md` for the legacy v1 contract summary; V2 and trained-model behavior are implemented in `ml-service/main.py`.

### Trained irrigation model feature contract (18 features)
Numeric (15): `field_area_acres, soil_moisture, soil_temperature, air_temperature, air_humidity, rainfall_mm, forecast_rainfall_mm, wind_speed, forecast_temperature, et0_mm, hour, month, temp_gap, rain_net, dryness`
Categorical (3): `crop_type, growth_stage, soil_type`

Engineered features (exact training formulas):
- `month = timestamp.month`, `hour = timestamp.hour`
- `temp_gap = air_temperature - soil_temperature`
- `rain_net = rainfall_mm + forecast_rainfall_mm - et0_mm`
- `dryness = et0_mm * (100 - air_humidity) / 100`

Observed training ranges (from bundle) are used for **warnings only** (no clipping). Key: soil moisture **15.8–73.6%**.

### V2 classifier feature contract (12 features)
The website V2 flow uses:
`zone_id, soil_moisture, soil_temperature_0-7cm, soil_temperature_7-18cm, ec, ph, weather_temp, weather_humidity, weather_rain, weather_pressure, weather_wind_speed, weather_radiation`

Notes:
- `zone_id` is treated as a string/categorical in the API contract (e.g. `Zone 1`).
- Unknown numeric fields may be sent as `null`; missingness is reported by the service/UI where applicable.
- **Rainfall semantics:** training/app alignment is documented as a known risk in project analysis; do not assume OpenWeather current `rain.1h`/`3h` mm is equivalent to the dataset’s undocumented interval semantics without validation.

### `ml-model/v2/` (optional candidate)
The repo may contain a `ml-model/v2/` candidate (e.g. 24h soil-moisture regression experiments) that is **not** the same as the bundled provisional classifier/regressor files listed above unless explicitly documented. Treat candidates as experimental until promoted.

### Combined decision (V2 ML + FAO-56 agronomic)
- **V4 has been removed from the active application.** The `ml-model/bhoomi_v4_model.pkl` artifact is kept as an offline backup only; no active UI button, frontend API call, Next.js route, or FastAPI endpoint references V4.
- **V2 is the only active ML irrigation classifier.** The `/irrigation-prediction` page runs the V2 classifier and displays its original result unchanged (label, confidence, probabilities, provisional disclaimer).
- **FAO-56 agronomic decision** runs independently from the existing agronomic module (same `POST /api/agronomic/decision` / FastAPI `/agronomic/decision`, same settings UI) when a farm record is selected.
- A **combined decision layer** compares the two independent results client-side and shows one of:
  - **Agreement** — V2 and FAO-56 both recommend or both decline irrigation.
  - **Disagreement** — V2 and FAO-56 differ; both original results are shown with agronomic factors and no silent overwrite.
  - **Insufficient agronomic data** — FAO-56 cannot compute a reliable result (missing soil parameters, ET0, rainfall, Kc, etc.); V2 is still shown and the combined status is marked incomplete.
- Neither result is ever altered to match the other. ML confidence is not treated as scientific certainty. Missing agronomic inputs are reported explicitly rather than invented.

---

## 4) Prerequisites

- **Node.js** 18+ (per `package.json` tooling expectations)
- **npm**
- **PostgreSQL**
- **Python** 3.10+ (for ML service; local venv may use a newer patch in practice)
- **OpenWeatherMap API key** (live app weather)
- Optional: system tools such as `lsof` (used by `scripts/dev-all.sh` to detect port 8000)

---

## 5) Setup

### Install web app dependencies
```bash
npm install
```

### Environment variables (`.env.local`)
Create `.env.local` in the project root (example keys):

```env
# Required (database)
DATABASE_URL=postgresql://<user>:<password>@localhost:5432/bhoomi

# Required (auth) — at least 32 characters
AUTH_SECRET=<long-random-secret>

# Required for live weather (OpenWeatherMap, server-side)
OPENWEATHER_API_KEY=<your_openweathermap_api_key>

# Optional: Next.js → FastAPI base URL (default in code is often http://127.0.0.1:8000)
ML_SERVICE_URL=http://127.0.0.1:8000

# Optional (ML service): override model paths (see ml-service/main.py)
# BHOOMI_MODEL_PATH=../ml-model/bhoomi_irrigation_model.pkl
# BHOOMI_CLASSIFIER_V2_PATH=../ml-model/bhoomi_irrigation_classifier_provisional.pkl
# BHOOMI_REGRESSOR_V2_PATH=../ml-model/bhoomi_future_moisture_regressor.pkl
# BHOOMI_CLASSIFIER_V2_META_PATH=../ml-model/model_metadata.json

# Optional: Web Push (VAPID) — generate with `web-push generate-vapid-keys` or `npm run` helper
NEXT_PUBLIC_VAPID_PUBLIC_KEY=<base64url public key>
VAPID_PRIVATE_KEY=<base64url private key>
VAPID_SUBJECT=mailto:alerts@bhoomi.app

# Optional: SMS Alerts (Twilio)
TWILIO_ACCOUNT_SID=ACxxxx
TWILIO_AUTH_TOKEN=xxxx
TWILIO_PHONE_NUMBER=+17372212163
TWILIO_TO_PHONE_NUMBER=+918921068576   # authorized test recipient only

# Optional: Supervisor Email Alerts (Resend)
RESEND_API_KEY=re_your_resend_api_key
RESEND_FROM_EMAIL=alerts@bhoomi.example.com
VERIFIED_FROM_EMAIL=alerts@bhoomi.example.com   # alternative from-email env var
EMAIL_PROVIDER=resend   # or "none"/"disabled" to show Not Configured
```

Generate a strong `AUTH_SECRET`, for example:
```bash
openssl rand -base64 32
```

Restart `npm run dev` after changing `.env.local`.

### Database
```bash
createdb bhoomi
npm run migrate
```

Migrations live in `db/migrations/` (run in order by filename). Recent files include agronomic/settings and feedback tables (`008`, `009`) alongside earlier schema/scoping/history migrations.

### ML service setup
```bash
cd ml-service
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

Ensure model files exist under `ml-model/` as expected by `ml-service/main.py` (default paths point to `../ml-model/...` from `ml-service/`).

### Notification system setup (Web Push / SMS / Email)
- **Web Push**: generate VAPID keys and set `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` in `.env.local`. The service worker at `public/sw.js` is auto-registered by `PwaManager`. Farmers click "Enable Push Notifications" on `/alerts` to subscribe.
- **SMS (Twilio)**: set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`. On a Twilio Trial account, custom SMS bodies are blocked (572006) and unverified recipients are rejected (572002/21608) — upgrade or verify via Twilio Console. SMS only goes to the farmer's registered mobile with consent.
- **Email (Resend)**: set `RESEND_API_KEY` and `RESEND_FROM_EMAIL` (or `VERIFIED_FROM_EMAIL`). Until configured, email shows "Not Configured" and is never faked. Use `EMAIL_PROVIDER=none` to explicitly disable. The official Resend Node.js SDK is used. Professional HTML emails include farm name, crop, stage, alert type/severity, soil moisture, temperature, rainfall forecast, ML prediction/confidence, and recommended action.
- Run `npm run migrate` to create alert/threshold/push-subscription/delivery-log tables (migrations `020`–`022`).
- Tests: `npm test` (covers alert thresholds, Twilio error mapping, Resend modular config, VAPID validation, phone normalization).

---

## 6) Run locally

### Option A (recommended): web + ML together
From repo root:
```bash
npm run dev:all
```
- Starts FastAPI on **http://127.0.0.1:8000** if `ml-service/.venv/bin/uvicorn` exists and port is free (otherwise warns and continues with Next.js only).
- Starts Next.js on **http://localhost:3000** (Turbopack dev via `next dev`).
- Ctrl+C stops both processes (trap in `scripts/dev-all.sh`).

### Option B: run separately

**Terminal 1 — ML service**
```bash
npm run ml        # production-style: uvicorn without --reload
# or
npm run ml:dev    # uvicorn --reload
```
Manual equivalent:
```bash
cd ml-service
source .venv/bin/activate
uvicorn main:app --host 127.0.0.1 --port 8000
```

Quick checks:
- `GET http://127.0.0.1:8000/health`
- `GET http://127.0.0.1:8000/model-info` (legacy/v1 info; V2 details depend on implementation)

**Terminal 2 — Next.js**
```bash
npm run dev
```
Open **http://localhost:3000**.

### Other useful commands
| Command | Purpose |
|---|---|
| `npm run build` | Production build |
| `npm run start` | Run production server (after build) |
| `npm run lint` | ESLint |
| `npm test` | Vitest (default config) |
| `npm run test:integration` | Vitest integration config |
| `npm run migrate` | Apply SQL migrations in `db/migrations/` |
| `npm run generate:sample` | Generate sample dataset (script) |
| `npm run import:dataset` | Import dataset (script) |
| `npm run simulate` | Simulate sensors (script) |

---

## 7) How it works (data flow)

1. **Auth:** login sets session cookie; APIs resolve the farmer from the verified session (not client-supplied IDs). Data is scoped by farmer and farm record where applicable.
2. **Farm records:** `farms` + `crop_history` (with per-record area). “Update” from My Farms targets a specific record (`?recordId=` / `farmRecordId`) so calculations use the right record.
3. **Sensors:** registration stored per record; readings validated/normalized and written to `sensor_readings` (append-only, scoped).
4. **Weather (app):** `/api/weather` resolves coordinates (stored or geocoded), fetches OpenWeatherMap, caches/stores per record.
5. **ML (trained model + V2):** the trained-model section posts 18-feature payload to `POST /api/ml/predict-irrigation` → ML service `POST /predict-irrigation` (classifier decides; regressor estimates mm → litres). The V2 flow posts 12-feature payload to `POST /api/ml/predict` → `POST /predict-v2`; results/history stored with V2 markers. Regressor uses `POST /api/ml/predict-v2-regressor`.
6. **Water requirement:** `GET /api/water-requirement?farmRecordId=...` uses record context + Open-Meteo ET0/precipitation + configured Kc/effective-rainfall logic → `ok|partial|unavailable` with transparent assumptions/missing items.

---

## 8) Main routes (UI) — module by module

| Module | Route | What it does | Key APIs used |
|---|---|---|---|
| **Home / Landing** | `/` | Public landing page with navigation carousel and feature highlights. No auth required. | — |
| **Auth** | `/register`, `/login`, `/logout` | Farmer registration, login, and session logout. Sets/clears the `bhoomi_session` httpOnly cookie. | `/api/register`, `/api/login`, `/api/logout` |
| **Dashboard** | `/dashboard` | Farm overview: latest sensor readings, 24h summary, farm records, overdue irrigation sessions, quick actions. | `/api/me`, `/api/sensors/summary`, `/api/sensors`, `/api/sensors/readings`, `/api/crop-history`, `/api/irrigation-schedule/overdue` |
| **Farms** | `/farms` | View current farm profile and full saved crop history for the account. | `/api/me`, `/api/crop-history` |
| **Farm Registration** | `/farm-registration?recordId=<id>` or `?new=1` | Create or edit a farm/crop record (name, location, village, district, state, area, soil type, crop, stage, planting date, lat/lon). | `/api/farm` |
| **Crop Information** | `/crop-information` | View and save crop details for the selected farm record; shows crop history list. | `/api/me`, `/api/crop-history`, `/api/farm` |
| **Field Monitoring** | `/field-monitoring` | Real-time field status cards (moisture, soil temp, air temp, humidity, rainfall, water level) and trend charts from stored sensor readings. | `/api/crop-history`, `/api/sensors/summary`, `/api/sensors/readings` |
| **Sensor Management** | `/sensor-management` | List registered sensors per farm record with status, location, installation date, and reading history. | `/api/crop-history`, `/api/sensors` |
| **Sensor Registration** | `/sensor-registration` | Register new sensors (ID, name, type, location, installation date, status) linked to a farm record. | `/api/crop-history`, `/api/sensors` |
| **Sensor Data Input** | `/sensor-data-input` | Submit validated sensor readings (moisture, temperatures, humidity, rainfall, water level) for a selected farm record. | `/api/crop-history`, `/api/sensor-data`, `/api/sensors` |
| **Sensor History** | `/sensor-history` | Paginated, filterable history of all sensor readings with chart metric selection (moisture, air temperature, humidity, rainfall) and CSV download. | `/api/crop-history`, `/api/sensors/readings` |
| **Weather** | `/weather` | Current weather and forecast per farm record/location via OpenWeatherMap; shows resolved location, temperature, humidity, rain, wind. | `/api/weather`, `/api/crop-history` |
| **Water Requirement** | `/water-requirement` | FAO-56-based water requirement estimate (ETc = ET₀ × Kc, net/gross irrigation, volume in litres) with transparent missing-input reporting. | `/api/water-requirement`, `/api/crop-history` |
| **Irrigation Prediction (ML)** | `/irrigation-prediction` | Trained LightGBM + Extra Trees irrigation decision: collects 18 model inputs, gets probability + mm + litres, shows assessment with confidence, 24h watering plan graph, what-if scenarios, and AI chatbot. | `/api/crop-history`, `/api/sensors/latest`, `/api/weather/model-inputs`, `/api/water-availability`, `/api/irrigation-history`, `/api/irrigation-assess`, `/api/irrigation-schedule/optimize`, `/api/ml/predict-irrigation`, `/api/ai/chat` |
| **Irrigation Recommendations** | `/irrigation-recommendations` | Rule-based irrigation advisory (from sensor/weather summaries) plus separate ML context/results; signals presented distinctly. | `/api/crop-history`, `/api/sensors/summary`, `/api/irrigation-recommend` |
| **Irrigation Schedule** | `/irrigation-schedule` | Create, edit, complete, and view irrigation schedule sessions (calendar/weekly/list views, status filters). Supports reschedule and missed-reason tracking. | `/api/crop-history`, `/api/irrigation-schedule`, `/api/irrigation-schedule/[id]`, `/api/irrigation-schedule/[id]/complete`, `/api/irrigation-schedule/[id]/reschedule` |
| **Today's Schedule** | `/today-schedule` | Today's irrigation slots with water usage charts, field report actions, and Sarvam voice controls. | `/api/crop-history`, `/api/sensors/summary`, `/api/irrigation-schedule` |
| **Prediction History** | `/prediction-history` | Paginated, filterable history of all ML predictions (V1/V2/trained model) with detail view and CSV download. | `/api/crop-history`, `/api/prediction-history` |
| **Alerts & Notifications** | `/alerts` | Multi-channel alert dashboard: active/resolved field alerts, per-farm thresholds, channel status (Web Push/SMS/Email), farmer contact settings, test notifications, delivery history. | `/api/notifications/push-subscribe`, `/api/notifications/settings`, `/api/notifications/dispatch`, `/api/notifications/resolve`, `/api/crop-history` |
| **Profile** | `/profile` | Farmer profile: name, mobile, verification status, SMS consent, phone update with OTP. | `/api/me`, `/api/profile/phone` |
| **Language Settings** | `/language-settings` | Choose UI language (English, Hindi, Kannada); saved on device. | — |
| **Dataset Management** | `/dataset-management` | View imported/training dataset status, preview rows, and download CSV (when available). | `/api/ml/dataset-summary`, `/api/ml/training-data` |
| **Reports** | `/reports/field` | Field report generation and export. | `/api/reports/field` |
| **Farm Images** | `/farm-images` | Upload and view farm photos. | `/api/farm-images` |

> **Auth guard:** All routes except `/`, `/register`, `/login` require a valid `bhoomi_session` cookie enforced by `src/middleware.ts`. Unauthenticated access redirects to `/login`.

---

## 9) API overview (selected)

### Next.js (`/api/*`)
| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/register`, `/api/login`, `/api/logout` | Auth |
| GET | `/api/me` | Session + profile context |
| GET/POST | `/api/farm` | Farm/profile and crop-history (supports `farmRecordId`) |
| GET | `/api/crop-history` | Saved records |
| GET/POST | `/api/sensors` | Sensors per record |
| GET/POST | `/api/sensors/readings`, `/api/sensor-data` | Readings ingest/history |
| GET | `/api/sensors/summary` | Aggregated summaries |
| GET | `/api/weather` | Weather/current+forecast flows |
| GET/POST | `/api/ml/predict` | V2 context + prediction (calls ML service `/predict-v2`) |
| POST | `/api/ml/predict-v2-regressor` | Experimental 24h moisture forecast (proxy to ML service) |
| POST | `/api/ml/predict-irrigation` | Trained LightGBM + Extra Trees prediction (proxy to ML service `/predict-irrigation`) |
| GET | `/api/water-requirement` | FAO-56 estimate (`farmRecordId`) |
| GET/POST | `/api/agronomic/*`, `/api/feedback/*` | Agronomic decision/settings and verified feedback (where enabled) |
| GET | `/api/ml/dataset-summary` | Dataset/training summary (if available) |
| GET | `/api/notifications/push-subscribe` | VAPID public key + push subscription status |
| POST | `/api/notifications/push-subscribe` | Subscribe browser to push notifications |
| DELETE | `/api/notifications/push-subscribe` | Unsubscribe browser from push notifications |
| GET | `/api/notifications/settings` | Alert thresholds + channel status per farm record |
| PUT | `/api/notifications/settings` | Save thresholds + channel preferences |
| GET | `/api/notifications/dispatch` | Alert delivery logs + active/resolved alerts |
| POST | `/api/notifications/dispatch` | Evaluate alerts or send test notification (push/SMS/email) |
| POST | `/api/notifications/resolve` | Manually resolve an active field alert |

### FastAPI (default `http://127.0.0.1:8000`)
| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/health` | Health and model load state |
| GET | `/model-info` | Legacy model metadata (as implemented) |
| POST | `/predict` | Legacy v1 (17 features, provisional) |
| POST | `/predict-v2` | V2 classifier (12 features, provisional) |
| POST | `/predict-v2-regressor` | Experimental regressor (12 features) |

Exact paths/behavior: see `ml-service/main.py` and `ml-service/README.md`.

### Next.js — Notification & schedule APIs
| Method | Endpoint | Purpose |
|---|---|---|
| GET/POST/DELETE | `/api/notifications/push-subscribe` | VAPID public key + subscribe/unsubscribe browser push |
| GET/PUT | `/api/notifications/settings` | Alert thresholds + channel preferences per farm record |
| GET/POST | `/api/notifications/dispatch` | Evaluate/resolve alerts; send test push/SMS/email; list delivery logs |
| POST | `/api/notifications/resolve` | Manually resolve an active field alert |
| GET | `/api/irrigation-schedule` | List schedule sessions (farm-scoped, date filters) |
| POST | `/api/irrigation-schedule` | Create a schedule session |
| PATCH | `/api/irrigation-schedule/[id]` | Update schedule status / details |
| POST | `/api/irrigation-schedule/[id]/complete` | Mark a schedule as completed |
| POST | `/api/irrigation-schedule/[id]/reschedule` | Reschedule a missed/overdue session |
| GET | `/api/irrigation-schedule/overdue` | Auto-mark and list overdue sessions |
| GET | `/api/irrigation-schedule/stats` | Schedule performance stats by period |
| POST | `/api/irrigation-schedule/missed-recommendations` | Get recommendation for a missed session |
| POST | `/api/irrigation-schedule/optimize` | Optimize irrigation schedule (water, pump, rainfall) |
| GET | `/api/water-availability` | Get farm water availability |
| POST | `/api/water-availability` | Save farm water availability |
| GET/POST | `/api/irrigation-history` | Last irrigation details per farm record |

### FastAPI (default `http://127.0.0.1:8000`)
| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/health` | Health and model load state |
| GET | `/model-info` | Legacy model metadata (as implemented) |
| POST | `/predict` | Legacy v1 (17 features, provisional) |
| POST | `/predict-v2` | V2 classifier (12 features, provisional) |
| POST | `/predict-v2-regressor` | Experimental regressor (12 features) |
| POST | `/predict-irrigation` | Trained LightGBM + Extra Trees (18 features; threshold 0.30; mm + litres) |

Exact paths/behavior: see `ml-service/main.py` and `ml-service/README.md`.

---

## 10) Database (high level)

Tables/migrations of note (non-exhaustive):
- `farms`, `crop_history` (including `farm_area`, `area_unit`)
- `sensors`, `sensor_readings`
- `weather_records`, `weather_forecast_cache`
- `ml_prediction_history` (007) and feedback/settings migrations (008, 009)

Run `npm run migrate` after pulling schema changes or on a new database.

---

## 11) Troubleshooting

- **ML predictions unavailable (“could not predict the irrigation” / “could not reach…”):** the **FastAPI ML service must be running**. Start it with `npm run ml` or `npm run dev:all`, verify `ML_SERVICE_URL` and `GET /health` (expect `irrigation_model.loaded = true`). If the service stopped, predictions fail until restarted — no fallback estimate is shown.
- **Schedule not generating:** ensure you ran assessment first (ML prediction saved to `ml_prediction_history`), then click **Generate Irrigation Schedule**. The optimizer reads the latest assessment for the selected farm record. Check `GET /api/irrigation-schedule?farmRecordId=<id>` to verify saved schedules.
- **24-hour graph empty:** no schedule has been generated yet for today. Click **Generate Irrigation Schedule** after assessment. Graph data comes from `irrigation_schedules` table, not hardcoded values.
- **Water deficit shown:** available water (from saved Water Availability form) is less than estimated requirement. Schedule is limited to feasible water quantity; add more water availability or reduce expectation.
- **“No irrigation data available” for farm:** schedules are farm-scoped. Verify you're viewing the correct farm record. Switch farms via the selector; each farm shows only its own schedules.
- **Trained model errors:** ensure `ml-service/models/bhoomi_irrigation_model.joblib` exists and `lightgbm` is installed (`pip install -r ml-service/requirements.txt`). Missing file returns HTTP 503 (no silent substitution).
- **No ML data / missing features:** submit sensor readings for the selected farm record and ensure required weather/context is available; the trained model requires all 10 numeric inputs + crop/stage/soil (missing → 422).
- **Water requirement `partial`/`unavailable`:** set crop, growth stage, and **per-record** area/unit (via My Farms → Update for that record). Ensure resolvable coordinates for Open-Meteo; efficiency not configured means gross irrigation/volume may be omitted. Unsupported crops/stages are reported explicitly.
- **Weather issues:** set `OPENWEATHER_API_KEY`, restart dev server, use a geocodable location or stored coordinates; refresh after changes.
- **DB errors / missing columns:** run `npm run migrate` and confirm `DATABASE_URL`.
- **Auth issues:** set `AUTH_SECRET` (≥32 chars), clear cookies if testing across env changes.
- **Next.js warning:** deprecation notices about `middleware` convention may appear depending on Next.js version; behavior is otherwise as configured.

---

## 12) Repository notes & limitations

- V2 classifier is **provisional**; the original labeled dataset used for analysis had threshold-derived labels (documented in repo investigation notes). Do **not** present outputs as validated agronomic decisions.
- Rainfall feature semantics (training vs app sources such as OpenWeather intervals) are a known risk; treat cross-source values carefully.
- `ml-model/bhoomi_irrigation_model.pkl` remains in the repo as a legacy/backup artifact. The active flows are the **trained** `ml-service/models/bhoomi_irrigation_model.joblib` (LightGBM + Extra Trees) and the **V2** endpoints.
- The trained model was pickled with scikit-learn 1.9.1; the venv pins 1.6.1, so an `InconsistentVersionWarning` may appear on load (predictions verified working). Pin `scikit-learn==1.9.1` to silence it.
- Trained-model numeric inputs `et0_mm`, `forecast_rainfall_mm`, `forecast_temperature` are user-entered (no stored DB/weather source mapped yet); sensor/weather/farm fields that exist are prefilled.
- i18n is partial outside key navigation/labels in some areas.
- Some experimental assets (e.g. `ml-model/v2/`, notebooks under repo/docs paths) may not be wired into production flows.

---

## 14) Milestone 2 Completion Report

### Verification (all passing)
- `npx tsc --noEmit`: **pass** (exit 0)
- `npm test` (vitest): **pass** (6 files, 62 tests)
- `npm run build`: **pass** (exit 0, production build)
- `npm run migrate`: **pass** (migration 011 applied)

### Milestone 2 completion table

| Requirement | Status | Implementation | Verification |
|---|---|---|---|
| Weather integration | Complete | OpenWeatherMap (current + forecast) + Open-Meteo ET₀; `/api/weather/model-inputs` returns ET₀/forecast rain/temp with source & timestamp; missing values reported as missing, never zeroed | `/api/weather/model-inputs` tested; health OK |
| Weather input preparation for ML | Complete | `/api/irrigation-assess` maps ET₀, forecast rain (24h), forecast temp, rainfall to the trained model's 18-feature contract; effective rainfall via FAO-56 | tsc/build pass; endpoint responds |
| Historical data validation | Partial | Sensor readings validated via `sensorValidation.ts`; weather stored per farm record; prediction history saved in `ml_prediction_history` | Existing tests pass (62) |
| Sensor validation | Complete | `src/lib/sensorValidation.ts` validates/normalizes readings; missing/stale shown as unavailable, never fabricated | Tests pass |
| Farm-specific historical records | Complete | All queries scoped by `farmer_id` + `farm_record_id`; `irrigation_schedules`, `ml_prediction_history`, `weather_records` farm-scoped | Route-level ownership checks |
| ML dataset preparation | Complete | Trained bundle (`bhoomi_irrigation_model.joblib`, 18 features, threshold 0.30) loaded once at startup; feature contract documented | `/health` reports `irrigation_model.loaded = true` |
| Prediction input consistency | Complete | Frontend sends exactly the 18 trained features; advanced inputs (pH/EC/NPK/texture/water availability) are supporting signals only, never sent to the ML model | `/api/irrigation-assess` enforces contract |
| Model integration | Complete | LightGBM classifier + Extra Trees regressor via `/api/ml/predict-irrigation`; classifier decides (≥0.30), regressor estimates mm → litres | ML service healthy; predict-irrigation responds |
| Prediction API | Complete | `POST /api/irrigation-assess` (multi-factor: ML + FAO-56 + decision layer + explanation); `POST /api/ml/predict-irrigation` (raw model) | tsc/build pass; endpoints respond |
| Water requirement calculation | Complete | FAO-56 ETc = ET₀ × Kc; effective rainfall; net/gross irrigation; litres = mm × area × 4046.86; assumptions shown, labelled indicative | `/api/irrigation-assess` returns fao + water blocks |
| Prediction explanation | Complete | "Why This Recommendation?" reason cards (soil moisture, ET₀, forecast rain, ETc, ML output, water availability) with source tags; no fabricated confidence | UI renders reasons with actual values |
| Schedule optimizer | Complete | `POST /api/irrigation-schedule/optimize`: multi-field optimization, rainfall postponement, pump time windows, shared-pump serialization, daily water limit, duplicate prevention, explainable reasons | tsc/build pass; endpoint responds |
| Multi-field scheduling | Complete | Optimizer iterates all farm records, prioritizes by urgency/dryness, serializes shared pump, enforces daily water limit | Endpoint returns per-field slots |
| Weekly calendar | Complete | `GET /api/irrigation-schedule?from_date=&to_date=` returns schedules in a date range for calendar rendering | GET route updated with date filters |
| Schedule management | Complete | `PATCH`/`POST .../complete/[id]`: approve (completed), postpone (not_yet), skip with reason (cannot); schedule CRUD via `/api/irrigation-schedule` | Routes implemented; farm-scoped |

### Files created
- `db/migrations/011_irrigation_infrastructure.sql` — pump config, daily water limit, shared pump; schedule status/priority/explanation columns
- `db/migrations/014_water_availability_extra_fields.sql` — water availability fields on `irrigation_infrastructure`; source/type/status on `irrigation_events`
- `db/migrations/015_irrigation_infrastructure_pump_capacity.sql` — pump_capacity_hp column
- `src/app/api/irrigation-schedule/optimize/route.ts` — Schedule Optimizer API

### Files modified
- `src/app/api/irrigation-assess/route.ts` — removed ML soil-moisture fallback; simplified assessment factors (no source labels/repetitive text); added ML confidence/prediction_source; water requirement from ML regressor or FAO-56
- `src/app/api/water-availability/route.ts` — GET/POST for water availability (source, available qty, storage, tank level, daily supply, flow rate, pumping hours, application rate, system, efficiency, pump capacity)
- `src/app/api/irrigation-history/route.ts` — GET/POST for last irrigation details (date, time, duration, water qty, method, type, status, notes, not_irrigated_yet); farm-scoped, no duplicates
- `src/app/api/irrigation-schedule/route.ts` — schedule CRUD with farm-scoped filtering
- `src/app/api/irrigation-schedule/[id]/route.ts` — PATCH schedule status (completed/skipped/scheduled)
- `src/app/api/irrigation-schedule/optimize/route.ts` — uses water availability fields; persists generated schedules to DB
- `src/app/irrigation-prediction/page.tsx` — professional multi-factor UI with: clear assessment result (decision + confidence), simplified factors grid, water requirement card, Generate Schedule button, 24-hour graph with actual data, daily summary, schedule table with status management, irrigation history section
- `src/app/api/irrigation-schedule/route.ts` — added `from_date`/`to_date` filters for weekly calendar
- `README.md` — this report

### Remaining limitations
- Original LightGBM training dataset/notebook not in repo; independent precision/recall/F1 evaluation not possible without it (documented as a limitation).
- i18n partial outside key navigation/labels.
- ML service connectivity required for predictions — if stopped, assessment reports unavailable rather than fabricating results.
- Water Conservation Insights section, Smart Alerts, and Sarvam AI chatbot integration are not implemented to avoid fabricating unverified behavior.

---

## 13) License

No `LICENSE` file is currently included in the repository root. Add one if you plan to distribute or open-source formally.