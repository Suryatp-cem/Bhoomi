"""BHOOMI Multi-Model Training, Evaluation & MLflow Tracking Pipeline.

Trains and evaluates Random Forest, Gradient Boosting (HistGradientBoosting &
LightGBM), and PyTorch LSTM on BHOOMI field-level irrigation history
(data/sample_irrigation_dataset.csv by default) for irrigation volume prediction
(`water_mm`), logging all parameters, metrics, artifacts, and model versions to
MLflow (ml-model/mlflow.db) and ml-model/mlflow_runs.json.

Run with:
  ./ml-service/.venv-mlops/bin/python ml-service/train_all_models.py
"""

from __future__ import annotations

import hashlib
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")

import joblib
import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

from model_registry import log_experiment_run

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DATA_PATH = PROJECT_ROOT / "data" / "sample_irrigation_dataset.csv"
OUT_DIR = PROJECT_ROOT / "ml-model" / "v2"
OUT_DIR.mkdir(parents=True, exist_ok=True)

NUMERIC_FEATURES = [
    "soil_moisture_pct",
    "soil_temp_c",
    "air_temp_c",
    "humidity_pct",
    "rain_mm",
    "rain_forecast_mm",
    "wind_ms",
    "pressure_hpa",
    "days_since_irrigation",
    "soil_moisture_lag1",
    "soil_moisture_lag2",
    "soil_moisture_diff1",
    "water_past_3d",
    "temp_gap",
    "month",
    "day_of_year",
]
CATEGORICAL_FEATURES = ["crop", "growth_stage", "soil_type"]
TARGET_COL = "water_mm"
SEQ_LEN = 14
RANDOM_STATE = 42


def prepare_dataset(csv_path: Path) -> pd.DataFrame:
    df = pd.read_csv(csv_path)
    df["ts"] = pd.to_datetime(df["date"])
    df["field_key"] = df["crop"].astype(str) + "|" + df["growth_stage"].astype(str) + "|" + df["soil_type"].astype(str)
    df = df.sort_values(["field_key", "ts"]).reset_index(drop=True)

    df["soil_moisture_lag1"] = df.groupby("field_key")["soil_moisture_pct"].shift(1)
    df["soil_moisture_lag2"] = df.groupby("field_key")["soil_moisture_pct"].shift(2)
    df["soil_moisture_diff1"] = df["soil_moisture_pct"] - df["soil_moisture_lag1"]
    df["water_past_3d"] = (
        df.groupby("field_key")["water_mm"]
        .transform(lambda s: s.shift(1).rolling(3, min_periods=1).sum())
        .fillna(0.0)
    )
    df["temp_gap"] = df["air_temp_c"] - df["soil_temp_c"]
    df["month"] = df["ts"].dt.month
    df["day_of_year"] = df["ts"].dt.day_of_year

    df = df.dropna(subset=["soil_moisture_lag1", "soil_moisture_lag2", TARGET_COL]).reset_index(drop=True)
    return df


def build_sequences(df: pd.DataFrame, seq_len: int = SEQ_LEN):
    seq_cols = [
        "soil_moisture_pct",
        "soil_temp_c",
        "air_temp_c",
        "humidity_pct",
        "rain_mm",
        "rain_forecast_mm",
        "wind_ms",
        "pressure_hpa",
        "days_since_irrigation",
        "water_past_3d",
        "temp_gap",
    ]
    seqs: List[np.ndarray] = []
    targets: List[float] = []
    timestamps: List[pd.Timestamp] = []
    for _, g in df.groupby("field_key", sort=False):
        g = g.sort_values("ts").reset_index(drop=True)
        vals = g[seq_cols].ffill().bfill().fillna(0.0).to_numpy(dtype=np.float32)
        ys = g[TARGET_COL].to_numpy(dtype=np.float32)
        ts_arr = g["ts"].to_numpy()
        for end_idx in range(seq_len - 1, len(g)):
            seqs.append(vals[end_idx - seq_len + 1 : end_idx + 1])
            targets.append(float(ys[end_idx]))
            timestamps.append(pd.Timestamp(ts_arr[end_idx]))
    return np.stack(seqs, axis=0), np.asarray(targets, dtype=np.float32), np.asarray(timestamps), seq_cols


def evaluate_predictions(y_true: np.ndarray, y_pred: np.ndarray) -> Dict[str, float]:
    return {
        "mae": float(mean_absolute_error(y_true, y_pred)),
        "rmse": float(np.sqrt(mean_squared_error(y_true, y_pred))),
        "r2": float(r2_score(y_true, y_pred)),
    }


