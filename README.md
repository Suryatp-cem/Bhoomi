# BHOOMI — Smart Irrigation & AI Farmer Support System (Next.js + PostgreSQL + FastAPI)

BHOOMI is a full-stack smart agriculture and irrigation management platform built with **Next.js 16 (App Router)**, **PostgreSQL** (with optional TimescaleDB hypertables), **Python FastAPI** ML inference, **Gemini / Sarvam AI**, and multi-channel notifications (**Web Push**, **Textbelt / Twilio SMS**, and **Resend Email**).

> **Data Integrity & Clinical/Agronomic Disclaimer**
> - Sensor readings, weather records, schedules, and alert logs displayed in the UI come strictly from PostgreSQL and upstream API responses — missing metrics are shown as `–` / `"Not recorded"` rather than fabricated.
> - **ML outputs are decision support, not standalone agronomic ground truth.** Inputs outside observed training ranges produce warnings without silent clipping, and unavailable external services (ML service, OpenWeatherMap, Sarvam, Textbelt) report real error/unavailable states honestly.

---

## 1) Modules Implemented (Weeks 1–6)

### Module 1 (Weeks 1–2): Sensor Data Ingestion & Weather API Integration
- **REST Sensor Ingestion & Validation:** Farm-scoped endpoints (`/api/sensor-data`, `/api/sensors/readings`, `/api/sensors`) validate ranges, assign `status`/`quality_flag`, and normalize payloads via `src/lib/sensorValidation.ts` and `src/lib/normalize.ts`. Includes simulator script `scripts/simulate-sensors.ts`. *(No MQTT broker is configured; ingestion uses REST APIs.)*
- **Weather Forecast & Caching:** Server-side integration for **OpenWeatherMap** and **Tomorrow.io** (`src/lib/weather.ts`, `/api/weather`, `/api/weather/model-inputs`) plus **Open-Meteo** reference ET₀ (`et0_fao_evapotranspiration`) for FAO-56 water requirement calculations (`src/lib/waterRequirement.ts`). Responses are cached in `weather_records` and `weather_forecast_cache` to handle API downtime gracefully.
- **Farm, Crop & Sensor Configuration:** Multi-farm/crop record support in `farms` and `crop_history` (`farm_area`, `area_unit`, crop, growth stage, soil type, coordinates) alongside per-record sensor registration (`sensors`).
- **Relational & Time-Series Schema:** 23 SQL migrations (`db/migrations/001`–`023`) including conditional TimescaleDB hypertable support (`018_timeseries_hypertable.sql`) for `sensor_readings` and `weather_records`.

### Module 2 (Weeks 3–4): ML-Based Irrigation Scheduling Engine
- **Feature Engineering:** Combines soil moisture, soil/air temperature, humidity, rainfall, 24h forecast rainfall, wind speed, ET₀, crop type, growth stage, soil type, and derived time/moisture features (`hour`, `month`, `temp_gap`, `rain_net`, `dryness`).
- **Multi-Model Training & Evaluation (`ml-service/`):**
  - Active serving bundle (`ml-service/models/bhoomi_irrigation_model.joblib`): **LightGBM classifier + Extra Trees regressor** (18-feature contract, decision threshold `0.30`).
  - V2 provisional classifier & experimental 24h moisture regressor (`ml-model/bhoomi_irrigation_classifier_provisional.pkl`, `ml-model/bhoomi_future_moisture_regressor.pkl`) and legacy v1 Random Forest backup (`ml-model/bhoomi_irrigation_model.pkl`).
  - Multi-model volume experiment pipeline (`ml-service/train_all_models.py` & `ml-service/train_lstm.py`) evaluating **Random Forest**, **HistGradientBoosting**, **LightGBM**, and **PyTorch LSTM** on `data/sample_irrigation_dataset.csv`.
