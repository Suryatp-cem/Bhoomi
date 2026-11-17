# BHOOMI – Farmer Dashboard & Smart Agriculture App

BHOOMI is a web application for farmers to manage farm/crop records, register sensors, submit and review sensor readings, and view weather information by farm location. It is built with **Next.js (App Router)**, **React**, **TypeScript**, **Tailwind CSS**, and **PostgreSQL**.

> **Data integrity:** The app displays stored/API-backed data. It does not fabricate sensor readings or “scientifically verified” predictions. Some summary views may show clearly labeled example/empty states when no real data exists.

---

## 1. Features (current)

- **Authentication:** farmer registration/login/logout with secure session cookie (`bhoomi_session`, JWT via `jose`), session-scoped APIs, and protected routes.
- **Farm & crop records:** one farm profile per account with saved crop/farm history records (`crop_history`). Farm updates can preserve history, update the latest matching snapshot, or append a new record when crop/planting details change.
- **My Farms:** lists all saved farm/crop records for the account (deduplicated), shows current/latest details, and provides per-row **Update** to farm registration.
- **Dashboard:** overview of farm records count, sensor counts/status, latest field metrics, irrigation summary, recent sensor history (or labeled example preview when no readings exist), and data readiness. Refetches on load and when returning (focus/tab visibility).
- **Sensors:**
  - Sensor registration preloads existing sensors and saves the full sensor set for the farm.
  - Sensor Management shows currently registered sensors **and** sensors with previous recorded readings (marked previously recorded), with last reading time/count.
  - Sensor Data Input submits only filled measurements (`soil_moisture`, `soil_temperature`, `air_temperature`, `humidity`, `water_level`, `rainfall`) with validation/error feedback.
  - Sensor History and Field Monitoring display stored readings/charts and clear empty states when metrics/readings are not recorded (`–` means not recorded).
- **Weather:** OpenWeatherMap-based current weather and forecast per farm/location. Weather Information shows sections for the **current farm** and saved farm/crop record locations, fetches per-section on demand/refresh, and distinguishes saved location from provider-resolved area when different. Farm location/coordinate updates clear stale weather cache/records.
- **I18n:** English, Hindi (हिन्दी), Kannada (ಕನ್ನಡ) for app navigation/titles and key labels; full content translation across every page is partial.
- **Other modules:** Crop Information, Field Monitoring, Irrigation & Schedule (rule-based/local planner), Water Requirement Analysis, Irrigation Recommendations (rule-based), Farmer Profile, Language Settings.

---

## 2. Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS, lucide-react |
| Backend | Next.js Route Handlers (`src/app/api/**/route.ts`) |
| Database | PostgreSQL via `pg` (`src/lib/db.ts`) |
| Auth | `jose` JWT in httpOnly cookie (`src/lib/auth.ts`) |
| Weather | OpenWeatherMap server-side (`src/lib/weather.ts`, `/api/weather`) |
| Validation | Sensor validation/normalization (`src/lib/sensorValidation.ts`) |
| i18n | `src/lib/i18n.tsx`, `src/translations/{en,hi,kn}.ts` |

**Key folders:** `src/app` (pages + APIs), `src/components`, `src/lib`, `src/translations`, `db/migrations`, `scripts/migrate.ts`.

---

## 3. Setup

### Prerequisites
- Node.js 18+
- npm
- PostgreSQL
- OpenWeatherMap API key (for live weather)

### Install
```bash
npm install
```

### Environment (`.env.local`)
```env
DATABASE_URL=postgresql://<user>:<password>@localhost:5432/bhoomi
AUTH_SECRET=<long-random-secret-at-least-32-chars>
OPENWEATHER_API_KEY=<your_openweathermap_api_key>
```

- `DATABASE_URL` **required** for DB-backed features.
- `AUTH_SECRET` **required** (≥ 32 chars). Example: `openssl rand -base64 32`.
- `OPENWEATHER_API_KEY` required for live weather fetches (server-side). Restart the dev server after changing `.env.local`.

### Database
```bash
createdb bhoomi
npm run migrate
```

### Run / verify
```bash
npm run dev      # http://localhost:3000
npm run build    # production build/typecheck
npm run lint
npm test
```

---

## 4. How it works