def train_lstm_model(df: pd.DataFrame) -> Dict[str, Any]:
    import torch
    import torch.nn as nn
    from torch.utils.data import DataLoader, TensorDataset

    torch.set_num_threads(1)
    X_seq, y_seq, ts_seq, seq_cols = build_sequences(df, seq_len=SEQ_LEN)
    order = np.argsort(ts_seq)
    X_seq, y_seq = X_seq[order], y_seq[order]

    n = len(X_seq)
    n_train = int(n * 0.65)
    n_val = int(n * 0.80)
    X_tr, y_tr = X_seq[:n_train], y_seq[:n_train]
    X_va, y_va = X_seq[n_train:n_val], y_seq[n_train:n_val]
    X_ho, y_ho = X_seq[n_val:], y_seq[n_val:]

    mean = X_tr.mean(axis=(0, 1), keepdims=True)
    std = np.where(X_tr.std(axis=(0, 1), keepdims=True) < 1e-6, 1.0, X_tr.std(axis=(0, 1), keepdims=True))
    X_tr_n = (X_tr - mean) / std
    X_va_n = (X_va - mean) / std
    X_ho_n = (X_ho - mean) / std

    class IrrigationVolumeLSTM(nn.Module):
        def __init__(self, in_dim: int, hid: int = 48) -> None:
            super().__init__()
            self.lstm = nn.LSTM(in_dim, hid, num_layers=2, batch_first=True, dropout=0.1)
            self.head = nn.Sequential(nn.Linear(hid, 1), nn.ReLU())

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            out, _ = self.lstm(x)
            return self.head(out[:, -1, :]).squeeze(-1)

    torch.manual_seed(RANDOM_STATE)
    model = IrrigationVolumeLSTM(len(seq_cols))
    opt = torch.optim.Adam(model.parameters(), lr=2e-3)
    loss_fn = nn.MSELoss()
    loader = DataLoader(TensorDataset(torch.from_numpy(X_tr_n), torch.from_numpy(y_tr)), batch_size=32, shuffle=True)

    best_val_rmse = float("inf")
    best_state = None
    epochs = 35
    for _ in range(epochs):
        model.train()
        for xb, yb in loader:
            opt.zero_grad()
            loss = loss_fn(model(xb), yb)
            loss.backward()
            opt.step()
        model.eval()
        with torch.no_grad():
            va_pred = model(torch.from_numpy(X_va_n)).numpy()
            va_rmse = float(np.sqrt(mean_squared_error(y_va, va_pred)))
            if va_rmse < best_val_rmse:
                best_val_rmse = va_rmse
                best_state = {k: v.clone() for k, v in model.state_dict().items()}

    if best_state is not None:
        model.load_state_dict(best_state)
    model.eval()
    with torch.no_grad():
        va_pred = model(torch.from_numpy(X_va_n)).numpy()
        ho_pred = model(torch.from_numpy(X_ho_n)).numpy()

    val_m = evaluate_predictions(y_va, va_pred)
    ho_m = evaluate_predictions(y_ho, ho_pred)

    lstm_path = OUT_DIR / "bhoomi_irrigation_volume_lstm.pt"
    torch.save(
        {
            "state_dict": model.state_dict(),
            "features": seq_cols,
            "seq_len": SEQ_LEN,
            "mean": mean.tolist(),
            "std": std.tolist(),
            "target": TARGET_COL,
        },
        lstm_path,
    )
    return {"val": val_m, "holdout": ho_m, "artifact": str(lstm_path), "epochs": epochs, "seq_len": SEQ_LEN}


