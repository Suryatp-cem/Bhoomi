from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Dict, Optional

import joblib
import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field

from model_registry import list_model_versions

BASE_DIR = Path(__file__).resolve().parent
MODEL_PATH = Path(os.getenv("BHOOMI_MODEL_PATH", str(BASE_DIR.parent / "ml-model" / "bhoomi_irrigation_model.pkl")))
# New provisional classifier and experimental regressor from bhoomi_model_output.zip
CLASSIFIER_V2_PATH = Path(os.getenv("BHOOMI_CLASSIFIER_V2_PATH", str(BASE_DIR.parent / "ml-model" / "bhoomi_irrigation_classifier_provisional.pkl")))
REGRESSOR_V2_PATH = Path(os.getenv("BHOOMI_REGRESSOR_V2_PATH", str(BASE_DIR.parent / "ml-model" / "bhoomi_future_moisture_regressor.pkl")))
CLASSIFIER_V2_META_PATH = Path(os.getenv("BHOOMI_CLASSIFIER_V2_META_PATH", str(BASE_DIR.parent / "ml-model" / "model_metadata.json")))

# Newly trained LightGBM classifier + Extra Trees regressor bundle (single joblib).
# Trained externally (Google Colab); loaded as-is, never retrained or substituted.
IRRIGATION_MODEL_PATH = Path(os.getenv("BHOOMI_IRRIGATION_MODEL_PATH", str(BASE_DIR / "models" / "bhoomi_irrigation_model.joblib")))

# v2 candidate inference (opt-in, does not affect v1).
try:  # noqa: E402
    from v2_inference import get_inference, V2_ENABLED  # type: ignore
except Exception:  # noqa: BLE001
    get_inference = None  # type: ignore
    V2_ENABLED = False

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

# New v2 models (provisional classifier + experimental regressor)
CLASSIFIER_V2_BUNDLE: Dict[str, Any] | None = None
CLASSIFIER_V2_LOAD_ERROR: Optional[str] = None
REGRESSOR_V2_BUNDLE: Dict[str, Any] | None = None
REGRESSOR_V2_LOAD_ERROR: Optional[str] = None
CLASSIFIER_V2_META: Dict[str, Any] | None = None

# Newly trained irrigation bundle (classifier + regressor + metadata)
IRRIGATION_BUNDLE: Dict[str, Any] | None = None
IRRIGATION_LOAD_ERROR: Optional[str] = None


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


def load_classifier_v2() -> Any:
    """Load the new provisional classifier (Logistic Regression, 12 features).

    The bundle is a sklearn Pipeline directly (not wrapped in a dict).
    """
    global CLASSIFIER_V2_BUNDLE, CLASSIFIER_V2_LOAD_ERROR
    if CLASSIFIER_V2_BUNDLE is not None:
        return CLASSIFIER_V2_BUNDLE
    try:
        bundle = joblib.load(CLASSIFIER_V2_PATH)
        # The bundle is expected to be a sklearn Pipeline with preprocessing
        # (ColumnTransformer) and a classifier step.
        if not hasattr(bundle, "predict") or not hasattr(bundle, "predict_proba"):
            raise ValueError("Invalid classifier v2 bundle: expected a sklearn Pipeline with predict/predict_proba.")
        CLASSIFIER_V2_BUNDLE = bundle
        CLASSIFIER_V2_LOAD_ERROR = None
        return bundle
    except Exception as e:  # noqa: BLE001
        CLASSIFIER_V2_LOAD_ERROR = str(e)
        raise


def load_regressor_v2() -> Any:
    """Load the new experimental regressor (XGBoost, 12 features).

    The bundle is a sklearn Pipeline directly (not wrapped in a dict).
    """
    global REGRESSOR_V2_BUNDLE, REGRESSOR_V2_LOAD_ERROR
    if REGRESSOR_V2_BUNDLE is not None:
        return REGRESSOR_V2_BUNDLE
    try:
        bundle = joblib.load(REGRESSOR_V2_PATH)
        if not hasattr(bundle, "predict"):
            raise ValueError("Invalid regressor v2 bundle: expected a sklearn Pipeline with predict.")
        REGRESSOR_V2_BUNDLE = bundle
        REGRESSOR_V2_LOAD_ERROR = None
        return bundle
    except Exception as e:  # noqa: BLE001
        REGRESSOR_V2_LOAD_ERROR = str(e)
        raise


def load_classifier_v2_meta() -> Dict[str, Any]:
    """Load model_metadata.json for the new v2 models."""
    global CLASSIFIER_V2_META
    if CLASSIFIER_V2_META is not None:
        return CLASSIFIER_V2_META
    try:
        import json
        with open(CLASSIFIER_V2_META_PATH, "r") as f:
            CLASSIFIER_V2_META = json.load(f)
        return CLASSIFIER_V2_META
    except Exception as e:  # noqa: BLE001
        CLASSIFIER_V2_META = {}
        return CLASSIFIER_V2_META


