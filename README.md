# BHOOMI (Frontend Demo)

AI-Powered Smart Irrigation System for Predictive Water Management and Crop Optimization — **frontend demonstration** (Infosys internship). No real backend auth, no live sensor connectivity, no AI predictions.

## Stack
- Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, `lucide-react`
- Demo data: browser `localStorage` (no passwords stored)

## Routes
- `/` public homepage (auto agricultural image carousel, sections)
- `/login` farmer login (demo)
- `/register` → `/farm-registration` → `/sensor-registration` (auto demo session) → `/dashboard`
- `/dashboard` requires demo session (redirects to `/login`)

## Languages
Malayalam (default), English, Hindi — switcher on all pages; selection remembered. Structure ready for Kannada (`src/translations`, `Lang` type).

## Run
```bash
cd /Users/suryatp/Desktop/BHOOMI
npm install
npm run dev
# open http://localhost:3000
```

## Build check
```bash
npm run build
```

## Notes
- Hero/about images are real royalty-free photos downloaded to `public/images/` (Unsplash).
- “Forgot password”, sensor connectivity, weather, MQTT/REST, FastAPI/PostgreSQL, Random Forest/LSTM, Sarvam AI are **not implemented** — UI explains demo/future integration.
