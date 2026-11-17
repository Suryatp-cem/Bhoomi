from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Dict, Optional

import joblib
import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field

BASE_DIR = Path(__file__).resolve().parent
MODEL_PATH = Path(os.getenv("BHOOMI_MODEL_PATH", str(BASE_DIR.parent / "ml-model" / "bhoomi_irrigation_model.pkl")))

app = FastAPI(title="Bhoomi ML Service", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

MODEL_BUNDLE: Dict[str, Any] | None = None
LOAD_ERROR: Optional[str] = None


def load_model_bundle() -> Dict[str, Any]:
    global MODEL_BUNDLE, LOAD_ERROR
    if MODEL_BUNDLE is not None:
        return MODEL_BUNDLE
    try:
        bundle = joblib.load(MODEL_PATH)
        if not isinstance(bundle, dict) or "model" not in bundle or "feature_columns" not in bundle:
            raise ValueError("Invalid model bundle format: expected dict with 'model' and 'feature_columns'.")
        MODEL_BUNDLE = bundle
        LOAD_ERROR = None
        return bundle
    except Exception as e:  # noqa: BLE001
        LOAD_ERROR = str(e)
        raise


class PredictRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    soil_temperature_0_7cm: Optional[float] = Field(None, alias="soil_temperature_0-7cm")
    soil_temperature_7_18cm: Optional[float] = Field(None, alias="soil_temperature_7-18cm")
    ec: Optional[float] = None
    ph: Optional[float] = None
    weather_temp: Optional[float] = None
    weather_humidity: Optional[float] = None
    weather_rain: Optional[float] = None
    weather_pressure: Optional[float] = None
    weather_wind_speed: Optional[float] = None
    weather_radiation: Optional[float] = None
    water_vol_past_4h: Optional[float] = None
    hour: Optional[int] = Field(None, ge=0, le=23)
    month: Optional[int] = Field(None, ge=1, le=12)
    day_of_year: Optional[int] = Field(None, ge=1, le=366)
    zone_id_Zone_1: Optional[int] = Field(None, alias="zone_id_Zone 1", ge=0, le=1)
    zone_id_Zone_2: Optional[int] = Field(None, alias="zone_id_Zone 2", ge=0, le=1)
    zone_id_Zone_4: Optional[int] = Field(None, alias="zone_id_Zone 4", ge=0, le=1)


@app.on_event("startup")
def _startup() -> None:
    try:
        load_model_bundle()
    except Exception:
        # Health/model-info will report the load error; keep service up.
        pass


@app.get("/health")
def health() -> Dict[str, Any]:
    loaded = MODEL_BUNDLE is not None
    err = LOAD_ERROR
    if not loaded and err is None:
        try:
            load_model_bundle()
            loaded = True
        except Exception as e:  # noqa: BLE001
            err = str(e)
    return {
        "ok": loaded,
        "status": "healthy" if loaded else "degraded",
        "model_path": str(MODEL_PATH),
        "model_loaded": loaded,
        "error": err,
    }


@app.get("/model-info")
def model_info() -> Dict[str, Any]:
    try:
        bundle = load_model_bundle()
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=f"Model not available: {e}")
    model = bundle.get("model")
    features = bundle.get("feature_columns", [])
    classes = None
    try:
        est = model
        if hasattr(model, "named_steps") and model.named_steps:
            est = list(model.named_steps.values())[-1]
        classes = getattr(est, "classes_", None)
        if classes is not None:
            classes = [int(c) if isinstance(c, (int, np.integer)) else c for c in list(classes)]
    except Exception:
        classes = None
    return {
        "ok": True,
        "model_name": bundle.get("model_name"),
        "version": bundle.get("version"),
        "feature_columns": features,
        "target_column": bundle.get("target_column"),
        "label_rule": bundle.get("label_rule"),
        "provisional_label": True,
        "note": "Model trained with a provisional label rule (not scientifically validated). Use as decision support only.",
        "classes": classes,
        "supports_predict_proba": bool(hasattr(model, "predict_proba")),
        "model_type": type(model).__name__,
    }


@app.post("/predict")
def predict(payload: PredictRequest) -> Dict[str, Any]:
    try:
        bundle = load_model_bundle()
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=f"Model not available: {e}")

    model = bundle.get("model")
    features = list(bundle.get("feature_columns", []))
    if not features:
        raise HTTPException(status_code=500, detail="Model feature_columns missing.")

    data = payload.model_dump(by_alias=True)
    row = []
    provided = {}
    missing = []
    for f in features:
        v = data.get(f, None)
        provided[f] = v
        if v is None:
            missing.append(f)
            row.append(np.nan)
        else:
            try:
                row.append(float(v))
            except Exception:
                raise HTTPException(status_code=422, detail=f"Invalid value for feature '{f}'.")

    # If every feature is missing, refuse to make a fabricated/meaningless prediction.
    if len(missing) == len(features):
        raise HTTPException(status_code=422, detail="No model input features provided.")

    import pandas as pd  # lazy import

    X = pd.DataFrame([row], columns=features)
    try:
        pred = model.predict(X)[0]
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=f"Prediction failed: {e}")

    confidence = None
    probabilities = None
    try:
        if hasattr(model, "predict_proba"):
            proba = model.predict_proba(X)[0]
            est = model
            if hasattr(model, "named_steps") and model.named_steps:
                est = list(model.named_steps.values())[-1]
            classes = list(getattr(est, "classes_", range(len(proba))))
            probabilities = {str(int(c) if isinstance(c, (int, np.integer)) else c): float(p) for c, p in zip(classes, proba)}
            confidence = float(max(proba))
    except Exception:
        probabilities = None
        confidence = None

    pred_int = int(pred) if isinstance(pred, (int, np.integer, float, np.floating)) else pred
    irrigation_needed = bool(pred_int == 1)
    return {
        "ok": True,
        "prediction": pred_int,
        "irrigation_needed": irrigation_needed,
        "prediction_label": "Irrigation needed" if irrigation_needed else "Irrigation not needed",
        "confidence": confidence,
        "probabilities": probabilities,
        "features_used": provided,
        "missing_features": missing,
        "provisional_label": True,
        "label_rule": bundle.get("label_rule"),
        "note": "Prediction uses a model trained with a provisional label (not scientifically validated). Missing features may be imputed by the model pipeline.",
    }
