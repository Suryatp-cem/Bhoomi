# Architecture

BHOOMI is a Next.js 16 App Router frontend demo backed by PostgreSQL via the `pg` library (no ORM).

## Layers

### Client (`src/app/`)
- Next.js pages: `/`, `/register`, `/login`, `/farm-registration`, `/sensor-registration`, `/dashboard`
- Client components: `SiteNav`, `Carousel`, `HomeSections`, `SiteFooter`, `LanguageSwitcher`, `SessionGuard`
- i18n via `LanguageProvider` (`src/lib/i18n.tsx`), dictionaries in `src/translations/{en,hi,kn}.ts`
- Auth state kept in `localStorage` key `bhoomi_auth` (`src/lib/demoAuth.ts`)

### Server (`src/app/api/**/route.ts`)
- All API routes are Next.js Route Handlers (`runtime: "nodejs"`, `dynamic: "force-dynamic"`)
- No auth middleware; `farmerId` passed as query param or body field and trusted by the server
- Database access via `src/lib/db.ts` (`pg` Pool, lazy init, auto schema creation on first access)

### Database (`src/lib/db.ts`)
- Tables: `farms`, `sensors`, `sensor_readings`, `weather_records`
- Schema created automatically with `CREATE TABLE IF NOT EXISTS` on first DB access

### External APIs
- OpenWeatherMap (`https://api.openweathermap.org/data/2.5`) for current weather + 5-day/3-hour forecast
- Key required: `OPENWEATHER_API_KEY` (server-side only)

## Colour Tokens (`src/app/globals.css`)
`--forest`, `--leaf`, `--leaf-light`, `--cream`, `--ink`, `--card`, `--forest-dark`, `--water`, `--soil`

## TODO / Target Structure (not yet implemented)
- Route groups `(public)` / `(portal)` — existing pages not yet moved (do not move without notice)
- Sidebar + Topbar layout for portal
- `src/lib/auth.ts`, `normalize.ts`, `alerts.ts`, `advisory.ts`, `crop-rules.ts`
- `src/components/ui/*`, `src/components/forms/*`, `src/components/layout/*`
- `src/tests/*`
- `docker-compose.yml` (added)
- `docs/` (added)
- `scripts/simulate-sensors.ts` (added)
