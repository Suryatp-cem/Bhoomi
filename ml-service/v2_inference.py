"""BHOOMI ML v2 inference module.

Safe, opt-in inference for the v2 soil-moisture-24h candidate model.
Random Forest v1 remains the default. v2 is selectable via the V2_ENABLED
environment variable and is NOT wired into the production frontend.

The v2 model predicts measured soil moisture 24 hours ahead (regression).
It is NOT a validated irrigation recommendation and must not be displayed
as such until evaluation is reviewed.
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

V2_DIR = Path(__file__).resolve().parent.parent / "ml-model" / "v2"
MODEL_PATH = V2_DIR / "bhoomi_soil_moisture_v2.pkl"
FEATURES_PATH = V2_DIR / "features.json"
META_PATH = V2_DIR / "metadata.json"

V2_ENABLED = os.getenv("V2_ENABLED", "0").strip().lower() in {"1", "true", "yes", "on"}

# Physically plausible soil-moisture range (%); used only for a soft flag,
# never to clamp or fabricate a prediction.
MOISTURE_MIN = 0.0
MOISTURE_MAX = 100.0


class V2Inference:
    """Loads and serves the v2 candidate model."""

    def __init__(self):
        self.model = None
        self.features = None
        self.meta = None
        self.available = False
        self._load()

    def _load(self):
        try:
            if not MODEL_PATH.exists():
                self.available = False
                return
            self.model = joblib.load(MODEL_PATH)
            self.features = json.load(open(FEATURES_PATH))["features"]
            self.meta = json.load(open(META_PATH))
            self.available = True
        except Exception:  # noqa: BLE001
            self.model = None
            self.features = None
            self.meta = None
            self.available = False

    def is_available(self) -> bool:
        return V2_ENABLED and self.available and self.model is not None

    def predict(self, inputs: dict) -> dict:
        """Predict soil moisture 24h ahead.

        inputs: dict of feature values. Missing/unknown features are filled
        with NaN so the pipeline's imputer can handle them. No future
        information is required.
        """
        if not self.available:
            return {
                "ok": False,
                "error": "v2 inference unavailable (set V2_ENABLED=1 and ensure artifact exists).",
                "model": "v2",
            }

        # Build a row with exactly the training features, in order.
        row = {f: inputs.get(f, np.nan) for f in self.features}
        X = pd.DataFrame([row])
        # Coerce only values that look numeric; leave categoricals (e.g. zone_id)
        # as strings so the OneHotEncoder handles them. Missing -> NaN.
        for f in self.features:
            if f in X.columns:
                coerced = pd.to_numeric(X[f], errors="coerce")
                # Only replace if coercion didn't turn everything into NaN (i.e.
                # the column was genuinely numeric); otherwise keep original.
                if coerced.notna().any():
                    X[f] = coerced

        try:
            pred = float(self.model.predict(X)[0])
        except Exception as e:  # noqa: BLE001
            return {
                "ok": False,
                "error": f"v2 prediction failed: {e}",
                "model": "v2",
            }

        # Soft physical-range flag (informational only; never clamped).
        in_range = MOISTURE_MIN <= pred <= MOISTURE_MAX
        if not in_range:
            # still return the raw prediction; flag it
            pass

        beats_persistence = bool(self.meta.get("beats_persistence", False))
        return {
            "ok": True,
            "model": "v2",
            "version": self.meta.get("version"),
            "target": self.meta.get("target"),
            "forecast_hours": self.meta.get("forecast_hours"),
            "prediction": pred,
            "prediction_label": f"Soil moisture +24h: {pred:.2f}%",
            "soil_moisture_24h": pred,
            "in_physical_range": bool(in_range),
            "beats_persistence": beats_persistence,
            "provisional": True,
            "note": (
                "v2 is a candidate regression model (soil moisture +24h), NOT a validated "
                "irrigation recommendation. It does not outperform persistence on the "
                "evaluation holdout; use only for shadow testing/review."
            ),
            "features_used": row,
            "computed_at": datetime.now(timezone.utc).isoformat(),
        }


# Module-level singleton (lazy).
_INFERENCE = None


def get_inference() -> V2Inference:
    global _INFERENCE
    if _INFERENCE is None:
        _INFERENCE = V2Inference()
    return _INFERENCE