def load_irrigation_bundle() -> Dict[str, Any]:
    """Load the newly trained LightGBM + Extra Trees irrigation bundle.

    The bundle is a dict containing 'classifier', 'regressor', 'threshold',
    'numeric_features', 'categorical_features', 'feature_columns' and
    'observed_ranges'. Loaded once and cached. Never retrained or substituted.
    """
    global IRRIGATION_BUNDLE, IRRIGATION_LOAD_ERROR
    if IRRIGATION_BUNDLE is not None:
        return IRRIGATION_BUNDLE
    try:
        bundle = joblib.load(IRRIGATION_MODEL_PATH)
        if not isinstance(bundle, dict) or "classifier" not in bundle or "regressor" not in bundle:
            raise ValueError(
                "Invalid irrigation model bundle: expected dict with 'classifier' and 'regressor'."
            )
        if not hasattr(bundle["classifier"], "predict_proba"):
            raise ValueError("Irrigation bundle classifier has no predict_proba().")
        if not hasattr(bundle["regressor"], "predict"):
            raise ValueError("Irrigation bundle regressor has no predict().")
        IRRIGATION_BUNDLE = bundle
        IRRIGATION_LOAD_ERROR = None
        return bundle
    except Exception as e:  # noqa: BLE001
        IRRIGATION_LOAD_ERROR = str(e)
        raise



# New v2 model feature list (must match the model's training features exactly)
CLASSIFIER_V2_FEATURES = [
    "zone_id",
    "soil_moisture",
    "soil_temperature_0-7cm",
    "soil_temperature_7-18cm",
    "ec",
    "ph",
    "weather_temp",
    "weather_humidity",
    "weather_rain",
    "weather_pressure",
    "weather_wind_speed",
    "weather_radiation",
]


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
    try:
        load_irrigation_bundle()
    except Exception:
        # Reported via /health; keep service up.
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

    # Check new v2 models (lazy load attempted, errors reported but not fatal)
    classifier_v2_loaded = CLASSIFIER_V2_BUNDLE is not None
    classifier_v2_err = CLASSIFIER_V2_LOAD_ERROR
    if not classifier_v2_loaded and classifier_v2_err is None:
        try:
            load_classifier_v2()
            classifier_v2_loaded = True
        except Exception as e:  # noqa: BLE001
            classifier_v2_err = str(e)

    regressor_v2_loaded = REGRESSOR_V2_BUNDLE is not None
    regressor_v2_err = REGRESSOR_V2_LOAD_ERROR
    if not regressor_v2_loaded and regressor_v2_err is None:
        try:
            load_regressor_v2()
            regressor_v2_loaded = True
        except Exception as e:  # noqa: BLE001
            regressor_v2_err = str(e)

    # Newly trained irrigation bundle (LightGBM + Extra Trees)
    irrigation_loaded = IRRIGATION_BUNDLE is not None
    irrigation_err = IRRIGATION_LOAD_ERROR
    if not irrigation_loaded and irrigation_err is None:
        try:
            load_irrigation_bundle()
            irrigation_loaded = True
        except Exception as e:  # noqa: BLE001
            irrigation_err = str(e)

    return {
        "ok": loaded,
        "status": "healthy" if loaded else "degraded",
        "model_path": str(MODEL_PATH),
        "model_loaded": loaded,
        "error": err,
        "irrigation_model": {
            "loaded": irrigation_loaded,
            "path": str(IRRIGATION_MODEL_PATH),
            "error": irrigation_err,
        },
        "v2_models": {
            "classifier": {
                "loaded": classifier_v2_loaded,
                "path": str(CLASSIFIER_V2_PATH),
                "error": classifier_v2_err,
                "provisional": True,
            },
            "regressor": {
                "loaded": regressor_v2_loaded,
                "path": str(REGRESSOR_V2_PATH),
                "error": regressor_v2_err,
                "experimental": True,
            },
        },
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
        "note": "This is a provisional estimate (not scientifically validated). The model’s training label was derived using soil_moisture <= 30, which is not independently verified agronomic ground truth. Use as decision support only.",
        "classes": classes,
        "supports_predict_proba": bool(hasattr(model, "predict_proba")),
        "model_type": type(model).__name__,
    }


@app.get("/model-versions")
def model_versions() -> Dict[str, Any]:
    return list_model_versions()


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
        "note": "This is a provisional estimate (not scientifically validated). The model’s training label was derived using soil_moisture <= 30, which is not independently verified agronomic ground truth. Missing inputs may be handled internally.",
    }


# ════════════════════════════════════════════════════════════════════════
# New v2 endpoints — provisional classifier + experimental regressor
# These are separate from /predict (v1 Random Forest) and do not modify it.
# ════════════════════════════════════════════════════════════════════════

class ClassifierV2Request(BaseModel):
    model_config = ConfigDict(extra="forbid")

    zone_id: Optional[str] = None
    soil_moisture: Optional[float] = Field(None, ge=0, le=100)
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


@app.post("/predict-v2")
def predict_v2(payload: ClassifierV2Request) -> Dict[str, Any]:
    """Provisional irrigation classifier (Logistic Regression, 12 features).

    Returns irrigation_needed classification with probabilities. Marked
    PROVISIONAL — training labels may be threshold-derived (soil_moisture <= 30).
    Not a scientifically validated irrigation decision.
    """
    try:
        model = load_classifier_v2()
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=f"Classifier v2 not available: {e}")

    features = list(CLASSIFIER_V2_FEATURES)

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
            # zone_id is a categorical string; keep as-is for the pipeline's ColumnTransformer
            if f == "zone_id":
                row.append(str(v))
            else:
                try:
                    row.append(float(v))
                except Exception:
                    raise HTTPException(status_code=422, detail=f"Invalid value for feature '{f}'.")

    if len(missing) == len(features):
        raise HTTPException(status_code=422, detail="No model input features provided.")

    import pandas as pd  # lazy import

    X = pd.DataFrame([row], columns=features)
    try:
        pred = model.predict(X)[0]
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=f"Classifier v2 prediction failed: {e}")

    probabilities = None
    confidence = None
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

    meta = load_classifier_v2_meta()
    class_info = meta.get("classification_model", {})

    return {
        "ok": True,
        "model": "bhoomi_irrigation_classifier_provisional",
        "model_type": "Logistic Regression",
        "version": class_info.get("version", "provisional"),
        "target": class_info.get("target", "irrigation_needed"),
        "prediction": pred_int,
        "irrigation_needed": irrigation_needed,
        "prediction_label": "Irrigation needed" if irrigation_needed else "Irrigation not needed",
        "confidence": confidence,
        "probabilities": probabilities,
        "features_used": provided,
        "missing_features": missing,
        "provisional": True,
        "provisional_reason": class_info.get("status", "PROVISIONAL – target labels may be threshold-derived"),
        "note": (
            "This is a PROVISIONAL estimate (not scientifically validated). "
            "The classifier’s training labels may have been generated using a soil-moisture threshold. "
            "Do not present this output as a validated irrigation decision. Use as decision support only."
        ),
    }