1. **Register/Login:** creates/validates farmer account and sets session cookie.
2. **Farm registration/update:** saves farm profile (`farms`) and records crop/farm history (`crop_history`). Location/state/coordinates can be stored; if coordinates are missing, the API attempts geocoding. Weather caches/records are cleared on farm updates.
3. **Sensor registration:** stores the current sensor set for the farm (`POST /api/sensors` replaces farm sensors). Previously recorded sensor IDs remain visible in Sensor Management via reading history.
4. **Sensor ingestion:** readings posted to `/api/sensors/readings` (or supported endpoints) are validated/normalized and appended to `sensor_readings` with timestamps, status/quality, and source metadata. Missing metrics are stored as null/`–` in UI.
5. **Weather:** `/api/weather` resolves coordinates from farm/location, fetches current/forecast from OpenWeatherMap, caches/stores results, and can serve recent cached data. Ad-hoc `?location=` lookups fetch weather for a specific saved record location.
6. **Views:** Dashboard, My Farms, Field/Sensor/Weather pages read session-scoped data for the logged-in farmer.

### Auth & isolation
- APIs resolve the farmer from the session; protected data is scoped to that farmer.
- Middleware protects authenticated app routes.

---

## 5. Main modules & routes

| Area | Route | Purpose |
|---|---|---|
| Public | `/`, `/register`, `/login` | Landing, account creation, login |
| Main | `/dashboard` | Overview, counts, latest metrics, sensor history preview |
| Farm | `/farms`, `/farm-registration`, `/crop-information` | Saved farm/crop records, add/update farm details, crop info/history |
| Monitoring | `/field-monitoring`, `/sensor-management`, `/sensor-history`, `/sensor-data-input`, `/weather` | Field conditions, sensors, historical readings, manual input, weather by location |
| Irrigation | `/irrigation-prediction`, `/water-requirement`, `/irrigation-recommendations` | Rule-based guidance/schedule planning (local schedule storage where applicable) |
| Account | `/profile`, `/language-settings` | Farmer details and language selection |

> Dataset/ML routes may exist but are not part of the main sidebar flow and should not be assumed to provide trained-model predictions.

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
| GET | `/api/sensors/summary` | Aggregated latest/counts/series/insights |
| GET | `/api/weather` | Current/forecast weather for current farm or specified location |

All protected endpoints require a valid session and are scoped to the logged-in farmer.

---

## 7. Database (high level)

- `farms` – farmer account/profile, location, crop/farm details, coordinates, language.
- `crop_history` – saved farm/crop records shown in My Farms/Crop Information.
- `sensors` – currently registered sensors per farm.
- `sensor_readings` – append-only readings (metrics, status/quality, source, timestamps, raw/normalized data as applicable).
- `weather_records`, `weather_forecast_cache` – stored weather snapshots and forecast cache.
- Additional migration tables/views support ML/dataset/irrigation features where enabled.

Run `npm run migrate` after schema changes or on new environments.

---

## 8. Notes & limitations

- **Farm model:** one farm profile per account. Dashboard “total farms” reflects saved/unique farm-crop records for that account, not multiple independent farm accounts.
- **Sensor history:** only metrics actually recorded are shown; blank fields indicate missing/not-submitted values and cannot be backfilled automatically.
- **Weather:** depends on valid `OPENWEATHER_API_KEY`, server restart after env changes, network access, and a geocodable/specific location or saved coordinates. Provider-reported area names may differ slightly from entered locality names.
- **Caching/staleness:** weather may be served from recent cache; use refresh after location changes. Farm updates clear relevant weather cache/records.
- **i18n:** navigation and key UI labels are localized; not all page content is fully translated.
- **Known project warnings:** Next.js reports `middleware` file convention deprecation (`proxy` migration pending). `docs/api.md` may lag implementation details.
- **Build status:** `npx tsc --noEmit` and `npm run build` pass in the current state (middleware deprecation warning only).

---

## 9. Troubleshooting

- **Weather unavailable/unauthorized:** verify `OPENWEATHER_API_KEY` in `.env.local`, restart dev server, ensure farm location is specific/geocodable, then refresh Weather.
- **Old weather shown:** save/update farm location (clears cache) or use per-section Refresh in Weather Information.
- **Missing sensor values (`–`):** submit a new reading including that metric in Sensor Data Input.
- **Farm count/history confusion:** farm-crop records come from saved `crop_history` plus current farm details; records never stored previously cannot be recovered.
- **DB errors/missing tables/columns:** run `npm run migrate` and confirm `DATABASE_URL`.
- **Auth issues:** confirm `AUTH_SECRET` is set (≥32 chars) and session cookies are available in the browser.

