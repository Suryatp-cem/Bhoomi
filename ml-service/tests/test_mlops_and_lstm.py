"""Tests for LSTM sequence construction and MLflow version ledger."""

import sys
from pathlib import Path

import numpy as np
import pandas as pd

ML_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ML_DIR))

import model_registry  # noqa: E402
from train_lstm import SEQUENCE_FEATURES, build_sequences  # noqa: E402


def test_build_sequences_shapes_and_grouping():
    rows = []
    base = pd.Timestamp("2026-01-01T00:00:00Z")
    for zone in ("Zone 1", "Zone 2"):
        for step in range(30):
            row = {
                "zone_id": zone,
                "ts": base + pd.Timedelta(minutes=10 * step),
                "target_24h": 40.0 + step * 0.1,
            }
            for idx, col in enumerate(SEQUENCE_FEATURES):
                row[col] = float(step + idx)
            rows.append(row)
    df = pd.DataFrame(rows)
    X_seq, y_seq, ts_seq = build_sequences(df, SEQUENCE_FEATURES, "target_24h", seq_len=12)
    # 30 steps per zone with seq_len=12 -> 19 sequences per zone = 38 total
    assert X_seq.shape == (38, 12, len(SEQUENCE_FEATURES))
    assert y_seq.shape == (38,)
    assert ts_seq.shape == (38,)
    assert np.isfinite(X_seq).all()


def test_model_registry_ledger_roundtrip(tmp_path, monkeypatch):
    ledger_file = tmp_path / "mlflow_runs.json"
    monkeypatch.setattr(model_registry, "LEDGER_PATH", ledger_file)
    entry = model_registry.log_experiment_run(
        model_name="bhoomi-test-model",
        model_type="RandomForestRegressor",
        version="2.0.0-test",
        params={"n_estimators": 200},
        metrics={"holdout_rmse": 1.25, "holdout_r2": 0.96},
        registered_model_name="bhoomi_test",
    )
    assert entry["version"] == "2.0.0-test"
    listed = model_registry.list_model_versions()
    assert listed["ok"] is True
    assert listed["run_count"] == 1
    assert listed["runs"][0]["metrics"]["holdout_rmse"] == 1.25
