# BHOOMI — Smart Irrigation & AI Farmer Support System (UI Presentation Guide)

BHOOMI is a responsive, mobile-first Progressive Web App (PWA) for smart irrigation management, live field & sensor monitoring, weather-aware ML irrigation prediction, time-slotted scheduling, multilingual farmer assistance (**English**, **हिन्दी**, **ಕನ್ನಡ**), multi-channel alerts, and downloadable field reports.

> This README documents **all features, screens, cards, charts, forms, and controls actually present in the BHOOMI UI**, organized for project presentation and live walkthroughs.

---

## 1) Global UI Features (Present Across Authenticated Screens)

Every authenticated page is wrapped in `AppShell` and protected by `SessionGuard`:

- **Navigation Sidebar (Desktop Collapsible / Mobile Drawer):**
  - **Main:** `Dashboard` (`/dashboard`), `Today's Schedule` (`/today-schedule`)
  - **Farm:** `Farms` (`/farms`), `Crop Information` (`/crop-information`)
  - **Monitoring:** `Field Monitoring` (`/field-monitoring`), `Sensor Management` (`/sensor-management`), `Sensor History` (`/sensor-history`), `Weather` (`/weather`), `Alerts & Push` (`/alerts`)
  - **Irrigation:** `Irrigation Prediction` (`/irrigation-prediction`)
  - **Account:** `Profile` (`/profile`), `Language Settings` (`/language-settings`)
  - **Footer Action:** `Logout` button
- **Mobile Bottom Navigation Bar (4 Quick Tabs):** `Home` (`/dashboard`), `Today` (`/today-schedule`), `Predict` (`/irrigation-prediction`), `Alerts` (`/alerts`)
- **Persistent Top Header Controls:**
  - **`GlobalFarmSelector`:** Dropdown selector to switch between all registered farms (syncs the active farm across pages) or quick-link to `Add Farm` when none exist.
  - **`LanguageSwitcher`:** Instant UI switching across **English**, **हिन्दी (Hindi)**, and **ಕನ್ನಡ (Kannada)**.
- **PWA Experience (`PwaManager`):**
  - Registers service worker (`/sw.js`) and Web App Manifest (`BHOOMI`, theme `#1b5e20`).
  - Displays an **"Install BHOOMI App"** prompt when installable, an offline indicator banner when disconnected, and a top-right live toast alert when push/in-app notifications arrive.
- **Bhoomi AI Assistant (`BhoomiAiChatbot`):**
  - Floating chat button on all authenticated pages (embedded with live prediction, weather, water availability, overdue alerts, and schedule context on `/irrigation-prediction`).
  - **Controls inside the chat drawer:** English / हिन्दी / ಕನ್ನಡ chat language selector, 5 one-tap suggested irrigation/schedule/weather questions, **Voice Input** microphone button (`SpeechRecognition`), **Listen / Stop** read-aloud TTS button on assistant replies (with active audio source badge), **Retry** on error, and **Clear Chat**.

---

## 2) Public & 3-Step Onboarding UI (`/`, `/login`, `/register`, `/farm-registration`, `/sensor-registration`)

| Route | Screen & UI Elements |
|---|---|
| `/` | **Public Landing Page:** Sticky top navbar (`SiteNav` with `LanguageSwitcher`, Login & Register buttons), Hero Image `Carousel`, `HomeSections` (**About BHOOMI**, **How It Works** 4-step cards, **Benefits** 6 feature cards, Bottom **Register / Login** CTA banner), and `SiteFooter`. |
| `/login` | **Farmer Sign In:** `LanguageSwitcher`, registration completion or inactivity-logout notice banners, mobile number & password inputs with password show/hide eye toggle, and validation feedback. |
| `/register` | **Farmer Registration (`1 / 3` Onboarding Step):** Name, Country Code selector (`+91`, `+1`, `+44`, `+971`) + Mobile Number, Password (8+ chars with show/hide toggle), Village, District, State, Preferred Language, and SMS irrigation alert consent checkbox. |
| `/farm-registration` | **Farm Setup (`2 / 3` Onboarding Step or Standalone Add/Update via `?new=1` / `?recordId=...`):** Farm Name, Location, Village, District, State, Farm Area + Area Unit (`Acres`, `Hectares`, `Cents`), Soil Type, Crop Name, Planting Date, and Growth Stage. |
| `/sensor-registration` | **Sensor Setup (`3 / 3` Onboarding Step or Standalone Add Sensors):** Dynamic repeatable sensor cards (Sensor Name, Sensor ID, Sensor Type, Associated Farm, Location, Installation Date, Status `active`/`inactive`, optional live Reading Value check), **Add Another** button, and onboarding **Skip & Go to Login** / **Finish & Go to Login** actions. |

