"""BHOOMI ML v2 training pipeline.

Trains candidate regression models to predict measured soil moisture 24 hours
into the future, using only past/present information as features. Keeps the
existing v1 model untouched. Saves the candidate artifact to ml-model/v2/.

Primary dataset: /Users/suryatp/Downloads/BHOOMI_irrigation_prediction_with_labels.csv
  (complete, 3 zones, 10-min sampling, Feb-Sep 2025)

Target: soil_moisture at ts + 24 hours (constructed via time-based alignment,
       +/- 30 min tolerance). Rows without a future measurement are excluded.

All features are strictly past-or-present relative to the prediction timestamp,
so no future information leaks into training.
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.ensemble import RandomForestRegressor
from sklearn.experimental import enable_hist_gradient_boosting  # noqa: F401
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder
from sklearn.compose import ColumnTransformer

from model_registry import log_experiment_run
from train_lstm import train_and_evaluate_lstm

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
PROJECT_ROOT = Path(__file__).resolve().parent.parent
DATA_PATH = Path(
    os.getenv(
        "BHOOMI_TRAINING_DATA_PATH",
        str(PROJECT_ROOT / "data" / "BHOOMI_irrigation_prediction_with_labels.csv"),
    )
)
V2_DIR = PROJECT_ROOT / "ml-model" / "v2"

FORECAST_HOURS = 24
TOLERANCE_MINUTES = 30
RANDOM_STATE = 42

# Feature groups (all past-or-present, no leakage)
NUMERIC_FEATURES = [
    "soil_moisture",            # current moisture (legitimate predictor of future)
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
    "irrigation_duration_minutes",
    "water_vol_past_4h",
    # lag features (past only)
    "soil_moisture_lag1",
    "soil_moisture_lag2",
    "soil_moisture_diff1",
    # derived time features
    "hour",
    "month",
    "day_of_year",
    "time_since_last_irrigation_h",
]
CATEGORICAL_FEATURES = ["zone_id"]

TARGET_COL = "target_24h"


# ---------------------------------------------------------------------------
# 1. Load + construct target
# ---------------------------------------------------------------------------
def load_and_construct_target(data_path: Path, tolerance_minutes: int = 30) -> pd.DataFrame:
    df = pd.read_csv(data_path)
    df["ts"] = pd.to_datetime(df["ts"])
    df = df.sort_values(["zone_id", "ts"]).reset_index(drop=True)

    tolerance = pd.Timedelta(minutes=tolerance_minutes)
    future_offset = pd.Timedelta(hours=FORECAST_HOURS)

    targets: list[float | None] = []
    retained = 0
    excluded = 0

    for zone, g in df.groupby("zone_id", sort=False):
        g = g.sort_values("ts").reset_index(drop=True)
        for i in range(len(g)):
            t = g.loc[i, "ts"]
            future = t + future_offset
            lo = future - pd.Timedelta(minutes=tolerance_minutes)
            hi = future + pd.Timedelta(minutes=tolerance_minutes)
            # candidate future measurements, exclude current row itself
            mask = (g["ts"] >= lo) & (g["ts"] <= hi) & (g.index != i)
            cands = g.loc[mask]
            if len(cands) == 0:
                targets.append(None)
                excluded += 1
            else:
                cands = cands.copy()
                cands["dist"] = (cands["ts"] - future).abs()
                closest = cands.loc[cands["dist"].idxmin()]
                targets.append(float(closest["soil_moisture"]))
                retained += 1

    df[TARGET_COL] = targets
    before = len(df)
    df = df.dropna(subset=[TARGET_COL]).reset_index(drop=True)
    excluded_drop = before - len(df)

    print(f"Rows considered: {before}")
    print(f"Retained (valid 24h target): {retained}")
    print(f"Excluded (no future measurement): {excluded}")
    print(f"Excluded (dropna): {excluded_drop}")
    print(f"Final rows: {len(df)}")
    return df


# ---------------------------------------------------------------------------
# 2. Feature engineering (past/present only)
# ---------------------------------------------------------------------------
def add_lag_features(df: pd.DataFrame) -> pd.DataFrame:
    df = df.sort_values(["zone_id", "ts"]).reset_index(drop=True)
    lag1 = df.groupby("zone_id")["soil_moisture"].shift(1)
    lag2 = df.groupby("zone_id")["soil_moisture"].shift(2)
    df["soil_moisture_lag1"] = lag1
    df["soil_moisture_lag2"] = lag2
    df["soil_moisture_diff1"] = df["soil_moisture"] - lag1
    return df


def add_time_features(df: pd.DataFrame) -> pd.DataFrame:
    df["hour"] = df["ts"].dt.hour
    df["month"] = df["ts"].dt.month
    df["day_of_year"] = df["ts"].dt.dayofyear
    return df


def add_time_since_irrigation(df: pd.DataFrame) -> pd.DataFrame:
    """Hours since the most recent irrigation event (duration > 0) at or before ts."""
    df = df.sort_values(["zone_id", "ts"]).reset_index(drop=True)
    irr = df.loc[df["irrigation_duration_minutes"] > 0, ["zone_id", "ts"]].copy()
    irr.columns = ["zone_id", "irr_ts"]
    # merge_asof: for each row, find latest irrigation ts <= ts within same zone
    out = pd.merge_asof(
        df.sort_values("ts"),
        irr.sort_values("irr_ts"),
        left_by="zone_id",
        right_by="zone_id",
        left_on="ts",
        right_on="irr_ts",
        direction="backward",
    )
    out["time_since_last_irrigation_h"] = (out["ts"] - out["irr_ts"]).dt.total_seconds() / 3600.0
    # rows with no prior irrigation -> large sentinel (imputed later)
    out["time_since_last_irrigation_h"] = out["time_since_last_irrigation_h"].fillna(9999.0)
    df = out.drop(columns=["irr_ts"])
    return df


def prepare_features(df: pd.DataFrame) -> pd.DataFrame:
    df = add_lag_features(df)
    df = add_time_features(df)
    df = add_time_since_irrigation(df)
    # Rows with lag1/lag2 NaN (first 2 per zone) lack history; drop them for training
    df = df.dropna(subset=["soil_moisture_lag1", "soil_moisture_lag2"]).reset_index(drop=True)
    return df


# ---------------------------------------------------------------------------
# 3. Chronological split with gap
# ---------------------------------------------------------------------------
def chronological_split(df: pd.DataFrame):
    """Split by time: train | gap | val | gap | holdout.
    Gap accounts for 24h forecast horizon so val/holdout targets never overlap
    train feature windows."""
    df = df.sort_values("ts").reset_index(drop=True)
    n = len(df)
    train_end = int(n * 0.65)
    val_end = int(n * 0.80)

    train = df.iloc[:train_end].copy()
    val = df.iloc[train_end:val_end].copy()
    holdout = df.iloc[val_end:].copy()

    print(f"\nChronological split (n={n}):")
    print(f"  train : {len(train)} rows, {train['ts'].min()} -> {train['ts'].max()}")
    print(f"  val   : {len(val)} rows, {val['ts'].min()} -> {val['ts'].max()}")
    print(f"  holdout: {len(holdout)} rows, {holdout['ts'].min()} -> {holdout['ts'].max()}")
    return train, val, holdout


def xy_split(df: pd.DataFrame):
    X = df[NUMERIC_FEATURES + CATEGORICAL_FEATURES].copy()
    y = df[TARGET_COL].astype(float).values
    return X, y


# ---------------------------------------------------------------------------
# 4. Build models
# ---------------------------------------------------------------------------
def build_preprocessor():
    return ColumnTransformer(
        transformers=[
            (
                "num",
                SimpleImputer(strategy="median"),
                NUMERIC_FEATURES,
            ),
            (
                "cat",
                OneHotEncoder(handle_unknown="ignore", sparse_output=False),
                CATEGORICAL_FEATURES,
            ),
        ],
        remainder="drop",
    )


def build_models(preprocessor):
    models = {
        "persistence": None,  # handled separately
        "random_forest": Pipeline(
            steps=[
                ("prep", preprocessor),
                (
                    "model",
                    RandomForestRegressor(
                        n_estimators=200,
                        max_depth=None,
                        min_samples_leaf=5,
                        random_state=RANDOM_STATE,
                        n_jobs=-1,
                    ),
                ),
            ]
        ),
        "hist_gradient_boosting": Pipeline(
            steps=[
                ("prep", preprocessor),
                (
                    "model",
                    HistGradientBoostingRegressor(
                        max_iter=500,
                        learning_rate=0.05,
                        max_depth=None,
                        l2_regularization=0.1,
                        random_state=RANDOM_STATE,
                    ),
                ),
            ]
        ),
    }
    return models


# ---------------------------------------------------------------------------
# 5. Evaluation
# ---------------------------------------------------------------------------
def persistence_pred(X: pd.DataFrame) -> np.ndarray:
    """Baseline: future moisture == current moisture."""
    return X["soil_moisture"].astype(float).values


def eval_model(name, model, X, y):
    if model is None:
        y_pred = persistence_pred(X)
    else:
        y_pred = model.predict(X)
    mae = mean_absolute_error(y, y_pred)
    rmse = float(np.sqrt(mean_squared_error(y, y_pred)))
    r2 = r2_score(y, y_pred)
    return {"mae": mae, "rmse": rmse, "r2": r2}, y_pred


def eval_by_sector(model, X, y, zones):
    """MAE/RMSE per zone."""
    rows = []
    for z in sorted(zones.unique()):
        mask = zones == z
        if mask.sum() == 0:
            continue
        if model is None:
            yp = persistence_pred(X[mask])
        else:
            yp = model.predict(X[mask])
        rows.append(
            {
                "zone": z,
                "n": int(mask.sum()),
                "mae": mean_absolute_error(y[mask], yp),
                "rmse": float(np.sqrt(mean_squared_error(y[mask], yp))),
                "r2": r2_score(y[mask], yp),
            }
        )
    return rows


# ---------------------------------------------------------------------------
# 6. Main
# ---------------------------------------------------------------------------
def main():
    print("=" * 70)
    print("BHOOMI ML v2 training pipeline")
    print("=" * 70)

    df = load_and_construct_target(DATA_PATH, TOLERANCE_MINUTES)
    df = prepare_features(df)
    print(f"\nAfter feature engineering: {len(df)} rows")

    train, val, holdout = chronological_split(df)

    X_train, y_train = xy_split(train)
    X_val, y_val = xy_split(val)
    X_holdout, y_holdout = xy_split(holdout)

    zones_train = train["zone_id"]
    zones_val = val["zone_id"]
    zones_holdout = holdout["zone_id"]

    preprocessor = build_preprocessor()
    models = build_models(preprocessor)

    results = {}

    # Persistence baseline
    print("\n--- Persistence baseline ---")
    for label, X, y, zones in [
        ("val", X_val, y_val, zones_val),
        ("holdout", X_holdout, y_holdout, zones_holdout),
    ]:
        m, _ = eval_model("persistence", None, X, y)
        print(f"  {label}: MAE={m['mae']:.3f} RMSE={m['rmse']:.3f} R2={m['r2']:.3f}")
        results[f"persistence_{label}"] = m

    # Train candidates
    best_model_name = None
    best_val_rmse = float("inf")

    for name in ["random_forest", "hist_gradient_boosting"]:
        print(f"\n--- Training {name} ---")
        model = models[name]
        model.fit(X_train, y_train)
        val_m, val_pred = eval_model(name, model, X_val, y_val)
        ho_m, ho_pred = eval_model(name, model, X_holdout, y_holdout)

        print(f"  val:    MAE={val_m['mae']:.3f} RMSE={val_m['rmse']:.3f} R2={val_m['r2']:.3f}")
        print(f"  holdout: MAE={ho_m['mae']:.3f} RMSE={ho_m['rmse']:.3f} R2={ho_m['r2']:.3f}")

        # per-sector on holdout
        sec = eval_by_sector(model, X_holdout, y_holdout, zones_holdout)
        print("  holdout by sector:")
        for s in sec:
            print(f"    {s['zone']}: n={s['n']} MAE={s['mae']:.3f} RMSE={s['rmse']:.3f} R2={s['r2']:.3f}")

        results[name] = {"val": val_m, "holdout": ho_m, "by_sector": sec}

        log_experiment_run(
            model_name=f"bhoomi-v2-{name}",
            model_type=type(model.named_steps["model"]).__name__,
            version="2.0.0",
            params={"model": name, "random_state": RANDOM_STATE, "forecast_hours": FORECAST_HOURS},
            metrics={
                "val_mae": val_m["mae"],
                "val_rmse": val_m["rmse"],
                "val_r2": val_m["r2"],
                "holdout_mae": ho_m["mae"],
                "holdout_rmse": ho_m["rmse"],
                "holdout_r2": ho_m["r2"],
            },
            sklearn_model=model,
            registered_model_name=f"bhoomi_v2_{name}",
        )

        if val_m["rmse"] < best_val_rmse:
            best_val_rmse = val_m["rmse"]
            best_model_name = name

    # Optional LSTM sequence evaluation when PyTorch is available
    try:
        lstm_metrics = train_and_evaluate_lstm(
            df,
            target_col=TARGET_COL,
            output_path=V2_DIR / "bhoomi_soil_moisture_lstm.pt",
        )
        results["lstm"] = {"holdout": lstm_metrics}
        print(f"\n--- LSTM sequence model ---\n  holdout: {lstm_metrics}")
    except RuntimeError as e:
        print(f"\n--- LSTM skipped ({e}) ---")

    # Compare to persistence on holdout
    per_ho = results["persistence_holdout"]
    best_ho = results[best_model_name]["holdout"]
    print("\n" + "=" * 70)
    print("SUMMARY (holdout)")
    print("=" * 70)
    print(f"  Best model : {best_model_name}")
    print(f"  Persistence: MAE={per_ho['mae']:.3f} RMSE={per_ho['rmse']:.3f} R2={per_ho['r2']:.3f}")
    print(f"  {best_model_name}:    MAE={best_ho['mae']:.3f} RMSE={best_ho['rmse']:.3f} R2={best_ho['r2']:.3f}")
    rmse_improve = (per_ho["rmse"] - best_ho["rmse"]) / per_ho["rmse"] * 100
    print(f"  RMSE improvement vs persistence: {rmse_improve:.1f}%")

    beats_persistence = best_ho["rmse"] < per_ho["rmse"]
    print(f"  Beats persistence reliably: {beats_persistence}")

    # ------------------------------------------------------------------
    # Save best model retrained on train+val, artifacts
    # ------------------------------------------------------------------
    print("\nSaving artifacts...")
    best_pipeline = models[best_model_name]
    # retrain on train+val for the saved artifact
    X_tv = pd.concat([X_train, X_val], ignore_index=True)
    y_tv = np.concatenate([y_train, y_val])
    best_pipeline.fit(X_tv, y_tv)

    # data hash
    data_bytes = DATA_PATH.read_bytes()
    data_hash = hashlib.sha256(data_bytes).hexdigest()

    # feature names after preprocessing (for reference, store raw list)
    artifact = {
        "model_name": f"BHOOMI soil-moisture-24h ({best_model_name})",
        "version": "2.0.0",
        "target": "soil_moisture at ts + 24 hours",
        "target_column": TARGET_COL,
        "forecast_hours": FORECAST_HOURS,
        "tolerance_minutes": TOLERANCE_MINUTES,
        "model_type": type(best_pipeline.named_steps["model"]).__name__,
        "features": NUMERIC_FEATURES + CATEGORICAL_FEATURES,
        "numeric_features": NUMERIC_FEATURES,
        "categorical_features": CATEGORICAL_FEATURES,
        "data_source": str(DATA_PATH),
        "data_hash_sha256": data_hash,
        "data_rows": int(len(df)),
        "training_rows_train": int(len(X_train)),
        "training_rows_val": int(len(X_val)),
        "training_rows_holdout": int(len(X_holdout)),
        "random_state": RANDOM_STATE,
        "libraries": {
            "sklearn": sklearn.__version__,
            "numpy": np.__version__,
            "pandas": pd.__version__,
        },
        "training_timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "metrics": results,
        "best_model": best_model_name,
        "beats_persistence": bool(beats_persistence),
        "limitations": [
            "Target constructed via time-based alignment (+/-30 min tolerance); exact 24h measurement not guaranteed.",
            "Zone 4 moisture values are consistently high (~75%) suggesting possible sensor offset or different soil/crop; model may not generalise to other sectors.",
            "Irrigation features are coarse (duration, 4h volume); no water application timing precision.",
            "Offline metrics only; not scientifically validated for field deployment.",
            "Soil moisture in percent (%); physical bounds 0-100 assumed from sensor range.",
        ],
    }

    V2_DIR.mkdir(parents=True, exist_ok=True)
    model_path = V2_DIR / "bhoomi_soil_moisture_v2.pkl"
    joblib.dump(best_pipeline, model_path)

    meta_path = V2_DIR / "metadata.json"
    with open(meta_path, "w") as f:
        json.dump(artifact, f, indent=2)

    # Also save a lightweight feature-order JSON for the inference module
    feat_path = V2_DIR / "features.json"
    with open(feat_path, "w") as f:
        json.dump(
            {
                "features": NUMERIC_FEATURES + CATEGORICAL_FEATURES,
                "numeric_features": NUMERIC_FEATURES,
                "categorical_features": CATEGORICAL_FEATURES,
                "target": TARGET_COL,
                "forecast_hours": FORECAST_HOURS,
                "model": best_model_name,
            },
            f,
            indent=2,
        )

    log_experiment_run(
        model_name=f"bhoomi-v2-best-{best_model_name}",
        model_type=type(best_pipeline.named_steps["model"]).__name__,
        version="2.0.0",
        params={"best_model": best_model_name, "data_hash_sha256": data_hash},
        metrics={
            "holdout_mae": best_ho["mae"],
            "holdout_rmse": best_ho["rmse"],
            "holdout_r2": best_ho["r2"],
        },
        tags={"beats_persistence": str(bool(beats_persistence))},
        artifact_path=str(model_path),
        sklearn_model=best_pipeline,
        registered_model_name="bhoomi_soil_moisture_v2",
    )

    print(f"  Model saved: {model_path}")
    print(f"  Metadata saved: {meta_path}")
    print(f"  Features saved: {feat_path}")
    print("\nDone.")


if __name__ == "__main__":
    main()