- **MLflow Tracking & Model Versioning:** Tracked via `ml-service/model_registry.py` storing runs in `ml-model/mlflow.db` and `ml-model/mlflow_runs.json`.
- **Schedule Optimizer & Water Balance:** Converts ML + FAO-56 water demand into morning/evening time-slotted sessions (`src/lib/scheduleAllocator.ts`, `src/lib/rainAdjustment.ts`, `src/lib/waterBalance.ts`) respecting usable water availability, tank level, daily supply, pump flow rate, efficiency, and pumping hours, with `Pending`, `Completed`, `Missed`, `Overdue`, `Skipped`, and `Rescheduled` tracking.
- **FastAPI Serving Service:** `ml-service/main.py` serves `/health`, `/model-info`, `/predict`, `/predict-v2`, `/predict-v2-regressor`, and `/predict-irrigation` on port `8000`.

### Module 3 (Weeks 5–6): Mobile-First Farmer PWA, Alerts, AI Assistant & Reports
- **Progressive Web App (PWA):** Custom service worker (`public/sw.js` with push notification click routing), Next.js Web App Manifest (`src/app/manifest.ts`, `#1b5e20` theme), and `192x192` / `512x512` icons in `public/`. *(Implemented natively with Next.js App Router instead of `next-pwa`.)*
- **Mobile-First Farmer UI & Static i18n:** `/today-schedule` features tap-friendly cards, red/yellow/green soil moisture status indicators, Recharts 7-day water usage visualization (`WaterUsageRecharts`), and static UI translations in **English, Hindi (हिन्दी), and Kannada (ಕನ್ನಡ)** via custom React Context (`src/lib/i18n.tsx`, `src/translations/{en,hi,kn}.ts` instead of `next-i18next`).
- **AI Assistant, Translation & Voice Read-Aloud (`src/lib/aiChat.ts`, `src/components/BhoomiAiChatbot.tsx`, `src/components/SarvamVoiceControls.tsx`):**
  - Grounded floating chatbot using actual selected-farm sensors, weather, ML predictions, and schedules via **Google Gemini** (`gemini-3.5-flash-lite`) with **Sarvam AI** (`sarvam-m`) integration.
  - Translation (`/api/ai/translate`) across English, Hindi, and Kannada.
  - Voice input via browser `SpeechRecognition` and read-aloud TTS (`/api/ai/tts`) routing Sarvam (`bulbul:v3`) → **Gemini TTS** (`gemini-2.5-flash-preview-tts`, raw PCM16 wrapped to WAV) → browser `window.speechSynthesis` fallback, displaying the active audio source badge.
- **Multi-Channel Alert Engine (`src/lib/notifications.ts`, `/alerts`):**
  - Evaluates `low_moisture`, `high_moisture`, `heat_stress`, `rain_skip`, `ml_irrigation_needed`, `low_water_availability`, and **`sensor_failure`** (never-reported sensors, configurable `sensor_stale_hours`, `offline`/`faulty` sensors, and `>= 50%` invalid 24h readings).
  - Deduplicates active unresolved alerts in `active_field_alerts` with cooldown and auto-resolution.
  - Channels: **Web Push** (`web-push` VAPID), **Textbelt SMS** (`TEXTBELT_API_KEY`, distinguishing `accepted` from `delivered` via `/status/:textId`, with legacy **Twilio** code preserved as fallback), and **Supervisor Email via Resend** (`resend`, used instead of SendGrid).
- **Unified PDF & CSV Field Reports (`/api/reports/field`, `src/lib/fieldReport.ts`, `src/components/FieldReportActions.tsx`):**
  - Generates downloadable 7/14/30-day multi-section CSV and `jsPDF` reports (farm profile, soil moisture, sensor trends, weather & rain forecast, ML prediction, irrigation schedule, water usage summary, and active/resolved alerts) from Field Monitoring, Today's Schedule, and Alerts.