class RegressorV2Request(BaseModel):
    model_config = ConfigDict(extra="forbid")

    zone_id: Optional[str] = None
    soil_moisture: Optional[float] = Field(None, ge=0, le=100)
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




@app.post("/predict-v2-regressor")
def predict_v2_regressor(payload: RegressorV2Request) -> Dict[str, Any]:
    """Experimental soil-moisture +24h regressor (XGBoost, 12 features).

    Returns predicted soil moisture 24 hours ahead. Marked EXPERIMENTAL —
    not a validated irrigation recommendation.
    """
    try:
        model = load_regressor_v2()
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=f"Regressor v2 not available: {e}")

    features = list(CLASSIFIER_V2_FEATURES)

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
            # zone_id is a categorical string; keep as-is for the pipeline's ColumnTransformer
            if f == "zone_id":
                row.append(str(v))
            else:
                try:
                    row.append(float(v))
                except Exception:
                    raise HTTPException(status_code=422, detail=f"Invalid value for feature '{f}'.")

    if len(missing) == len(features):
        raise HTTPException(status_code=422, detail="No model input features provided.")

    import pandas as pd  # lazy import

    X = pd.DataFrame([row], columns=features)
    try:
        pred = model.predict(X)[0]
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=f"Regressor v2 prediction failed: {e}")

    try:
        pred_float = float(pred)
    except Exception:
        pred_float = None

    return {
        "ok": True,
        "prediction": pred_float,
        "prediction_label": (
            f"Predicted soil moisture +24h: {pred_float:.2f}%"
            if pred_float is not None else "—"
        ),
        "experimental": True,
        "note": (
            "This is an EXPERIMENTAL estimate (not scientifically validated). "
            "The model predicts soil moisture 24 hours ahead; results should not "
            "be used as a standalone irrigation decision. Use as decision support only."
        ),
        "features_used": provided,
        "missing_features": missing,
    }


# ── Agronomic decision module (FAO-56 water balance) ──────────────────────
# Imported separately; existing /predict and Random Forest v1 behavior unchanged.
try:
    from agronomic_decision import (  # type: ignore
        AgronomicResult,
        SourcedValue as AgronomicSourcedValue,
        compute_agronomic_decision,
        build_result_dict,
        effective_rainfall_precipitation_pe,
    )
    AGRONOMIC_MODULE_AVAILABLE = True
except Exception:  # noqa: BLE001
    AGRONOMIC_MODULE_AVAILABLE = False

