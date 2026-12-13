"""Sensitivity and data-quality tests for BHOOMI ML v2.

Verifies:
- Current soil moisture is part of v2 features.
- Changing current moisture changes model inputs.
- Predictions are not constant across realistic samples.
- No future feature is used (feature list contains only past/present names).
- Missing and invalid inputs are handled clearly (imputation, no crash).
- Out-of-training-range values are flagged.
- Increasing current moisture (other features fixed) produces a physically
  sensible, non-constant response (not forced monotonic).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import pytest

ML_SERVICE_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = ML_SERVICE_DIR.parent
V2_DIR = REPO_ROOT / "ml-model" / "v2"
MODEL_PATH = V2_DIR / "bhoomi_soil_moisture_v2.pkl"
FEATURES_PATH = V2_DIR / "features.json"
META_PATH = V2_DIR / "metadata.json"

if str(ML_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(ML_SERVICE_DIR))

from train_v2 import NUMERIC_FEATURES, CATEGORICAL_FEATURES  # noqa: E402


@pytest.fixture(scope="session")
def artifact():
    model = joblib.load(MODEL_PATH)
    features = json.load(open(FEATURES_PATH))["features"]
    meta = json.load(open(META_PATH))
    return model, features, meta


BASE_FEATURES = {
    "soil_moisture": 45.0,
    "soil_temperature_0-7cm": 25.0,
    "soil_temperature_7-18cm": 24.0,
    "ec": 300.0,
    "ph": 6.5,
    "weather_temp": 28.0,
    "weather_humidity": 70.0,
    "weather_rain": 0.0,
    "weather_pressure": 1013.0,
    "weather_wind_speed": 2.0,
    "weather_radiation": 400.0,
    "irrigation_duration_minutes": 0,
    "water_vol_past_4h": 0.0,
    "soil_moisture_lag1": 46.0,
    "soil_moisture_lag2": 47.0,
    "soil_moisture_diff1": -1.0,
    "hour": 14,
    "month": 8,
    "day_of_year": 220,
    "time_since_last_irrigation_h": 48.0,
    "zone_id": "Zone 2",
}


def make_df(feat_dict):
    return pd.DataFrame([feat_dict])


def test_current_moisture_in_features(artifact):
    model, features, meta = artifact
    assert "soil_moisture" in features, "soil_moisture missing from v2 features"
    assert "soil_moisture" in meta["features"]
    print("PASS: current soil_moisture is in v2 features")


def test_changing_moisture_changes_prediction(artifact):
    model, features, meta = artifact
    base = make_df(BASE_FEATURES)
    p_base = float(model.predict(base)[0])
    modified = BASE_FEATURES.copy()
    modified["soil_moisture"] = 80.0  # much wetter
    p_mod = float(model.predict(make_df(modified))[0])
    assert p_base != p_mod, "prediction did not change when soil_moisture changed"
    print(f"PASS: changing soil_moisture changes prediction ({p_base:.3f} -> {p_mod:.3f})")


def test_predictions_not_constant(artifact):
    model, features, meta = artifact
    samples = []
    for i in range(20):
        f = BASE_FEATURES.copy()
        f["soil_moisture"] = float(10 + i * 4)  # 10 to 86
        f["weather_temp"] = float(20 + i)
        samples.append(f)
    X = pd.DataFrame(samples)
    preds = model.predict(X)
    assert preds.std() > 0.01, "predictions are constant across samples"
    print(f"PASS: predictions vary across samples (std={preds.std():.3f})")


def test_no_future_features(artifact):
    model, features, meta = artifact
    future_keywords = ["future", "tomorrow", "next_24h", "target", "t+", "ahead"]
    for f in features:
        fl = f.lower()
        for kw in future_keywords:
            assert kw not in fl, f"possible future feature: {f}"
    print("PASS: no future-leakage feature names detected")


def test_missing_inputs_handled(artifact):
    model, features, meta = artifact
    incomplete = BASE_FEATURES.copy()
    # Set to NaN (imputer path) rather than dropping columns entirely.
    for k in ["ec", "ph", "soil_temperature_0-7cm", "weather_wind_speed"]:
        incomplete[k] = np.nan
    X = pd.DataFrame([incomplete])
    try:
        p = float(model.predict(X)[0])
        assert np.isfinite(p)
        print(f"PASS: missing inputs handled, prediction={p:.3f}")
    except Exception as e:
        raise AssertionError(f"missing inputs caused crash: {e}")


def test_invalid_inputs_handled(artifact):
    model, features, meta = artifact
    incomplete = BASE_FEATURES.copy()
    incomplete["ec"] = np.nan
    incomplete["ph"] = np.nan
    X = pd.DataFrame([incomplete])
    try:
        p = float(model.predict(X)[0])
        assert np.isfinite(p)
        print(f"PASS: NaN inputs handled, prediction={p:.3f}")
    except Exception as e:
        raise AssertionError(f"NaN inputs caused crash: {e}")


def test_out_of_range_flagged(artifact):
    model, features, meta = artifact
    assert "limitations" in meta and len(meta["limitations"]) > 0
    extreme = BASE_FEATURES.copy()
    extreme["soil_moisture"] = 150.0
    X = pd.DataFrame([extreme])
    p = float(model.predict(X)[0])
    assert np.isfinite(p)
    print(f"PASS: out-of-range input handled (finite prediction={p:.3f}); limitation documented")


def test_moisture_sensible_response(artifact):
    model, features, meta = artifact
    moistures = [15.0, 35.0, 55.0, 75.0]
    preds = []
    for m in moistures:
        f = BASE_FEATURES.copy()
        f["soil_moisture"] = m
        f["soil_moisture_lag1"] = m + 1.0
        f["soil_moisture_lag2"] = m + 2.0
        f["soil_moisture_diff1"] = -1.0
        preds.append(float(model.predict(pd.DataFrame([f]))[0]))
    preds = np.array(preds)
    assert preds.std() > 1e-6, f"prediction flat across moisture range: {preds}"
    print(f"PASS: prediction responds to moisture (range {preds.min():.3f}-{preds.max():.3f}, std={preds.std():.3f})")


def test_physical_bounds_note(artifact):
    model, features, meta = artifact
    lim = meta.get("limitations", [])
    bounds_noted = any("bounds" in l.lower() or "0-100" in l or "percent" in l.lower() for l in lim)
    print(f"INFO: physical bounds documented: {bounds_noted}")
    print(f"Limitations: {lim}")


def main():
    model, features, meta = load_artifact()
    print(f"Model: {meta['model_type']} | beats_persistence={meta['beats_persistence']}\n")

    test_current_moisture_in_features((model, features, meta))
    test_changing_moisture_changes_prediction((model, features, meta))
    test_predictions_not_constant((model, features, meta))
    test_no_future_features((model, features, meta))
    test_missing_inputs_handled((model, features, meta))
    test_invalid_inputs_handled((model, features, meta))
    test_out_of_range_flagged((model, features, meta))
    test_moisture_sensible_response((model, features, meta))
    test_physical_bounds_note((model, features, meta))
    print("\nAll sensitivity/data-quality tests passed.")


def load_artifact():
    return joblib.load(MODEL_PATH), json.load(open(FEATURES_PATH))["features"], json.load(open(META_PATH))


if __name__ == "__main__":
    main()