---

## 3) Main Dashboard & Mobile Farmer Home

### `/dashboard` — Core Overview
- **Welcome Banner & 6 Overview Stat Cards:** Total Farms, Total Sensors, Active Sensors, Average Soil Moisture (%), Current Temperature (°C), and Humidity (%).
- **Overdue / Missed Irrigation Banner (shown when overdue sessions exist):** Session cards with crop/farm/date/time/litres, **Listen Alert** voice read-aloud button, quick **Mark Complete** button per session, and **Open Irrigation Management →** link.
- **Farm Overview Card:** Displays active farm's Farm Name, Crop, Soil Type, Location, Area, and Growth Stage.
- **Sensor Monitoring Card:** Latest Moisture, Temperature, Humidity, Last Reading timestamp, and up to 6 **Registered Sensors** with status pills (`active` / `inactive`).
- **Irrigation Overview Card:** Soil Moisture status, Water Requirement level, Recommendation panel with **Listen** voice button, and shortcut link to `/irrigation-prediction`.

### `/today-schedule` — Mobile-First Today's Schedule & Field Status
- **Quick Action Bar:** **Refresh**, **Alert Settings** (`/alerts`), and **Run Prediction & Schedule** (`/irrigation-prediction`).
- **Colour-Coded Field Status Cards:** Large tap-friendly cards per farm showing Soil Moisture (%), Ideal range, **Listen** audio read-aloud button, and status badge:
  - **Red:** `DRY — Water Now`
  - **Amber:** `EXCESS — Hold Water`
  - **Green:** `GOOD — Healthy`
  - **Neutral:** `NO SENSOR DATA`
- **Today's Watering Schedule Cards:** Icon-driven **Morning / Evening** session cards showing scheduled window, crop, irrigation method, flow rate, water volume (L), duration (min), status pill, and large **Done** / **Missed** action buttons (completed sessions automatically move to history with a completed-today counter badge).
- **Weekly Water Usage Trend (Recharts Bar Chart — `WaterUsageRecharts`):** Last 7 days comparing Completed (L), Planned (L), and Missed (L) along with 7-day totals.
- **Weekly Irrigation History Grid:** Recent 7-day session summary tiles with status icons.

---

## 4) Farm, Crop & Media Pages

| Route | Screen & UI Elements |
|---|---|
| `/farms` | **My Farms:** Registered records count, **Register / Add Farm Details** button (`/farm-registration?new=1`), and table of all saved farm/crop records (Farm, Location, Crop, Soil, Area, Planting Date, Growth Stage, and per-row **Update** button). |
| `/crop-information` | **Crop Information:** **Current Crop Details** summary card, **Crop History** table of all saved crops/plantings, and **Add / Update Crop** form (Farm Name, Crop Name, Planting Date, Growth Stage, Soil Type, Location). |
| `/farm-images` | **Farm Images** *(direct route)*: **Add Farm Image** upload form with preview/notes, **Your Farm Photos** gallery grid per farm, and image delete controls. |

---

## 5) Field Monitoring, Sensors, Weather & Water Requirement