### Module 4: System Integration, Testing & Deployment Status
- **Automated Verification:** 15 Vitest unit/route/UI test suites (`105/105` passing), TypeScript type checking (`tsc --noEmit`), and 31 Python `pytest` checks in `ml-service/tests/`.
- **Deployment Configs:** Containerized with [Dockerfile](file:///Users/suryatp/Desktop/BHOOMI/Dockerfile) (Next.js standalone + auto-migration runner [scripts/docker-migrate.mjs](file:///Users/suryatp/Desktop/BHOOMI/scripts/docker-migrate.mjs)), [ml-service/Dockerfile](file:///Users/suryatp/Desktop/BHOOMI/ml-service/Dockerfile) (FastAPI + LightGBM/scikit-learn), multi-service [docker-compose.yml](file:///Users/suryatp/Desktop/BHOOMI/docker-compose.yml) (`postgres`, `ml-service`, `app`), Render Blueprint [render.yaml](file:///Users/suryatp/Desktop/BHOOMI/render.yaml), and GitHub Actions pipeline [.github/workflows/ci-cd.yml](file:///Users/suryatp/Desktop/BHOOMI/.github/workflows/ci-cd.yml).

---

## 2) Complete UI Pages Guide (What Each Page Contains — Presentation Reference)

All authenticated routes are protected by `SessionGuard` and `src/middleware.ts` (`bhoomi_session` httpOnly JWT cookie). Every logged-in page wrapped in `AppShell` also includes the language switcher, mobile bottom navigation bar, and the floating **BHOOMI AI** assistant button.

### 2.1) Public Pages (No Login Required)

| Page Route | What Is Inside the UI Page | Key APIs Used |
|---|---|---|
| `/` | **Public Landing** — Navigation bar (`SiteNav`), image carousel (`Carousel`), platform feature highlights (`HomeSections`), and footer (`SiteFooter`). | — |
| `/login` | **Authentication — Login** — Farmer login form using registered mobile number and password with validation and redirect to `/dashboard`. | `POST /api/login` |
| `/register` | **Authentication — Register** — Farmer registration form (name, mobile, password, village, district, state, preferred language, SMS consent checkbox). | `POST /api/register` |

### 2.2) Dashboard & Overview

| Page Route | What Is Inside the UI Page | Key APIs Used |
|---|---|---|
| `/dashboard` | **Core Overview** — Welcome greeting, multi-farm overview stats (total farms, total sensors, active sensors, avg moisture, current temp, humidity), farm profile summary (crop, soil, location, area, growth stage), registered sensor list with status, and overdue irrigation session quick-complete banner. | `/api/me`, `/api/crop-history`, `/api/sensors/summary`, `/api/sensors`, `/api/irrigation-schedule/overdue`, `/api/irrigation-schedule/[id]` |

### 2.3) Farm & Crop Setup

| Page Route | What Is Inside the UI Page | Key APIs Used |
|---|---|---|
| `/farms` | **Farms** — Displays farmer account farm summary and full saved crop/farm history records with **Update** links (`/farm-registration?recordId=...`) and **Add New Farm/Crop** button (`/farm-registration?new=1`). | `/api/me`, `/api/crop-history` |
| `/farm-registration` | **Farm Registration** — Create or edit a farm/crop record (`?recordId=<id>` or `?new=1`): farm name, location, village, district, state, farm area + unit, soil type, crop name, growth stage, planting date, and latitude/longitude. | `GET/POST /api/farm` |
| `/crop-information` | **Crop Information** — Displays current active crop details, full saved crop history table, and an **Add / Update Crop** form scoped to the selected farm. | `/api/me`, `/api/crop-history`, `POST /api/farm` |
| `/farm-images` | **Farm Images** — Upload farm/crop photos with notes/preview, view uploaded gallery grid per farm, and delete saved images. | `GET/POST/DELETE /api/farm-images` |

### 2.4) Sensors & Monitoring

| Page Route | What Is Inside the UI Page | Key APIs Used |
|---|---|---|
| `/field-monitoring` | **Field Monitoring** — Farm selector, unified field report download bar, 6 live condition cards (soil moisture, soil temp, air temp, humidity, rainfall, water level), 24h reading counters, and recent metric trend chart (`TrendChart`). | `/api/crop-history`, `/api/sensors/summary`, `/api/sensors/readings`, `/api/reports/field` |
| `/sensor-management` | **Sensor Management** — Lists all registered sensors per selected farm (`sensor_id`, `sensor_name`, `sensor_type`, location, installation date, `active`/`offline`/`faulty` status), reading history summary, and link to register/edit sensors. | `/api/crop-history`, `/api/sensors` |
| `/sensor-registration` | **Sensor Registration** — Form to add, edit, or remove IoT sensors linked to a selected farm record (ID, name, type, location, installation date, status). | `/api/crop-history`, `GET/POST /api/sensors` |
| `/sensor-data-input` | **Sensor Data Input** — Manual/test sensor reading submission form (soil moisture, soil/air temperature, humidity, rainfall, water level) with range validation and unit normalization. | `/api/crop-history`, `/api/sensors`, `POST /api/sensor-data` |
| `/sensor-history` | **Sensor History** — Farm selector, date/status filters, readings summary card, toggleable multi-metric trend charts (soil moisture, air temp, humidity, rainfall), detailed paginated readings table, and Sensor CSV export. | `/api/crop-history`, `/api/sensors/readings` |

### 2.5) Weather & Water

| Page Route | What Is Inside the UI Page | Key APIs Used |
|---|---|---|
| `/weather` | **Weather** — Current weather & 24h/5-day forecast per farm location (temperature, humidity, rainfall, rain probability, wind speed, resolved location note, and refresh trigger). | `/api/me`, `/api/crop-history`, `/api/weather` |
| `/water-requirement` | **Water Requirement** — **FAO-56 Crop Water Requirement** breakdown (`ETc = ET₀ × Kc`), weather/rain inputs from Open-Meteo, net irrigation depth & litres, crop/stage coefficient assumptions, and explicit missing-data reporting (`ok`/`partial`/`unavailable`). | `/api/crop-history`, `/api/water-requirement` |

### 2.6) ML & Irrigation Scheduling

| Page Route | What Is Inside the UI Page | Key APIs Used |
|---|---|---|
| `/irrigation-prediction` | **Irrigation Prediction (ML)** — Main smart irrigation workspace: locked/auto-populated Farm/Soil/Weather inputs, **Water Availability & Infrastructure** form (tank/borewell/daily supply/pump capacity/flow rate/efficiency/pumping hours), **Last Irrigation Details**, **Run Assessment** button (`LightGBM + Extra Trees` + FAO-56 + **Explainability Cards**), **What-If Scenario** tester, **Generate Irrigation Schedule** button, **24-Hour Watering Plan chart**, **Daily Irrigation Summary**, **Smart Irrigation Timetable** (morning/evening sessions, `Complete`/`Missed`/`Reschedule` actions, rain adjustment explanations), **30-day Performance Summary**, and **Irrigation History** table. | `/api/crop-history`, `/api/sensors/latest`, `/api/weather/model-inputs`, `/api/water-availability`, `/api/irrigation-history`, `/api/irrigation-assess`, `/api/ml/predict-irrigation`, `/api/irrigation-schedule/optimize`, `/api/irrigation-schedule`, `/api/irrigation-schedule/[id]/complete`, `/api/irrigation-schedule/[id]/reschedule` |
| `/irrigation-recommendations` | **Irrigation Recommendations** — Side-by-side comparison showing **Rule-Based Agronomic Advice** (from latest moisture/weather) separately from **ML Model Prediction** context so farmers see both signals distinctly. | `/api/crop-history`, `/api/sensors/summary`, `/api/irrigation-recommend` |
| `/irrigation-schedule` | **Irrigation Schedule** — Full schedule manager with List, **Calendar View**, and **Weekly Schedule** tabs, status filters (`pending`, `completed`, `missed`, `overdue`, `rescheduled`), create/edit modal, mark-completed/cannot-irrigate actions, reschedule flow, and delete button. | `/api/crop-history`, `/api/irrigation-schedule`, `/api/irrigation-schedule/[id]`, `/api/irrigation-schedule/[id]/complete`, `/api/irrigation-schedule/[id]/reschedule` |
| `/today-schedule` | **Today's Schedule** — Mobile farmer PWA home: colour-coded field status cards (red/yellow/green moisture), **Today's Icon-Driven Schedule** cards (`Morning`/`Evening`, flow rate, litres, duration, **Done** / **Missed** buttons), **7-day Water Usage Recharts** (`WaterUsageRecharts`), **Download PDF/CSV Field Report** bar, and **Read Aloud** speech buttons. | `/api/crop-history`, `/api/sensors/summary`, `/api/irrigation-schedule`, `/api/irrigation-schedule/[id]`, `/api/reports/field`, `/api/ai/tts` |
| `/prediction-history` | **Prediction History** — Filterable table of past ML predictions (model source, probability, recommended mm/litres, soil moisture, provisional marker), expandable **Prediction Detail** drawer, and CSV export. | `/api/crop-history`, `/api/prediction-history` |

### 2.7) Alerts & Notifications

| Page Route | What Is Inside the UI Page | Key APIs Used |
|---|---|---|
| `/alerts` | **Alerts & Notifications** — Multi-channel notification center: farm selector, unified field report buttons, **Notification Channel Status** cards (Web Push, SMS, Resend Email), **Active & Resolved Field Alerts** (`Evaluate Latest Field Data` button + manual Resolve), **Farmer Contact & SMS Opt-in**, **Per-Field Thresholds** (low/high moisture, heat stress, rain skip, min ML confidence, Sensor Stale / Offline Limit hrs), **Delivery Channel toggles**, **Test Notifications** (`Send Test Push` / `Send Test SMS` / `Send Test Email`), and **Recent Delivery History** with inline failure reasons & expandable provider responses. | `/api/crop-history`, `/api/notifications/push-subscribe`, `/api/notifications/settings`, `/api/notifications/dispatch`, `/api/notifications/resolve`, `/api/reports/field` |

### 2.8) Data & ML Ops

| Page Route | What Is Inside the UI Page | Key APIs Used |
|---|---|---|
| `/dataset-management` | **Dataset Management** — Shows `ml_datasets` status (migration status, imported datasets, train/val/test split counts, BHOOMI own reading counts), **Prepared dataset preview** table, and CSV export when dataset rows are imported. | `/api/ml/dataset-summary`, `/api/ml/training-data` |
| `/ml-model` | **ML Model** — Client redirect to `/dataset-management`. | — |

### 2.9) Account

| Page Route | What Is Inside the UI Page | Key APIs Used |
|---|---|---|
| `/profile` | **Profile** — Farmer profile viewer (`name`, `village`, `district`, `state`, language) plus **SMS Mobile Verification & Consent** management (OTP verification + mobile number update). | `/api/me`, `/api/profile/phone` |
| `/language-settings` | **Language Settings** — Language preference selector (`English`, `हिन्दी (Hindi)`, `ಕನ್ನಡ (Kannada)`), persisted locally across the app. | — |

---

### 2.10) UI Shell Components (Present on Every Logged-In Page)

| Component | What It Does |
|---|---|
| `AppShell` | Page shell with collapsible left navigation sidebar, mobile bottom navigation bar (Dashboard, Today's Schedule, Predict, Alerts), header with page title + language switcher, and Logout button. |
| `SessionGuard` | Wraps every logged-in page; verifies `bhoomi_session` cookie via `/api/me`, redirects to `/login` if unauthenticated. |
| `PwaManager` | Service worker registration (`/sw.js`), online/offline banner, and "Install BHOOMI App" prompt. |
| `BhoomiAiChatbot` | Floating AI assistant button (on all pages except `/irrigation-prediction`) using selected-farm sensors, weather, ML predictions, and schedules. |
| `LanguageSwitcher` | English / Hindi / Kannada selector in the header. |
| `FarmSelector` | Farm record selector used on data pages to scope queries to one farm. |

---

## 3) Dataset Contents & ML Data Layout (`data/` & `ml-model/`)

All dataset files and column mapping templates live under `data/`, with corresponding PostgreSQL ingestion schemas in `db/migrations/003_ml_dataset_structure.sql`:

### A. `data/sample_irrigation_dataset.csv`
- **Type:** Rule-based synthetic CSV dataset generated by `scripts/generate-sample-dataset.ts` (`npm run generate:sample`) for pipeline demonstration, multi-model training (`train_all_models.py`, `train_lstm.py`), and database import (`npm run import:dataset`).
- **Size & Scope:** **1,440 data rows** (+ 1 header row, `123,726` bytes), spanning **`2025-01-01T06:00:00Z` to `2025-08-28T06:00:00Z`** (240 daily rows × 6 field combinations).
- **Field Breakdown:**
  - **Crops (480 rows each):** `rice`, `coconut`, `banana`
  - **Growth stages (720 rows each):** `growing`, `newly`
  - **Soil types:** `loamy` (720 rows), `clay` (240 rows), `sandy` (240 rows), `silty` (240 rows)
  - **Target label balance (`irrigation_needed`):** `0` (not needed) = **1,112 rows**; `1` (needed) = **328 rows**
- **Exact Columns (15):**
  1. `date` — ISO timestamp
  2. `crop` — crop name (`rice`, `coconut`, `banana`)
  3. `growth_stage` — stage (`growing`, `newly`)
  4. `soil_type` — texture (`clay`, `loamy`, `sandy`, `silty`)
  5. `soil_moisture_pct` — simulated soil moisture (%)
  6. `soil_temp_c` — soil temperature (°C)
  7. `air_temp_c` — air temperature (°C)
  8. `humidity_pct` — relative humidity (%)
  9. `rain_mm` — observed rainfall (mm)
  10. `rain_forecast_mm` — 24h forecast rainfall (mm)
  11. `wind_ms` — wind speed (m/s)
  12. `pressure_hpa` — atmospheric pressure (hPa)
  13. `days_since_irrigation` — integer day counter since last watering
  14. `irrigation_needed` — binary classification label (`0` / `1`, derived when moisture < crop minimum & low rain forecast)
  15. `water_mm` — regression target irrigation depth (mm)

### B. `data/raw/second_dataset_collected.xlsx`
- **Type:** Raw collected external Excel dataset (`114,698` bytes) stored for exploratory analysis / ingestion reference.
- **Sheet & Size:** Single sheet `'smart irrigation'` with **3,589 data rows** (+ 1 header row).
- **Exact Columns (8):** `Time`, `crop type`, `Temperature`, `Humidity`, `Soil Moisture`, `Soil Tempertuer`, `irrigation `, `best time` (e.g., `2023-01-06 15:20`, encoded numeric `crop type`, `16.0`, `73.0`, `46.0`, `13.0`, `1.0`, `0.0`).

### C. `data/mappings/` (Import Schemas for `scripts/import-dataset.ts`)
- **`data/mappings/synthetic-sample.json`:** Maps `data/sample_irrigation_dataset.csv` columns (`soil_moisture_pct` → `soil_moisture`, `air_temp_c` → `air_temperature`, `rain_mm` → `rainfall_mm`, `irrigation_needed` → boolean label, `water_mm` → `water_volume_mm`) with `isSynthetic: true`.
- **`data/mappings/kaggle-template.json`:** Reusable template for importing external Kaggle irrigation CSVs (specifying `name`, `sourceUrl`, `license`, unit hints `C`/`mm`/`%`, and `trueValues` mapping).

### D. Database ML Tables & Multi-Model Evaluation Artifacts
- **PostgreSQL Tables (`003_ml_dataset_structure.sql`):**
  - `ml_datasets` — dataset registry (source, synthetic flag, column mappings, imported/rejected counts). *(Empty by default until `npm run import:dataset` is executed.)*
  - `ml_training_data` — normalized observations with `train` / `validation` / `test` split tags and raw JSON provenance.
  - `ml_features_bhoomi` (SQL View) — joins BHOOMI's own live validated `sensor_readings` with `weather_records` into the same feature layout.
  - `ml_prediction_history` (`007`, `013`) & `irrigation_decision_feedback` (`008`, `009`) — logs live model predictions and verified farmer feedback.
- **Multi-Model Evaluation Ledger (`ml-model/v2/multi_model_evaluation.json`):**
  Evaluated on **1,428 rows** of `data/sample_irrigation_dataset.csv` targeting `water_mm` (all logged to MLflow `ml-model/mlflow.db`):
  - **LightGBM (`bhoomi_volume_lightgbm.pkl`):** Holdout `MAE = 0.55`, `RMSE = 1.00`, `R² = 0.965`
  - **Random Forest (`bhoomi_volume_random_forest.pkl`):** Holdout `MAE = 0.54`, `RMSE = 1.21`, `R² = 0.949`
  - **HistGradientBoosting (`bhoomi_volume_hist_gradient_boosting.pkl`):** Holdout `MAE = 0.63`, `RMSE = 1.26`, `R² = 0.945`
  - **PyTorch LSTM (`bhoomi_irrigation_volume_lstm.pt`):** Holdout `MAE = 1.31`, `RMSE = 3.10`, `R² = 0.664`
- **Production Serving Bundle (`ml-service/models/bhoomi_irrigation_model.joblib`):**
  Trained on **16,000 rows** with 18 features (15 numeric + 3 categorical: `crop_type`, `growth_stage`, `soil_type`), decision threshold `0.30`, combining **LightGBM classifier + Extra Trees regressor**.

---

## 4) Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js `16.4.5` (App Router), React `19.3`, TypeScript, Tailwind CSS `4`, `lucide-react`, `recharts` |
| Backend APIs | Next.js Route Handlers (`src/app/api/**/route.ts`) |
| ML Service | Python FastAPI (`ml-service/main.py`), `joblib`, `scikit-learn`, `lightgbm`, `torch`, `mlflow` |
| Database | PostgreSQL via `pg` (`src/lib/db.ts`), 23 SQL migrations (`db/migrations/001`–`023`) |
| Auth | `jose` HS256 JWT in `bhoomi_session` httpOnly cookie (`src/lib/auth.ts`) |
| Weather & ET₀ | OpenWeatherMap & Tomorrow.io (`src/lib/weather.ts`), Open-Meteo (`src/lib/waterRequirement.ts`) |
| AI / Voice | Google Gemini (`@google/genai`, `gemini-3.5-flash-lite` + `gemini-2.5-flash-preview-tts`), Sarvam AI (`sarvamai`), browser `SpeechRecognition` & `speechSynthesis` |
| Alerts | `web-push` (VAPID), Textbelt REST (`https://textbelt.com/text`), Twilio fallback (`twilio`), Resend Email (`resend`) |
| Reports | `jspdf` + `jspdf-autotable` (PDF), structured RFC-4180 CSV (`src/lib/fieldReport.ts`) |
| Tests | Vitest (`npm test`, `15` files / `105` tests) + Python `pytest` (`ml-service/tests/`, `31` tests) |

---

## 5) Setup & Running Locally

### Prerequisites
- Node.js 18+ and npm
- PostgreSQL 16 (`createdb bhoomi`)
- Python 3.10+ with `ml-service/.venv` (`pip install -r ml-service/requirements.txt`)

### Environment Variables (`.env.local`)
```env
DATABASE_URL=postgresql://<user>:<password>@localhost:5432/bhoomi
AUTH_SECRET=<32+-char-random-secret>
OPENWEATHER_API_KEY=<key>
TOMORROW_API_KEY=<optional_key>
ML_SERVICE_URL=http://127.0.0.1:8000

# AI Assistant, Translation & TTS
LLM_PROVIDER=gemini
GEMINI_API_KEY=<key>
GEMINI_MODEL=gemini-3.5-flash-lite
SARVAM_API_KEY=<optional_key>

# Web Push Notifications
NEXT_PUBLIC_VAPID_PUBLIC_KEY=<vapid_public>
VAPID_PRIVATE_KEY=<vapid_private>
VAPID_SUBJECT=mailto:alerts@bhoomi.app

# SMS Notifications (Textbelt primary, Twilio legacy fallback)
SMS_PROVIDER=textbelt
TEXTBELT_API_KEY=<key_or_textbelt_for_free_test>
# TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_PHONE_NUMBER / TWILIO_TO_PHONE_NUMBER

# Supervisor Email (Resend)
EMAIL_PROVIDER=resend
RESEND_API_KEY=<key>
RESEND_FROM_EMAIL=alerts@bhoomi.example.com
```

### Start Services & Run Checks
```bash
# 1. Apply all 23 database migrations
npm run migrate

# 2. Run both Next.js (:3000) and FastAPI ML service (:8000) together
npm run dev:all

# Or run separately:
npm run ml          # FastAPI on http://127.0.0.1:8000
npm run dev         # Next.js on http://localhost:3000

# Verification commands:
npx tsc --noEmit                               # TypeScript typecheck
npm test                                       # Vitest unit/route/UI suite
./ml-service/.venv/bin/pytest ml-service/tests # FastAPI ML test suite
```

---

## 6) Next.js & FastAPI Endpoint Reference

- **Auth & Profile:** `/api/register`, `/api/login`, `/api/logout`, `/api/me`, `/api/profile/phone`
- **Farms & Assets:** `/api/farm`, `/api/crop-history`, `/api/farm-images`
- **Sensors & Weather:** `/api/sensors`, `/api/sensors/readings`, `/api/sensors/summary`, `/api/sensors/latest`, `/api/sensor/latest`, `/api/sensor-data`, `/api/weather`, `/api/weather/model-inputs`, `/api/water-requirement`
- **ML & Agronomic:** `/api/ml/predict`, `/api/ml/predict-v2-regressor`, `/api/ml/predict-irrigation`, `/api/ml/dataset-summary`, `/api/ml/training-data`, `/api/irrigation-assess`, `/api/irrigation-recommend`, `/api/prediction-history`, `/api/agronomic/*`, `/api/feedback/*`
- **Scheduling & Water Balance:** `/api/irrigation-schedule`, `/api/irrigation-schedule/[id]`, `/api/irrigation-schedule/[id]/complete`, `/api/irrigation-schedule/[id]/reschedule`, `/api/irrigation-schedule/optimize`, `/api/irrigation-schedule/overdue`, `/api/irrigation-schedule/stats`, `/api/irrigation-schedule/missed-recommendations`, `/api/water-availability`, `/api/irrigation-history`
- **AI, Notifications & Reports:** `/api/llm/health`, `/api/ai/chat`, `/api/ai/translate`, `/api/ai/tts`, `/api/notifications/push-subscribe`, `/api/notifications/settings`, `/api/notifications/dispatch`, `/api/notifications/resolve`, `/api/reports/field`
- **FastAPI (`:8000`):** `GET /health`, `GET /model-info`, `POST /predict`, `POST /predict-v2`, `POST /predict-v2-regressor`, `POST /predict-irrigation`, `POST /agronomic/decision`

---

## 7) Known Limitations & External Dependencies
- **Textbelt SMS:** The shared `"textbelt"` test key blocks Indian (`+91`) destinations, and funded keys require available quota (`quotaRemaining > 0`); accepted gateway responses stay marked `"Accepted (Unconfirmed)"` unless carrier delivery confirms `DELIVERED`.
- **Sarvam AI / Gemini TTS Quotas:** Sarvam returns `HTTP 402` when account credits are zero; Gemini TTS (`gemini-2.5-flash-preview-tts`) is subject to free-tier rate limits (`HTTP 429`), with browser `speechSynthesis` acting as the final fallback.
- **Cloud Deployment & CI/CD:** Container images (`Dockerfile`, `ml-service/Dockerfile`), `docker-compose.yml`, Render Blueprint (`render.yaml`), and GitHub Actions CI/CD (`.github/workflows/ci-cd.yml`) are configured in the repository; live cloud hosting requires pushing to GitHub and connecting a Render account with environment secrets (`DATABASE_URL`, `AUTH_SECRET`, `OPENWEATHER_API_KEY`, `GEMINI_API_KEY`, etc.).