def main() -> None:
    df = prepare_dataset(DATA_PATH)
    data_hash = hashlib.sha256(DATA_PATH.read_bytes()).hexdigest()

    df_sorted = df.sort_values("ts").reset_index(drop=True)
    n = len(df_sorted)
    n_train = int(n * 0.65)
    n_val = int(n * 0.80)
    train_df = df_sorted.iloc[:n_train]
    val_df = df_sorted.iloc[n_train:n_val]
    holdout_df = df_sorted.iloc[n_val:]

    X_train, y_train = train_df[NUMERIC_FEATURES + CATEGORICAL_FEATURES], train_df[TARGET_COL].to_numpy()
    X_val, y_val = val_df[NUMERIC_FEATURES + CATEGORICAL_FEATURES], val_df[TARGET_COL].to_numpy()
    X_holdout, y_holdout = holdout_df[NUMERIC_FEATURES + CATEGORICAL_FEATURES], holdout_df[TARGET_COL].to_numpy()

    preprocessor = ColumnTransformer(
        transformers=[
            ("num", SimpleImputer(strategy="median"), NUMERIC_FEATURES),
            ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), CATEGORICAL_FEATURES),
        ]
    )

    tabular_models = {
        "random_forest": Pipeline(
            [
                ("prep", preprocessor),
                ("model", RandomForestRegressor(n_estimators=200, min_samples_leaf=3, random_state=RANDOM_STATE, n_jobs=1)),
            ]
        ),
        "hist_gradient_boosting": Pipeline(
            [
                ("prep", preprocessor),
                ("model", HistGradientBoostingRegressor(max_iter=300, learning_rate=0.05, random_state=RANDOM_STATE)),
            ]
        ),
        "lightgbm": Pipeline(
            [
                ("prep", preprocessor),
                ("model", LGBMRegressor(n_estimators=300, learning_rate=0.05, random_state=RANDOM_STATE, n_jobs=1, verbose=-1)),
            ]
        ),
    }

    summary: Dict[str, Any] = {
        "dataset": str(DATA_PATH),
        "data_hash_sha256": data_hash,
        "rows": int(len(df_sorted)),
        "target": TARGET_COL,
        "trained_at_utc": datetime.now(timezone.utc).isoformat(),
        "models": {},
    }

    for name, pipe in tabular_models.items():
        pipe.fit(X_train, y_train)
        val_m = evaluate_predictions(y_val, pipe.predict(X_val))
        ho_m = evaluate_predictions(y_holdout, pipe.predict(X_holdout))
        art_path = OUT_DIR / f"bhoomi_volume_{name}.pkl"
        joblib.dump(pipe, art_path)

        run_entry = log_experiment_run(
            model_name=f"bhoomi-volume-{name}",
            model_type=type(pipe.named_steps["model"]).__name__,
            version="2.1.0",
            params={"model": name, "data_hash_sha256": data_hash[:12], "rows": len(df_sorted)},
            metrics={
                "val_mae": val_m["mae"],
                "val_rmse": val_m["rmse"],
                "val_r2": val_m["r2"],
                "holdout_mae": ho_m["mae"],
                "holdout_rmse": ho_m["rmse"],
                "holdout_r2": ho_m["r2"],
            },
            tags={"task": "irrigation_volume_prediction", "framework": "scikit-learn"},
            artifact_path=str(art_path),
            sklearn_model=pipe,
            registered_model_name=f"bhoomi_volume_{name}",
        )
        summary["models"][name] = {
            "val": val_m,
            "holdout": ho_m,
            "artifact": str(art_path),
            "mlflow_run_id": run_entry["run_id"],
            "mlflow_logged": run_entry["mlflow_logged"],
            "registered_version": run_entry.get("registered_version"),
        }
        print(f"[{name}] val_rmse={val_m['rmse']:.3f} holdout_rmse={ho_m['rmse']:.3f} holdout_r2={ho_m['r2']:.3f} mlflow={run_entry['mlflow_logged']}")

    lstm_res = train_lstm_model(df_sorted)
    lstm_run = log_experiment_run(
        model_name="bhoomi-volume-lstm",
        model_type="PyTorchLSTM",
        version="2.1.0-lstm",
        params={"model": "lstm", "seq_len": lstm_res["seq_len"], "epochs": lstm_res["epochs"], "data_hash_sha256": data_hash[:12]},
        metrics={
            "val_mae": lstm_res["val"]["mae"],
            "val_rmse": lstm_res["val"]["rmse"],
            "val_r2": lstm_res["val"]["r2"],
            "holdout_mae": lstm_res["holdout"]["mae"],
            "holdout_rmse": lstm_res["holdout"]["rmse"],
            "holdout_r2": lstm_res["holdout"]["r2"],
        },
        tags={"task": "irrigation_volume_prediction", "framework": "pytorch"},
        artifact_path=lstm_res["artifact"],
        registered_model_name="bhoomi_volume_lstm",
    )
    summary["models"]["lstm"] = {
        "val": lstm_res["val"],
        "holdout": lstm_res["holdout"],
        "artifact": lstm_res["artifact"],
        "mlflow_run_id": lstm_run["run_id"],
        "mlflow_logged": lstm_run["mlflow_logged"],
        "registered_version": lstm_run.get("registered_version"),
    }
    print(f"[lstm] val_rmse={lstm_res['val']['rmse']:.3f} holdout_rmse={lstm_res['holdout']['rmse']:.3f} holdout_r2={lstm_res['holdout']['r2']:.3f} mlflow={lstm_run['mlflow_logged']}")

    eval_path = OUT_DIR / "multi_model_evaluation.json"
    eval_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(f"Saved evaluation summary to {eval_path}")


if __name__ == "__main__":
    main()