| Route | Screen & UI Elements |
|---|---|
| `/field-monitoring` | **Field Monitoring:** 6 **Current Field Conditions** metric cards (Soil Moisture %, Soil Temperature °C, Air Temperature °C, Humidity %, Rainfall mm, Water Level %), Last Reading Time & 24h Readings counters, and **Recent Sensor Trend** chart (`TrendChart`). |
| `/sensor-management` | **Sensor Management:** Shortcuts to **Add / Register Sensors** (`/sensor-registration`) and **Sensor Data Input** (`/sensor-data-input`), plus table of registered and previously recorded sensors (`Sensor ID`, `Sensor Name`, `Type`, `Associated Farm`, `Location`, `Registration/First Seen`, `Status` badge, `Last Received Reading`, and `Readings` count). |
| `/sensor-data-input` | **Submit Sensor Reading:** Farm-scoped manual reading form (`Sensor ID`, Soil Moisture %, Soil Temp °C, Air Temp °C, Humidity %, Water Level %, Rainfall mm) with per-field validation messages. |
| `/sensor-history` | **Historical Sensor Readings:** **Export CSV** button, **Readings Summary** paginated table (`Previous` / `Next`), **Soil Moisture Trend** chart (`TrendChart`), **Sensor Metric Trends** chart with dropdown switcher (`Air temperature`, `Humidity`, `Rainfall`, `Soil moisture`), and 10-column **Detailed Readings** table. |
| `/weather` | **Weather Information:** Saved location & weather provider area header, **Refresh** button, Current Weather card (Temperature °C, feels-like, condition, Humidity %, Rainfall 1h, Wind Speed m/s, Pressure hPa), **Forecast Temperature Trend** & **Forecast Rainfall / Precipitation Chance** charts (`TrendChart`), and **Forecast Details** table. |
| `/water-requirement` | **Water Your Crop Needs** *(direct route)*: Crop water need breakdown (`ETc`), **Weather and Rain** summary cards, and **Information Needed** indicator when location/crop/stage data is incomplete. |

---

## 6) ML Irrigation Assessment & Scheduling

### `/irrigation-prediction` — Multi-Factor Irrigation Assessment Workspace
- **Header & Status Bar:** Displays **`ML Model Ready` / `ML Service Offline`** badge (with **Retry** button) and page language selector (`English`, `ಕನ್ನಡ`, `हिन्दी`).
- **Auto-Populated & Editable Input Sections:**
  1. **Farm & Crop Information:** Farm Name, Crop, Growth Stage, Soil Type, Field Area, Location.
  2. **Soil Conditions (11 Fields):** Soil Moisture (%), Soil Temperature (°C), Soil pH, Soil EC (dS/m), Nitrogen, Phosphorus, Potassium, Organic Matter (%), Soil Depth (cm), Field Capacity (%), Wilting Point (%).
  3. **Weather Conditions (7 Metrics + Refresh):** Air Temperature (°C), Humidity (%), Wind Speed (m/s), Rain Today (mm), Forecast Rain 24h (mm), Forecast Temp (°C), ET₀ (mm/day).
  4. **Last Irrigation Details:** `"I have not irrigated this farm yet"` toggle, Date, Start Time, Duration (min), Water Quantity Applied (L), Depth (mm), Method, Type, Status (`Completed` / `Skipped`), Notes, and **Save Last Irrigation / Update Existing Record** buttons (with `Saved` / `Demo Data` indicator badges).
  5. **Water Availability & Infrastructure:** Water Source selector (`Borewell`, `Open well`, `Pond`, `River`, `Canal`, `Rainwater harvesting`, `Storage tank`, `Other`), Available Water (L), Storage Capacity (L), Current Tank Level (L), Daily Water Supply (L), Irrigation System (`Drip`, `Sprinkler`, `Surface`, `Flood`, `Manual`, `Furrow`, `Basin`, `Other`), Efficiency (%), Application Rate (mm/h), Pump Capacity (HP), Flow Rate (L/min), Available Pumping Hours/Day, auto-calculated **Tank Availability (%)**, and **Save / Update Water Availability** buttons.