# Configured KC table (ported from src/lib/waterRequirementParams.ts).
# Reference/provisional values only; not site-validated. Entries not present
# here simply make Kc unavailable -> insufficient_data.
AGRONOMIC_KC_TABLE: list[dict] = [
    {"crop": "rice", "stage": "newly", "kc": {"value": 1.05, "source": "FAO-56 Table 12 (rice, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate mapping of initial stage to 'newly'; puddled/flooded rice varies."}},
    {"crop": "rice", "stage": "growing", "kc": {"value": 1.20, "source": "FAO-56 Table 12 (rice, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate mapping of mid-season/development to 'growing'."}},
    {"crop": "rice", "stage": "flowering", "kc": {"value": 1.20, "source": "FAO-56 Table 12 (rice, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate mapping near mid-season to 'flowering'."}},
    {"crop": "rice", "stage": "fruiting", "kc": {"value": 1.10, "source": "FAO-56 Table 12 (rice, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate mapping of late-season decline to 'fruiting'."}},
    {"crop": "rice", "stage": "harvest", "kc": {"value": 0.90, "source": "FAO-56 Table 12 (rice, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate end-season; pre-harvest drainage practices vary."}},
    {"crop": "banana", "stage": "newly", "kc": {"value": 0.50, "source": "FAO-56 Table 12 (banana, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate initial/establishment stage."}},
    {"crop": "banana", "stage": "growing", "kc": {"value": 0.85, "source": "FAO-56 Table 12 (banana, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate development stage."}},
    {"crop": "banana", "stage": "flowering", "kc": {"value": 1.10, "source": "FAO-56 Table 12 (banana, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate mid-season."}},
    {"crop": "banana", "stage": "fruiting", "kc": {"value": 1.05, "source": "FAO-56 Table 12 (banana, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate late-season."}},
    {"crop": "banana", "stage": "harvest", "kc": {"value": 1.00, "source": "FAO-56 Table 12 (banana, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate end-season."}},
    {"crop": "coconut", "stage": "newly", "kc": {"value": 0.75, "source": "FAO-56 Table 12 (coconut/palms, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate for young/establishing palms; FAO-56 gives limited stage detail."}},
    {"crop": "coconut", "stage": "growing", "kc": {"value": 0.95, "source": "FAO-56 Table 12 (coconut/palms, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate for developing palms."}},
    {"crop": "coconut", "stage": "flowering", "kc": {"value": 1.00, "source": "FAO-56 Table 12 (coconut/palms, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate mature canopy."}},
    {"crop": "coconut", "stage": "fruiting", "kc": {"value": 1.00, "source": "FAO-56 Table 12 (coconut/palms, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate mature canopy."}},
    {"crop": "coconut", "stage": "harvest", "kc": {"value": 1.00, "source": "FAO-56 Table 12 (coconut/palms, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate mature canopy."}},
    {"crop": "wheat", "stage": "newly", "kc": {"value": 0.40, "source": "FAO-56 Table 12 (small grains/wheat, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate initial stage."}},
    {"crop": "wheat", "stage": "growing", "kc": {"value": 0.80, "source": "FAO-56 Table 12 (small grains/wheat, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate development stage."}},
    {"crop": "wheat", "stage": "flowering", "kc": {"value": 1.15, "source": "FAO-56 Table 12 (small grains/wheat, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate mid-season/heading."}},
    {"crop": "wheat", "stage": "fruiting", "kc": {"value": 0.80, "source": "FAO-56 Table 12 (small grains/wheat, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate late-season/grain fill."}},
    {"crop": "wheat", "stage": "harvest", "kc": {"value": 0.35, "source": "FAO-56 Table 12 (small grains/wheat, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate end-season/ripening."}},
    {"crop": "maize", "stage": "newly", "kc": {"value": 0.30, "source": "FAO-56 Table 12 (maize, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate initial stage."}},
    {"crop": "maize", "stage": "growing", "kc": {"value": 0.80, "source": "FAO-56 Table 12 (maize, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate development stage."}},
    {"crop": "maize", "stage": "flowering", "kc": {"value": 1.20, "source": "FAO-56 Table 12 (maize, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate mid-season/tasseling."}},
    {"crop": "maize", "stage": "fruiting", "kc": {"value": 0.90, "source": "FAO-56 Table 12 (maize, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate late-season/grain fill."}},
    {"crop": "maize", "stage": "harvest", "kc": {"value": 0.50, "source": "FAO-56 Table 12 (maize, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate end-season."}},
    {"crop": "vegetables", "stage": "newly", "kc": {"value": 0.60, "source": "FAO-56 Table 12 (vegetables, indicative average)", "validation_status": "reference_unvalidated", "notes": "Generic vegetable reference; actual Kc varies widely by crop/species."}},
    {"crop": "vegetables", "stage": "growing", "kc": {"value": 0.85, "source": "FAO-56 Table 12 (vegetables, indicative average)", "validation_status": "reference_unvalidated", "notes": "Generic vegetable reference; actual Kc varies widely by crop/species."}},
    {"crop": "vegetables", "stage": "flowering", "kc": {"value": 1.05, "source": "FAO-56 Table 12 (vegetables, indicative average)", "validation_status": "reference_unvalidated", "notes": "Generic vegetable reference; actual Kc varies widely by crop/species."}},
    {"crop": "vegetables", "stage": "fruiting", "kc": {"value": 0.95, "source": "FAO-56 Table 12 (vegetables, indicative average)", "validation_status": "reference_unvalidated", "notes": "Generic vegetable reference; actual Kc varies widely by crop/species."}},
    {"crop": "vegetables", "stage": "harvest", "kc": {"value": 0.80, "source": "FAO-56 Table 12 (vegetables, indicative average)", "validation_status": "reference_unvalidated", "notes": "Generic vegetable reference; actual Kc varies widely by crop/species."}},
    {"crop": "sugarcane", "stage": "newly", "kc": {"value": 0.40, "source": "FAO-56 Table 12 (sugarcane, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate initial/planting stage."}},
    {"crop": "sugarcane", "stage": "growing", "kc": {"value": 0.85, "source": "FAO-56 Table 12 (sugarcane, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate development/tillering stage."}},
    {"crop": "sugarcane", "stage": "flowering", "kc": {"value": 1.25, "source": "FAO-56 Table 12 (sugarcane, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate mid-season/grand growth (not literal flowering)."}},
    {"crop": "sugarcane", "stage": "fruiting", "kc": {"value": 1.10, "source": "FAO-56 Table 12 (sugarcane, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate late-season."}},
    {"crop": "sugarcane", "stage": "harvest", "kc": {"value": 0.75, "source": "FAO-56 Table 12 (sugarcane, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate end-season/maturity."}},
    {"crop": "cotton", "stage": "newly", "kc": {"value": 0.35, "source": "FAO-56 Table 12 (cotton, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate initial stage."}},
    {"crop": "cotton", "stage": "growing", "kc": {"value": 0.75, "source": "FAO-56 Table 12 (cotton, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate development stage."}},
    {"crop": "cotton", "stage": "flowering", "kc": {"value": 1.15, "source": "FAO-56 Table 12 (cotton, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate mid-season/flowering-boll."}},
    {"crop": "cotton", "stage": "fruiting", "kc": {"value": 0.90, "source": "FAO-56 Table 12 (cotton, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate late-season/boll opening."}},
    {"crop": "cotton", "stage": "harvest", "kc": {"value": 0.60, "source": "FAO-56 Table 12 (cotton, indicative)", "validation_status": "reference_unvalidated", "notes": "Approximate end-season."}},
    {"crop": "rubber", "stage": "newly", "kc": {"value": 0.85, "source": "Provisional indicative: FAO-56 tree-crop Kc guidance and reported rubber Kc ranges (lower for immature/limited canopy).", "validation_status": "provisional_unvalidated", "provisional": True, "notes": "Perennial crop: 'newly' approximated as young/establishment phase (immature canopy). Coarse mapping, not annual phenology; requires local validation."}},
    {"crop": "rubber", "stage": "growing", "kc": {"value": 0.95, "source": "Provisional indicative: FAO-56 tree-crop Kc guidance and reported rubber Kc ranges (developing toward mature canopy).", "validation_status": "provisional_unvalidated", "provisional": True, "notes": "Perennial crop: 'growing' approximated as developing canopy/production phase. Coarse mapping, not annual phenology; requires local validation."}},
    {"crop": "rubber", "stage": "flowering", "kc": {"value": 1.00, "source": "Provisional indicative: FAO-56 tree-crop Kc guidance and reported mature rubber Kc ~0.95-1.00.", "validation_status": "provisional_unvalidated", "provisional": True, "notes": "Perennial crop: 'flowering' label approximated to mature/production canopy phase (rubber phenology differs). Requires local validation."}},
    {"crop": "rubber", "stage": "fruiting", "kc": {"value": 1.00, "source": "Provisional indicative: FAO-56 tree-crop Kc guidance and reported mature rubber Kc ~0.95-1.00.", "validation_status": "provisional_unvalidated", "provisional": True, "notes": "Perennial crop: 'fruiting' label approximated to mature/production canopy phase (rubber phenology differs). Requires local validation."}},
    {"crop": "rubber", "stage": "harvest", "kc": {"value": 1.00, "source": "Provisional indicative: FAO-56 tree-crop Kc guidance and reported mature rubber Kc ~0.95-1.00.", "validation_status": "provisional_unvalidated", "provisional": True, "notes": "Perennial crop: 'harvest' label approximated to tapping/production phase. Requires local validation."}},
    {"crop": "pepper", "stage": "newly", "kc": {"value": 0.70, "source": "Provisional indicative: based on published black pepper crop water-use studies and FAO-56 coefficient concepts (establishment).", "validation_status": "provisional_unvalidated", "provisional": True, "notes": "Perennial vine: 'newly' approximated as establishment/young vine. Provisional indicative value; requires local validation."}},
    {"crop": "pepper", "stage": "growing", "kc": {"value": 0.90, "source": "Provisional indicative: based on published black pepper crop water-use studies and FAO-56 coefficient concepts (development).", "validation_status": "provisional_unvalidated", "provisional": True, "notes": "Perennial vine: 'growing' approximated as canopy development. Provisional indicative value; requires local validation."}},
    {"crop": "pepper", "stage": "flowering", "kc": {"value": 1.00, "source": "Provisional indicative: based on published black pepper crop water-use studies and FAO-56 coefficient concepts (peak).", "validation_status": "provisional_unvalidated", "provisional": True, "notes": "Perennial vine: 'flowering' approximated as peak growth/flowering phase. Provisional indicative value; requires local validation."}},
    {"crop": "pepper", "stage": "fruiting", "kc": {"value": 1.00, "source": "Provisional indicative: based on published black pepper crop water-use studies and FAO-56 coefficient concepts (berry development).", "validation_status": "provisional_unvalidated", "provisional": True, "notes": "Perennial vine: 'fruiting' approximated as berry development phase. Provisional indicative value; requires local validation."}},
    {"crop": "pepper", "stage": "harvest", "kc": {"value": 0.90, "source": "Provisional indicative: based on published black pepper crop water-use studies and FAO-56 coefficient concepts (late/harvest).", "validation_status": "provisional_unvalidated", "provisional": True, "notes": "Perennial vine: 'harvest' approximated as late/harvest phase. Requires local validation."}},
]


class AgronomicDecisionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    farm_record_id: Optional[int] = None
    farm_name: Optional[str] = None
    crop_name: Optional[str] = None
    growth_stage: Optional[str] = None
    soil_type: Optional[str] = None
    farm_area: Optional[str] = None
    area_unit: Optional[str] = None
    area_sqm: Optional[float] = Field(None, ge=0)
    area_source: Optional[str] = None
    location: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    coordinates_source: Optional[str] = None
    coordinates_label: Optional[str] = None

    et0_mm: Optional[float] = Field(None, ge=0)
    et0_date: Optional[str] = None
    et0_source: Optional[str] = None
    rainfall_mm: Optional[float] = Field(None, ge=0)
    rainfall_source: Optional[str] = None

    soil_moisture_pct: Optional[float] = Field(None, ge=0, le=100)
    soil_water_mm_per_m: Optional[float] = Field(None, ge=0)
    root_depth_m: Optional[float] = Field(None, ge=0)
    depletion_fraction: Optional[float] = Field(None, ge=0, le=1)

    previous_irrigation_mm: Optional[float] = Field(None, ge=0)
    previous_irrigation_source: Optional[str] = None

    irrigation_efficiency: Optional[float] = Field(None, ge=0, le=1)
    irrigation_efficiency_method: Optional[str] = None
    irrigation_efficiency_source: Optional[str] = None


