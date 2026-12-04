"""BHOOMI LSTM sequence model training & evaluation pipeline.

Builds sliding-window time-series sequences (past `seq_len` steps per zone)
combining soil moisture, soil temperature, weather forecasts, and past irrigation
usage, trains a PyTorch LSTM regressor for 24h moisture / irrigation volume
prediction, evaluates MAE/RMSE/R2 against the chronological holdout, and logs
versioned metrics via `model_registry.py` (MLflow).

Requires PyTorch (`pip install -r requirements-mlops.txt`).
"""

from __future__ import annotations

from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
import pandas as pd

from model_registry import log_experiment_run

SEQUENCE_FEATURES = [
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
    "irrigation_duration_minutes",
    "water_vol_past_4h",
]


def build_sequences(
    df: pd.DataFrame,
    feature_cols: List[str],
    target_col: str,
    seq_len: int = 24,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Create sliding-window (N, seq_len, F) sequences grouped by zone_id."""
    if seq_len < 2:
        raise ValueError("seq_len must be >= 2")

    sequences: List[np.ndarray] = []
    targets: List[float] = []
    timestamps: List[pd.Timestamp] = []

    ordered = df.sort_values(["zone_id", "ts"]).reset_index(drop=True)
    for _, group in ordered.groupby("zone_id", sort=False):
        g = group.sort_values("ts").reset_index(drop=True)
        if len(g) < seq_len:
            continue
        vals = g[feature_cols].ffill().bfill().fillna(0.0).to_numpy(dtype=np.float32)
        ys = g[target_col].to_numpy(dtype=np.float32)
        ts_arr = g["ts"].to_numpy()
        for end_idx in range(seq_len - 1, len(g)):
            y_val = ys[end_idx]
            if not np.isfinite(y_val):
                continue
            start_idx = end_idx - seq_len + 1
            sequences.append(vals[start_idx : end_idx + 1])
            targets.append(float(y_val))
            timestamps.append(pd.Timestamp(ts_arr[end_idx]))

    if not sequences:
        return (
            np.empty((0, seq_len, len(feature_cols)), dtype=np.float32),
            np.empty((0,), dtype=np.float32),
            np.empty((0,), dtype="datetime64[ns]"),
        )
    return np.stack(sequences, axis=0), np.asarray(targets, dtype=np.float32), np.asarray(timestamps)


def train_and_evaluate_lstm(
    df: pd.DataFrame,
    target_col: str = "target_24h",
    seq_len: int = 24,
    epochs: int = 20,
    batch_size: int = 64,
    lr: float = 1e-3,
    hidden_size: int = 64,
    output_path: Path | None = None,
) -> Dict[str, float]:
    """Train and evaluate an LSTM sequence model on chronological splits."""
    try:
        import torch
        import torch.nn as nn
        from torch.utils.data import DataLoader, TensorDataset
    except ImportError as exc:
        raise RuntimeError(
            "PyTorch is not installed in this Python environment. "
            "Install optional MLops/DL packages via: pip install -r requirements-mlops.txt"
        ) from exc

    X_seq, y_seq, ts_seq = build_sequences(df, SEQUENCE_FEATURES, target_col, seq_len=seq_len)
    if len(X_seq) < 50:
        raise ValueError(f"Insufficient sequence samples ({len(X_seq)}) for LSTM training.")

    order = np.argsort(ts_seq)
    X_seq, y_seq = X_seq[order], y_seq[order]

    n = len(X_seq)
    n_train = int(n * 0.65)
    n_val = int(n * 0.80)

    X_train, y_train = X_seq[:n_train], y_seq[:n_train]
    X_val, y_val = X_seq[n_train:n_val], y_seq[n_train:n_val]
    X_test, y_test = X_seq[n_val:], y_seq[n_val:]

    mean = X_train.mean(axis=(0, 1), keepdims=True)
    std = np.where(X_train.std(axis=(0, 1), keepdims=True) < 1e-6, 1.0, X_train.std(axis=(0, 1), keepdims=True))
    X_train_n = (X_train - mean) / std
    X_val_n = (X_val - mean) / std
    X_test_n = (X_test - mean) / std

    class IrrigationLSTM(nn.Module):
        def __init__(self, in_dim: int, hid: int) -> None:
            super().__init__()
            self.lstm = nn.LSTM(in_dim, hid, num_layers=2, batch_first=True, dropout=0.1)
            self.head = nn.Linear(hid, 1)

        def forward(self, x: "torch.Tensor") -> "torch.Tensor":
            out, _ = self.lstm(x)
            return self.head(out[:, -1, :]).squeeze(-1)

    torch.manual_seed(42)
    model = IrrigationLSTM(len(SEQUENCE_FEATURES), hidden_size)
    optimizer = torch.optim.Adam(model.parameters(), lr=lr)
    loss_fn = nn.MSELoss()

    train_loader = DataLoader(
        TensorDataset(torch.from_numpy(X_train_n), torch.from_numpy(y_train)),
        batch_size=batch_size,
        shuffle=True,
    )

    best_val_rmse = float("inf")
    best_state = None
    for _ in range(epochs):
        model.train()
        for xb, yb in train_loader:
            optimizer.zero_grad()
            pred = model(xb)
            loss = loss_fn(pred, yb)
            loss.backward()
            optimizer.step()

        model.eval()
        with torch.no_grad():
            val_pred = model(torch.from_numpy(X_val_n)).numpy()
            val_rmse = float(np.sqrt(np.mean((y_val - val_pred) ** 2)))
            if val_rmse < best_val_rmse:
                best_val_rmse = val_rmse
                best_state = {k: v.clone() for k, v in model.state_dict().items()}

    if best_state is not None:
        model.load_state_dict(best_state)

    model.eval()
    with torch.no_grad():
        ho_pred = model(torch.from_numpy(X_test_n)).numpy()

    mae = float(np.mean(np.abs(y_test - ho_pred)))
    rmse = float(np.sqrt(np.mean((y_test - ho_pred) ** 2)))
    ss_res = float(np.sum((y_test - ho_pred) ** 2))
    ss_tot = float(np.sum((y_test - np.mean(y_test)) ** 2))
    r2 = 1.0 - (ss_res / ss_tot) if ss_tot > 0 else 0.0

    saved_path = None
    if output_path is not None:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        torch.save(
            {
                "state_dict": model.state_dict(),
                "features": SEQUENCE_FEATURES,
                "seq_len": seq_len,
                "mean": mean.tolist(),
                "std": std.tolist(),
            },
            output_path,
        )
        saved_path = str(output_path)

    metrics = {
        "val_rmse": best_val_rmse,
        "holdout_mae": mae,
        "holdout_rmse": rmse,
        "holdout_r2": r2,
    }
    log_experiment_run(
        model_name="bhoomi-lstm-24h",
        model_type="PyTorchLSTM",
        version="2.0.0-lstm",
        params={"seq_len": seq_len, "epochs": epochs, "hidden_size": hidden_size, "lr": lr},
        metrics=metrics,
        artifact_path=saved_path,
        registered_model_name="bhoomi_soil_moisture_lstm",
    )
    return metrics