- **ML Assessment & Decision Support Outputs (`Analyze Irrigation Requirements`):**
  - **Assessment Result Card:** Decision headline, Priority pill, ML Confidence (%), timestamp & next check date, plus **ML Prediction (`LightGBM + Extra Trees`)** breakdown (Probability % & threshold, Regressor Amount mm, Estimated Volume L, and range warnings).
  - **Water Balance Summary:** Total Crop Water Need, Effective Rainfall, Available Soil Water, Net Irrigation Need, **Recommended vs Available vs Scheduled** cards, and **Water Deficit / Fully Covered** status banner.
  - **Assessment Factors Grid:** Colour-coded factor cards (`red` / `amber` / `green`) with metric values and agronomic explanations.
  - **Detailed Irrigation Explanation + `SarvamTranslateBar`:** Structured cards (Why Decision, Soil Condition, Crop Requirement, Weather & Rain Note, Available Water, Recommended Quantity & Deficit, Next Steps checklist) with one-click **Translate to हिन्दी / ಕನ್ನಡ** and **Read Summary Aloud / Listen in Selected Language** voice playback.
- **Smart Scheduling, Rain Adjustment & Tracking (`Generate Irrigation Schedule`):**
  - **Rain-Aware Irrigation Adjustment Banner:** Displays forecast rain (mm) and **Postpone / Reduce / Maintain** guidance.
  - **Overdue / Missed Irrigation Alert Banner:** Lists missed sessions with **Reschedule Now** and **Mark Completed** buttons.
  - **24-Hour Watering Plan Chart (`WateringPlanChart`):** Interactive hoverable SVG bar chart across 00:00–24:00 showing session timing and litres, plus Sessions/day, Total Water, Total Duration, and Usable Water tiles.
  - **Daily Irrigation Summary & Completion Breakdown:** 6 daily metrics + Pending / Completed / Missed / Rescheduled / Completion Rate counters.
  - **Smart Irrigation Timetable:** Session-by-session table (Date, Morning/Evening badge, Time Window, Duration, Litres/mm, Method, Status pill, Reason, and **Complete / Missed / Reschedule** action buttons).
  - **Irrigation Performance Summary (30 Days)** & **Irrigation History** table (categorizing Actual, System Planned, Completed, Demo, and Skipped/Missed records).
  - **Missed / Reschedule Modal:** Missed reason selector (`Water unavailable`, `Equipment / pump problem`, `Rain / Weather`, `No time / Labor unavailable`, `Other`), contextual recovery guidance steps, and new Date/Time rescheduler.
- **Embedded `BhoomiAiChatbot`:** Connected to all live inputs, ML result, water balance, weather, overdue sessions, and generated timetable on the page.

### Additional Prediction & Schedule Routes *(Direct Routes)*
| Route | Screen & UI Elements |
|---|---|
| `/irrigation-recommendations` | **Recommendations:** Side-by-side comparison of **Rule-Based Agronomic Advice** (moisture/weather rules) and **ML Model Prediction** decision-support context. |
| `/irrigation-schedule` | **Irrigation Schedule Manager:** **Calendar View**, **Weekly Schedule**, and **List** view tabs; status filters (`All`, `Suggested`, `Scheduled`, `Confirmed`, `Completed`, `Cancelled`, `Skipped`); Upcoming/Completed/Missed KPI cards; **+ Add Irrigation Event** / Edit modal; and Edit, Mark Completed, Cannot Irrigate, and Delete row actions. |
| `/prediction-history` | **Irrigation Prediction History:** Search, Status (`All`, `Irrigation needed`, `No irrigation`), and Date Range filters; **Export CSV** button; paginated predictions table; and expandable **Prediction Detail** viewer. |

---

## 7) Alerts, Notifications & Field Reports (`/alerts`)

- **Header & Active Farm Pill:** Shows currently selected farm, crop, and location.
- **Unified Field Report (`FieldReportActions`):** Time window selector (`Last 7 days`, `Last 14 days`, `Last 30 days`) with **Download PDF** and **Download CSV** buttons bundling soil moisture, sensor trends, weather forecast, ML prediction, irrigation schedule, water summary, and alerts.
- **Notification Channel Status Cards (3 Cards):**
  1. **Web Push** (`Working` / `Not Configured` / `Failed` + active device count)
  2. **Telegram Bot** (`@BhoomiFarmAlertsBot`, connection & delivery badge)
  3. **Email** (`Connected` / `Not Configured` / `Failed` + active server provider label)