@app.post("/agronomic/decision")
def agronomic_decision(payload: AgronomicDecisionRequest) -> Dict[str, Any]:
    if not AGRONOMIC_MODULE_AVAILABLE:
        raise HTTPException(status_code=503, detail="Agronomic decision module not available.")

    coordinates = None
    if payload.latitude is not None and payload.longitude is not None:
        coordinates = {
            "lat": payload.latitude,
            "lon": payload.longitude,
            "source": payload.coordinates_source or "farm_profile",
            "label": payload.coordinates_label or "Resolved farm coordinates",
        }

    et0 = None
    if payload.et0_mm is not None:
        et0 = {
            "et0Mm": payload.et0_mm,
            "date": payload.et0_date,
            "source": payload.et0_source or "Provided ET0 value",
            "sourceUrl": None,
            "validation_status": "reference_unvalidated",
        }

    efficiency = None
    if payload.irrigation_efficiency is not None:
        efficiency = AgronomicSourcedValue(
            value=payload.irrigation_efficiency,
            unit="fraction",
            source=payload.irrigation_efficiency_source or "Configured irrigation efficiency",
            validation_status="reference_unvalidated",
            notes="Irrigation application efficiency used for gross requirement.",
        )

    result = compute_agronomic_decision(
        farm_record_id=payload.farm_record_id,
        farm_name=payload.farm_name,
        crop_name=payload.crop_name,
        growth_stage=payload.growth_stage,
        soil_type=payload.soil_type,
        farm_area=payload.farm_area,
        area_unit=payload.area_unit,
        location=payload.location,
        coordinates=coordinates,
        et0=et0,
        rainfall_mm=payload.rainfall_mm,
        kc_table=AGRONOMIC_KC_TABLE,
        soil_moisture_pct=payload.soil_moisture_pct,
        soil_water_mm_per_m=payload.soil_water_mm_per_m,
        root_depth_m=payload.root_depth_m,
        depletion_fraction=payload.depletion_fraction,
        previous_irrigation_mm=payload.previous_irrigation_mm,
        previous_irrigation_source=payload.previous_irrigation_source,
        area_sqm=payload.area_sqm,
        area_source=payload.area_source,
        irrigation_efficiency=efficiency,
    )

    from datetime import datetime, timezone
    result.computed_at = datetime.now(timezone.utc).isoformat()

    return {
        "ok": True,
        "decision": result.decision,
        "status": result.status,
        "explanation": result.explanation,
        "provisional": result.provisional,
        "inputs": result.inputs.__dict__,
        "calculation": {
            "et0": result.calculation.et0,
            "kc": result.calculation.kc.__dict__ if result.calculation.kc else None,
            "etc_mm": result.calculation.etc_mm,
            "rainfall_mm": result.calculation.rainfall_mm,
            "effective_rainfall_mm": result.calculation.effective_rainfall_mm,
            "effective_rainfall_method": result.calculation.effective_rainfall_method,
            "net_irrigation_mm": result.calculation.net_irrigation_mm,
            "irrigation_efficiency": result.calculation.irrigation_efficiency.__dict__ if result.calculation.irrigation_efficiency else None,
            "gross_irrigation_mm": result.calculation.gross_irrigation_mm,
            "area_sqm": result.calculation.area_sqm,
            "area_conversion": result.calculation.area_conversion.__dict__ if result.calculation.area_conversion else None,
            "net_volume_litres": result.calculation.net_volume_litres,
            "gross_volume_litres": result.calculation.gross_volume_litres,
            "taw_mm": result.calculation.taw_mm,
            "raw_mm": result.calculation.raw_mm,
            "current_depletion_mm": result.calculation.current_depletion_mm,
            "depletion_fraction": result.calculation.depletion_fraction,
            "soil_moisture_pct": result.calculation.soil_moisture_pct,
            "soil_water_available_mm": result.calculation.soil_water_available_mm,
            "previous_irrigation_mm": result.calculation.previous_irrigation_mm,
            "previous_irrigation_source": result.calculation.previous_irrigation_source,
        },
        "missing": [m.__dict__ for m in result.missing],
        "assumptions": result.assumptions,
        "notes": result.notes,
        "computed_at": result.computed_at,
    }


# ════════════════════════════════════════════════════════════════════════
# v2 candidate endpoint (opt-in, does not modify v1 /predict)
# ════════════════════════════════════════════════════════════════════════
class V2PredictRequest(BaseModel):
    model_config = ConfigDict(extra="allow")

    soil_moisture: Optional[float] = None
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
    irrigation_duration_minutes: Optional[float] = None
    water_vol_past_4h: Optional[float] = None
    soil_moisture_lag1: Optional[float] = None
    soil_moisture_lag2: Optional[float] = None
    soil_moisture_diff1: Optional[float] = None
    hour: Optional[int] = None
    month: Optional[int] = None
    day_of_year: Optional[int] = None
    time_since_last_irrigation_h: Optional[float] = None
    zone_id: Optional[str] = None


@app.post("/v2/predict")
def v2_predict(payload: V2PredictRequest) -> Dict[str, Any]:
    """Opt-in v2 soil-moisture +24h inference. Requires V2_ENABLED=1.

    Kept separate from /predict. v1 remains the default. v2 output is a
    candidate regression forecast, not a validated irrigation recommendation.
    """
    if not V2_ENABLED or get_inference is None:
        raise HTTPException(
            status_code=503,
            detail="v2 inference is disabled. Set V2_ENABLED=1 to enable (shadow/review only).",
        )
    inference = get_inference()
    if not inference.is_available():
        raise HTTPException(status_code=503, detail="v2 model artifact not available.")

    inputs = payload.model_dump(by_alias=True)
    result = inference.predict(inputs)
    if not result.get("ok"):
        raise HTTPException(status_code=500, detail=result.get("error", "v2 prediction failed."))
    return result




