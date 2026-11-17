# Bhoomi ML Service (FastAPI)

Separate Python service that loads the existing Bhoomi irrigation model (`ml-model/bhoomi_irrigation_model.pkl`) and exposes prediction APIs used by the Next.js app.

## Model
- File: `../ml-model/bhoomi_irrigation_model.pkl`
- Bundle: `{'model','model_name','feature_columns','target_column','label_rule','version'}`
- Features (17): `soil_temperature_0-7cm, soil_temperature_7-18cm, ec, ph, weather_temp, weather_humidity, weather_rain, weather_pressure, weather_wind_speed, weather_radiation, water_vol_past_4h, hour, month, day_of_year, zone_id_Zone 1, zone_id_Zone 2, zone_id_Zone 4`
- Label rule (provisional): `soil_moisture <= 30` → **not scientifically validated**.

## Setup & run (local)
From project root:

```bash
cd ml-service
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

Service: http://127.0.0.1:8000

Optional env:
- `BHOOMI_MODEL_PATH` – override path to `.pkl` (default: `../ml-model/bhoomi_irrigation_model.pkl`)

## APIs
- `GET /health` – health check + model load status
- `GET /model-info` – model metadata/features/label info (notes provisional label)
- `POST /predict` – body: JSON with model feature fields (missing allowed; imputed by pipeline). Returns `irrigation_needed`, `prediction_label`, `confidence`, `probabilities`, missing features, and provisional-label note.

Example:
```bash
curl -X POST http://127.0.0.1:8000/predict -H 'Content-Type: application/json' -d '{
  "soil_temperature_0-7cm": 26,
  "weather_temp": 29,
  "weather_humidity": 60,
  "weather_rain": 0,
  "weather_pressure": 1012,
  "weather_wind_speed": 2.1,
  "hour": 9, "month": 11, "day_of_year": 321,
  "zone_id_Zone 1": 1, "zone_id_Zone 2": 0, "zone_id_Zone 4": 0
}'
```