- **Active Field Alerts Section:** **Evaluate Latest Field Data** button, **View Resolved Alerts** toggle, duplicate-suppression timestamps, severity-coded alert cards (`Low Soil Moisture`, `Excess Soil Moisture`, `Heat Stress`, `Rain Forecast Delay`, `ML Irrigation Prediction`, `Low Water Availability`, `Sensor Failure`), sensor/ML metric badges, and per-alert **Mark Resolved** button.
- **Farmer Contact Settings (Telegram Account Connection):** Shows `@BhoomiFarmAlertsBot` & linked chat details, **Connect Telegram**, **Open Telegram Bot**, **Check Connection** buttons, and Telegram irrigation alert opt-in checkbox.
- **Alert Thresholds & Rules (Collapsible):** Configure Low Soil Moisture (%), High Soil Moisture (%), Heat Threshold (°C), Rain Delay Threshold (mm), Min ML Confidence (%), and Sensor Stale / Offline Limit (hrs) + **Save Settings**.
- **Delivery Channel Settings:**
  - **Web Push:** Enable toggle, browser subscription status, **Enable Push Notifications** / **Resubscribe** / **Disable Browser Push** buttons.
  - **Telegram Bot:** Enable toggle, connect/check/disconnect buttons, and step-by-step linking helper banner.
  - **Email (Supervisor):** Enable toggle, recipient email input (`supervisor_email`), and server provider status message (`Not Configured` or active provider info).
- **Test Notifications:** Displays linked Telegram recipient info, **Send Test Push**, **Send Test Telegram**, and **Send Test Email** buttons with an inline **Confirm & Send** step (including inline recipient email entry for test emails and In-App Web Alert note if Push API is unavailable).
- **Recent Delivery History:** Channel filter pills (`ALL`, `PUSH`, `TELEGRAM`, `EMAIL`), status filter (`All Statuses`, `Success`, `Failed`), **Refresh** button, initial latest-5 view with **View All History** toggle, inline failure explanations, and expandable rows revealing full message, HTTP status, Telegram Message ID, and sanitized provider response.

---

## 8) Account, Language & Dataset Pages

| Route | Screen & UI Elements |
|---|---|
| `/profile` | **Profile:** **Farmer Details** card (Name, Mobile Number, Village, District, State, Address, Preferred Language). |
| `/language-settings` | **Language Settings:** Preferred language chooser (**English**, **ಕನ್ನಡ (Kannada)**, **हिन्दी (Hindi)**) using `LanguageSwitcher`, saved locally across the app. |
| `/dataset-management` *(+ `/ml-model` redirect)* | **Dataset Status & Preview** *(direct route)*: Displays imported dataset cards (`ml_datasets` status, synthetic/real tag, record & feature counts, train/validation/test split, usable BHOOMI sensor reading count), **Prepared Dataset Preview** table (first 20 rows), and **Download CSV** button. |

---

## 9) Suggested Presentation Walkthrough Order

1. **Public Intro & Onboarding:** `/` Landing Carousel & Benefits → `/register` (`1/3`) → `/farm-registration` (`2/3`) → `/sensor-registration` (`3/3`) → `/login`
2. **Farmer Overview & Mobile View:** `/dashboard` (multi-farm KPIs + Voice Alert) → Switch active farm in header `GlobalFarmSelector` → Switch language in `LanguageSwitcher` → `/today-schedule` (Red/Amber/Green field cards, `Done`/`Missed`, Recharts 7-day bar chart, Listen TTS)
3. **Monitoring & Weather:** `/field-monitoring` → `/sensor-data-input` → `/sensor-history` (Trend charts + CSV Export) → `/weather` (Live conditions + Forecast charts)
4. **Core AI & ML Decision Engine:** `/irrigation-prediction` (11 Soil + 7 Weather + Last Irrigation + Tank/Pump Availability → **Analyze Irrigation Requirements** → Water Balance & Assessment Factors → **Translate & Read Aloud** → **Generate Irrigation Schedule** → 24h SVG Chart & Smart Timetable → Open **Bhoomi AI Chatbot** for voice/text Q&A)
5. **Alerts & Reporting:** `/alerts` (Evaluate Latest Field Data → Active Alert Cards → Telegram/Web Push/Email channel status & Test Notification → Delivery History → **Download PDF / CSV Field Report**) → `/profile` (Farmer Details)