# ════════════════════════════════════════════════════════════════════════
# Newly trained irrigation model (LightGBM classifier + Extra Trees regressor)
# Single joblib bundle. Classifier decides irrigation; regressor estimates mm.
# This endpoint is additive and does not modify /predict, /predict-v2, etc.
# ════════════════════════════════════════════════════════════════════════

ACRE_TO_LITRES = 4046.86  # 1 acre = 4046.86 m²; 1 mm over 1 m² = 1 litre


class IrrigationPredictRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    timestamp: Optional[str] = Field(
        None, description="ISO-8601 timestamp; used to derive hour and month."
    )
    crop_type: str = Field(..., description="Crop type (categorical).")
    growth_stage: str = Field(..., description="Growth stage (categorical).")
    soil_type: str = Field(..., description="Soil type (categorical).")

    field_area_acres: float = Field(..., gt=0)
    soil_moisture: float = Field(..., ge=0, le=100)
    soil_temperature: Optional[float] = None
    air_temperature: Optional[float] = None
    air_humidity: Optional[float] = Field(None, ge=0, le=100)
    rainfall_mm: Optional[float] = Field(None, ge=0)
    forecast_rainfall_mm: Optional[float] = Field(None, ge=0)
    wind_speed: Optional[float] = Field(None, ge=0)
    forecast_temperature: Optional[float] = None
    et0_mm: Optional[float] = Field(None, ge=0)


_CROP_MAP = {
    "rice": "Rice",
    "paddy": "Rice",
    "paddy rice": "Rice",
    "wheat": "Wheat",
    "maize": "Maize",
    "corn": "Maize",
    "cotton": "Cotton",
    "sugarcane": "Sugarcane",
    "vegetables": "Vegetables",
    "vegetable": "Vegetables",
    "tomato": "Vegetables",
    "potato": "Vegetables",
    "onion": "Vegetables",
    "banana": "Fruits",
    "plantain": "Fruits",
    "coconut": "Fruits",
    "mango": "Fruits",
    "fruits": "Fruits",
    "fruit": "Fruits",
    "other": "Other",
}

_STAGE_MAP = {
    "seedling": "Seedling",
    "newly": "Seedling",
    "new": "Seedling",
    "initial": "Seedling",
    "germination": "Germination",
    "planting": "Germination",
    "sowing": "Germination",
    "vegetative": "Vegetative",
    "growing": "Vegetative",
    "development": "Vegetative",
    "tillering": "Vegetative",
    "flowering": "Flowering",
    "mid": "Flowering",
    "mid-season": "Flowering",
    "fruiting": "Fruiting",
    "fruit": "Fruiting",
    "reproductive": "Fruiting",
    "maturity": "Maturity",
    "harvest": "Maturity",
    "late": "Maturity",
    "ripening": "Maturity",
}

_SOIL_MAP = {
    "loam": "Loamy",
    "loamy": "Loamy",
    "sandy loam": "Loamy",
    "clay loam": "Loamy",
    "clay": "Clay",
    "clayey": "Clay",
    "sandy": "Sandy",
    "sand": "Sandy",
    "red": "Red Soil",
    "red soil": "Red Soil",
    "laterite": "Red Soil",
    "black": "Black Soil",
    "black soil": "Black Soil",
    "other": "Other",
}


def _normalize_category(value: str, mapping: Dict[str, str], allowed: tuple[str, ...], fallback: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        return fallback
    for cand in allowed:
        if cleaned.lower() == cand.lower():
            return cand
    mapped = mapping.get(cleaned.lower())
    if mapped:
        return mapped
    return fallback


def _derive_engineered_features(req: IrrigationPredictRequest) -> Dict[str, float]:
    """Apply the exact feature-engineering formulas used during training (using NaN when inputs missing)."""
    if req.timestamp:
        from datetime import datetime

        try:
            ts = datetime.fromisoformat(req.timestamp.replace("Z", "+00:00"))
            hour = float(ts.hour)
            month = float(ts.month)
        except ValueError:
            raise HTTPException(
                status_code=422,
                detail="Invalid timestamp; expected ISO-8601 (e.g. 2024-06-01T10:00:00).",
            )
    else:
        from datetime import datetime

        now = datetime.now()
        hour = float(now.hour)
        month = float(now.month)

    temp_gap = (
        float(req.air_temperature - req.soil_temperature)
        if req.air_temperature is not None and req.soil_temperature is not None
        else float("nan")
    )
    rain_net = (
        float(req.rainfall_mm + req.forecast_rainfall_mm - req.et0_mm)
        if req.rainfall_mm is not None and req.forecast_rainfall_mm is not None and req.et0_mm is not None
        else float("nan")
    )
    dryness = (
        float(req.et0_mm * (100.0 - req.air_humidity) / 100.0)
        if req.et0_mm is not None and req.air_humidity is not None
        else float("nan")
    )
    return {"hour": hour, "month": month, "temp_gap": temp_gap, "rain_net": rain_net, "dryness": dryness}


@app.post("/predict-irrigation")
def predict_irrigation(payload: IrrigationPredictRequest) -> Dict[str, Any]:
    """Irrigation decision from the newly trained LightGBM + Extra Trees bundle.

    - Classifier predict_proba() -> irrigation probability.
    - Probability >= bundle threshold -> irrigation required.
    - If required, regressor predicts irrigation amount (mm); water litres computed.
    - Missing optional numeric inputs are passed as NaN and handled by the bundle's trained SimpleImputer.
    - Inputs outside observed training ranges produce warnings (never clipped).
    - This is a model estimate, not a scientifically guaranteed prescription.
    """
    try:
        bundle = load_irrigation_bundle()
    except Exception as e:  # noqa: BLE001
        raise HTTPException(
            status_code=503,
            detail=f"Irrigation model not available: {e}",
        )

    import math
    import pandas as pd  # lazy import

    clf = bundle["classifier"]
    reg = bundle["regressor"]
    threshold = float(bundle.get("threshold", 0.30))
    feature_columns = list(bundle["feature_columns"])
    numeric_features = list(bundle.get("numeric_features", []))
    observed_ranges: Dict[str, Dict[str, float]] = bundle.get("observed_ranges", {})

    engineered = _derive_engineered_features(payload)

    norm_crop = _normalize_category(
        payload.crop_type,
        _CROP_MAP,
        ("Cotton", "Fruits", "Maize", "Other", "Rice", "Sugarcane", "Vegetables", "Wheat"),
        "Other",
    )
    norm_stage = _normalize_category(
        payload.growth_stage,
        _STAGE_MAP,
        ("Flowering", "Fruiting", "Germination", "Maturity", "Seedling", "Vegetative"),
        "Vegetative",
    )
    norm_soil = _normalize_category(
        payload.soil_type,
        _SOIL_MAP,
        ("Black Soil", "Clay", "Loamy", "Other", "Red Soil", "Sandy"),
        "Other",
    )

    optional_fields = (
        "soil_temperature",
        "air_temperature",
        "air_humidity",
        "rainfall_mm",
        "forecast_rainfall_mm",
        "wind_speed",
        "forecast_temperature",
        "et0_mm",
    )
    missing_inputs = [f for f in optional_fields if getattr(payload, f) is None]

    raw: Dict[str, Any] = {
        "field_area_acres": payload.field_area_acres,
        "soil_moisture": payload.soil_moisture,
        "soil_temperature": payload.soil_temperature if payload.soil_temperature is not None else float("nan"),
        "air_temperature": payload.air_temperature if payload.air_temperature is not None else float("nan"),
        "air_humidity": payload.air_humidity if payload.air_humidity is not None else float("nan"),
        "rainfall_mm": payload.rainfall_mm if payload.rainfall_mm is not None else float("nan"),
        "forecast_rainfall_mm": payload.forecast_rainfall_mm if payload.forecast_rainfall_mm is not None else float("nan"),
        "wind_speed": payload.wind_speed if payload.wind_speed is not None else float("nan"),
        "forecast_temperature": payload.forecast_temperature if payload.forecast_temperature is not None else float("nan"),
        "et0_mm": payload.et0_mm if payload.et0_mm is not None else float("nan"),
        "crop_type": norm_crop,
        "growth_stage": norm_stage,
        "soil_type": norm_soil,
    }
    features: Dict[str, Any] = {**raw, **engineered}

    # Range warnings — do NOT clip or modify inputs.
    warnings: list[str] = []
    if missing_inputs:
        warnings.append(
            f"Missing optional inputs ({', '.join(missing_inputs)}) were handled by the trained model's built-in imputer."
        )
    for name in numeric_features:
        rng = observed_ranges.get(name)
        if not rng:
            continue
        val = features.get(name)
        if val is None or (isinstance(val, float) and math.isnan(val)):
            continue
        lo, hi = rng.get("min"), rng.get("max")
        if lo is not None and val < lo:
            warnings.append(
                f"{name}={val} is below the training range ({lo}–{hi}); prediction may be unreliable."
            )
        elif hi is not None and val > hi:
            warnings.append(
                f"{name}={val} is above the training range ({lo}–{hi}); prediction may be unreliable."
            )

    # Build the feature frame in the exact training column order.
    try:
        X = pd.DataFrame([[features.get(c) for c in feature_columns]], columns=feature_columns)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=f"Feature assembly failed: {e}")

    try:
        proba = float(clf.predict_proba(X)[0][1])
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=f"Classifier prediction failed: {e}")

    irrigation_required = bool(proba >= threshold)

    irrigation_amount_mm: float = 0.0
    water_litres: float = 0.0
    if irrigation_required:
        try:
            irrigation_amount_mm = float(reg.predict(X)[0])
        except Exception as e:  # noqa: BLE001
            raise HTTPException(status_code=500, detail=f"Regressor prediction failed: {e}")
        if irrigation_amount_mm < 0:
            irrigation_amount_mm = 0.0
        water_litres = irrigation_amount_mm * payload.field_area_acres * ACRE_TO_LITRES

    clean_features = {
        k: (None if isinstance(v, float) and math.isnan(v) else v)
        for k, v in features.items()
    }

    return {
        "ok": True,
        "model": "bhoomi_irrigation_model",
        "classifier": bundle.get("classifier_name", "LightGBM"),
        "regressor": bundle.get("regressor_name", "Extra Trees"),
        "threshold": threshold,
        "irrigation_required": irrigation_required,
        "irrigation_probability": proba,
        "irrigation_probability_pct": round(proba * 100.0, 2),
        "irrigation_amount_mm": round(irrigation_amount_mm, 3),
        "water_litres": round(water_litres, 2),
        "field_area_acres": payload.field_area_acres,
        "features_used": clean_features,
        "missing_features": missing_inputs,
        "warnings": warnings,
        "in_training_range": len(warnings) == 0,
        "dataset_rows": bundle.get("dataset_rows"),
        "note": (
            "Model estimate only — not a scientifically guaranteed irrigation prescription. "
            "Decision made by the trained classifier; water amount by the trained regressor."
        ),
    }
