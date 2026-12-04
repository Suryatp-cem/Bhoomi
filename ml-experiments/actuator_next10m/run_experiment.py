#!/usr/bin/env python3
"""
Offline experiment: predict next-10-minute irrigation actuator activity (Arnesano merged dataset).
Target: y_next10(t) = 1 if irrigation_duration_minutes(t+1) > 0 else 0.
This predicts actuator activity, NOT agronomic irrigation need.
"""
from __future__ import annotations

import json
import math
import os
import warnings
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Tuple

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.impute import SimpleImputer
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

warnings.filterwarnings("ignore")

ROOT = Path(__file__).resolve().parents[2]
SRC_DIR = Path("/Users/suryatp/Downloads/Soil Moisture, Irrigation Actuator and Weather Dat/02_processed_data/merged")
OUT_DIR = ROOT / "ml-experiments" / "actuator_next10m"
ARTIFACT_DIR = ROOT / "ml-model"

SECTORS = [1, 2, 3, 4, 5]
TEN_MIN = pd.Timedelta(minutes=10)

# Features available at or before t (no future-derived columns)
NUMERIC_FEATURES = [
    "irrigation_duration_minutes",  # current actuator state intensity at t
    "liters_total",                 # current applied water at t
    "water_vol_past_4h",            # backward rolling sum of liters_total over past 24 bins incl t
    "irrig_any_past_1h",            # any irrigation in past 6 bins incl t
    "weather_temp",
    "weather_humidity",
    "weather_rain",
    "weather_pressure",
    "weather_wind_speed",
    "weather_radiation",
    "soil_temperature_0-7cm",
    "soil_temperature_7-18cm",
    "ec",
    "ph",
    "soil_moisture",
    "hour",
    "month",
    "dayofyear",
    "dow",
]
CATEGORICAL_FEATURES = ["sector"]
FEATURES = NUMERIC_FEATURES + CATEGORICAL_FEATURES
TARGET = "y_next10_actuator_active"


def load_and_prepare() -> Tuple[pd.DataFrame, Dict[str, Any]]:
    frames = []
    prep_stats = {"sectors": {}, "source_files": [], "dropped_non_10min_transitions": 0, "dropped_final_rows": 0}
    for s in SECTORS:
        path = SRC_DIR / f"dataset_zone_{s}.csv"
        prep_stats["source_files"].append(str(path))
        df = pd.read_csv(path)
        df["ts"] = pd.to_datetime(df["ts"])
        df = df.sort_values("ts").reset_index(drop=True)
        df["sector"] = str(s)  # categorical label for one-hot; original is sector id
        n0 = len(df)
        # compute diffs to next
        dt_next = df["ts"].shift(-1) - df["ts"]
        # target only where next interval is exactly 10 minutes
        valid_next = dt_next == TEN_MIN
        df[TARGET] = np.where(valid_next, (df["irrigation_duration_minutes"].shift(-1) > 0).astype(int), np.nan)
        # exclude final row of each sector and any row whose next step is not exactly 10 min
        dropped_final = 1  # last row has no next
        dropped_non10 = int((~valid_next).sum() - 1)  # minus final
        if dropped_non10 < 0:
            dropped_non10 = 0
        prep_stats["sectors"][s] = {
            "raw_rows": n0,
            "time_range": [str(df["ts"].min()), str(df["ts"].max())],
            "dropped_final_row": 1,
            "dropped_non_10min_next_interval_rows": dropped_non10,
            "ts_diff_counts": {str(k): int(v) for k, v in dt_next.value_counts(dropna=False).head(10).items()},
        }
        prep_stats["dropped_final_rows"] += 1
        prep_stats["dropped_non_10min_transitions"] += dropped_non10
        # backward-looking features (safe, at/before t)
        df["water_vol_past_4h"] = df["liters_total"].rolling(window=24, min_periods=1).sum()
        df["irrig_any_past_1h"] = (df["irrigation_duration_minutes"].rolling(window=6, min_periods=1).max() > 0).astype(int)
        df["hour"] = df["ts"].dt.hour
        df["month"] = df["ts"].dt.month
        df["dayofyear"] = df["ts"].dt.dayofyear
        df["dow"] = df["ts"].dt.dayofweek
        # keep only rows with valid target
        df = df[df[TARGET].notna()].copy()
        df[TARGET] = df[TARGET].astype(int)
        prep_stats["sectors"][s]["usable_rows"] = len(df)
        prep_stats["sectors"][s]["positives"] = int(df[TARGET].sum())
        prep_stats["sectors"][s]["negatives"] = int((df[TARGET] == 0).sum())
        prep_stats["sectors"][s]["positive_rate"] = float(df[TARGET].mean()) if len(df) else None
        frames.append(df)
    data = pd.concat(frames, ignore_index=True)
    # sanity: no target leakage columns used
    leaky_candidates = {"target_point_24h", "target_mean_24h", "water_vol_to_24h", "real_moisture_delta", "y_next10", "y_next10_actuator_active"}
    used = set(FEATURES)
    prep_stats["leaky_columns_in_features"] = sorted(list(used & leaky_candidates))
    prep_stats["total_rows"] = len(data)
    prep_stats["total_positives"] = int(data[TARGET].sum())
    prep_stats["total_negatives"] = int((data[TARGET] == 0).sum())
    prep_stats["overall_positive_rate"] = float(data[TARGET].mean())
    # null rates
    null_rates = {}
    for c in FEATURES:
        if c in data.columns:
            null_rates[c] = float(data[c].isna().mean())
    prep_stats["feature_null_rates"] = null_rates
    return data, prep_stats


def make_pipeline() -> Pipeline:
    num_pipe = Pipeline([("imputer", SimpleImputer(strategy="median"))])
    cat_pipe = Pipeline([
        ("imputer", SimpleImputer(strategy="most_frequent")),
        ("onehot", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
    ])
    pre = ColumnTransformer([
        ("num", num_pipe, NUMERIC_FEATURES),
        ("cat", cat_pipe, CATEGORICAL_FEATURES),
    ])
    clf = HistGradientBoostingClassifier(
        max_depth=6,
        learning_rate=0.05,
        max_iter=200,
        random_state=42,
    )
    return Pipeline([("pre", pre), ("clf", clf)])


def safe_metrics(y_true: np.ndarray, y_pred: np.ndarray, y_score: np.ndarray | None = None) -> Dict[str, Any]:
    tn, fp, fn, tp = confusion_matrix(y_true, y_pred, labels=[0, 1]).ravel()
    out = {
        "n": int(len(y_true)),
        "positives": int(np.sum(y_true == 1)),
        "negatives": int(np.sum(y_true == 0)),
        "positive_rate": float(np.mean(y_true)) if len(y_true) else None,
        "precision": float(precision_score(y_true, y_pred, zero_division=0)),
        "recall": float(recall_score(y_true, y_pred, zero_division=0)),
        "f1": float(f1_score(y_true, y_pred, zero_division=0)),
        "accuracy": float(accuracy_score(y_true, y_pred)),
        "confusion_matrix": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
    }
    if y_score is not None:
        try:
            out["roc_auc"] = float(roc_auc_score(y_true, y_score)) if len(np.unique(y_true)) > 1 else None
        except Exception:
            out["roc_auc"] = None
        try:
            out["pr_auc"] = float(average_precision_score(y_true, y_score)) if np.sum(y_true == 1) > 0 else None
        except Exception:
            out["pr_auc"] = None
    else:
        out["roc_auc"] = None
        out["pr_auc"] = None
    out["meaningful"] = bool(out["positives"] > 0 and out["negatives"] > 0)
    return out


def select_threshold(y_val: np.ndarray, scores_val: np.ndarray) -> Tuple[float, Dict[str, Any]]:
    # choose threshold on validation only maximizing F1; fallback 0.5
    best_t = 0.5
    best_f1 = -1.0
    best = None
    candidates = np.unique(np.quantile(scores_val, np.linspace(0, 1, 101)))
    candidates = np.unique(np.concatenate([candidates, np.array([0.5])]))
    for t in candidates:
        pred = (scores_val >= t).astype(int)
        f1 = f1_score(y_val, pred, zero_division=0)
        if f1 > best_f1:
            best_f1 = f1
            best_t = float(t)
            best = {"threshold": float(t), "f1": float(f1)}
    if best is None:
        best = {"threshold": 0.5, "f1": float(f1_score(y_val, (scores_val >= 0.5).astype(int), zero_division=0))}
        best_t = 0.5
    return best_t, best


def per_group_metrics(df: pd.DataFrame, y_true: np.ndarray, y_pred: np.ndarray, y_score: np.ndarray, group_col: str) -> Dict[str, Any]:
    out = {}
    for g, idx in df.groupby(group_col).indices.items():
        idx = np.array(list(idx))
        yt = y_true[idx]
        yp = y_pred[idx]
        ys = y_score[idx]
        out[str(g)] = safe_metrics(yt, yp, ys)
    return out


def run_window(data: pd.DataFrame, train_end: pd.Timestamp, val_end: pd.Timestamp, test_end: pd.Timestamp, name: str) -> Dict[str, Any]:
    # splits are chronological by global timestamp (all sectors share timeline)
    train = data[data["ts"] <= train_end].copy()
    val = data[(data["ts"] > train_end) & (data["ts"] <= val_end)].copy()
    test = data[(data["ts"] > val_end) & (data["ts"] <= test_end)].copy()
    info = {
        "name": name,
        "train_range": [str(train["ts"].min()) if len(train) else None, str(train["ts"].max()) if len(train) else None],
        "val_range": [str(val["ts"].min()) if len(val) else None, str(val["ts"].max()) if len(val) else None],
        "test_range": [str(test["ts"].min()) if len(test) else None, str(test["ts"].max()) if len(test) else None],
        "counts": {
            "train": {"n": int(len(train)), "pos": int(train[TARGET].sum()) if len(train) else 0, "rate": float(train[TARGET].mean()) if len(train) else None},
            "val": {"n": int(len(val)), "pos": int(val[TARGET].sum()) if len(val) else 0, "rate": float(val[TARGET].mean()) if len(val) else None},
            "test": {"n": int(len(test)), "pos": int(test[TARGET].sum()) if len(test) else 0, "rate": float(test[TARGET].mean()) if len(test) else None},
        },
    }
    # viability checks
    reasons = []
    if len(train) == 0 or len(val) == 0 or len(test) == 0:
        reasons.append("empty_split")
    if len(val) and (val[TARGET].sum() == 0 or val[TARGET].sum() == len(val)):
        reasons.append("val_not_meaningful_for_threshold_or_auc")
    if len(test) and (test[TARGET].sum() == 0 or test[TARGET].sum() == len(test)):
        reasons.append("test_not_meaningful")
    info["issues"] = reasons

    if reasons:
        info["skipped"] = True
        info["note"] = "Window skipped for comparative model scoring due to insufficient/degenerate class representation."
        return info

    X_train = train[FEATURES]
    y_train = train[TARGET].values
    X_val = val[FEATURES]
    y_val = val[TARGET].values
    X_test = test[FEATURES]
    y_test = test[TARGET].values

    # Baselines
    # always negative
    pred0 = np.zeros_like(y_test)
    score0 = np.zeros_like(y_test, dtype=float)
    m0 = safe_metrics(y_test, pred0, score0)

    # persistence: current actuator state at t
    persist_test = (test["irrigation_duration_minutes"].values > 0).astype(int)
    m_persist = safe_metrics(y_test, persist_test, persist_test.astype(float))

    # HGB
    model = make_pipeline()
    model.fit(X_train, y_train)
    val_scores = model.predict_proba(X_val)[:, 1]
    thr, thr_info = select_threshold(y_val, val_scores)
    test_scores = model.predict_proba(X_test)[:, 1]
    pred_hgb = (test_scores >= thr).astype(int)
    m_hgb = safe_metrics(y_test, pred_hgb, test_scores)

    info["skipped"] = False
    info["threshold_selection"] = {**thr_info, "selected_on": "validation_only", "criterion": "max_f1_on_validation"}
    info["models"] = {
        "always_negative": m0,
        "persistence_current_state": m_persist,
        "hist_gradient_boosting": m_hgb,
    }
    # per sector and period (month) for test
    info["by_sector"] = {
        "always_negative": per_group_metrics(test.reset_index(drop=True), y_test, pred0, score0, "sector"),
        "persistence_current_state": per_group_metrics(test.reset_index(drop=True), y_test, persist_test, persist_test.astype(float), "sector"),
        "hist_gradient_boosting": per_group_metrics(test.reset_index(drop=True), y_test, pred_hgb, test_scores, "sector"),
    }
    test_m = test.copy()
    test_m["month_period"] = test_m["ts"].dt.to_period("M").astype(str)
    info["by_month"] = {
        "persistence_current_state": per_group_metrics(test_m.reset_index(drop=True), y_test, persist_test, persist_test.astype(float), "month_period"),
        "hist_gradient_boosting": per_group_metrics(test_m.reset_index(drop=True), y_test, pred_hgb, test_scores, "month_period"),
    }

    # comparison vs persistence
    def delta(a, b, key):
        va = a.get(key)
        vb = b.get(key)
        if va is None or vb is None:
            return None
        return float(va - vb)
    info["hgb_minus_persistence"] = {
        k: delta(m_hgb, m_persist, k) for k in ["precision", "recall", "f1", "pr_auc", "roc_auc", "accuracy"]
    }
    info["beats_persistence"] = bool((m_hgb.get("f1", 0) > m_persist.get("f1", 0)) and ((m_hgb.get("pr_auc") or -1) > (m_persist.get("pr_auc") or -1)))
    return info


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    data, prep = load_and_prepare()
    data = data.sort_values(["ts", "sector"]).reset_index(drop=True)

    # define multiple chronological windows (global time). Chosen so each val/test has positives and negatives.
    # Dataset: 2025-02-09 to 2025-09-27, positives concentrated May-Jun, none in Sep.
    windows = [
        ("W1_early_to_may", pd.Timestamp("2025-04-30 23:50:00"), pd.Timestamp("2025-05-31 23:50:00"), pd.Timestamp("2025-06-30 23:50:00")),
        ("W2_spring_to_jun", pd.Timestamp("2025-05-15 23:50:00"), pd.Timestamp("2025-06-15 23:50:00"), pd.Timestamp("2025-07-15 23:50:00")),
        ("W3_may_to_jul", pd.Timestamp("2025-05-31 23:50:00"), pd.Timestamp("2025-06-30 23:50:00"), pd.Timestamp("2025-07-31 23:50:00")),
        ("W4_expanding_to_aug", pd.Timestamp("2025-06-30 23:50:00"), pd.Timestamp("2025-07-31 23:50:00"), pd.Timestamp("2025-08-31 23:50:00")),
    ]
    window_results = []
    for name, tr_end, val_end, te_end in windows:
        window_results.append(run_window(data, tr_end, val_end, te_end, name))

    valid_windows = [w for w in window_results if not w.get("skipped")]
    # aggregate comparison
    def agg_metric(model_key: str, metric: str) -> Dict[str, Any]:
        vals = []
        for w in valid_windows:
            v = w["models"][model_key].get(metric)
            if v is not None:
                vals.append(float(v))
        if not vals:
            return {"values": [], "mean": None, "min": None, "max": None}
        return {"values": vals, "mean": float(np.mean(vals)), "min": float(np.min(vals)), "max": float(np.max(vals))}

    summary = {
        "n_windows_defined": len(windows),
        "n_windows_evaluated": len(valid_windows),
        "windows_beating_persistence_f1_and_prauc": [w["name"] for w in valid_windows if w.get("beats_persistence")],
        "windows_not_beating_persistence": [w["name"] for w in valid_windows if not w.get("beats_persistence")],
        "aggregate": {
            "persistence": {m: agg_metric("persistence_current_state", m) for m in ["precision","recall","f1","pr_auc","roc_auc","accuracy"]},
            "hist_gradient_boosting": {m: agg_metric("hist_gradient_boosting", m) for m in ["precision","recall","f1","pr_auc","roc_auc","accuracy"]},
            "always_negative": {m: agg_metric("always_negative", m) for m in ["precision","recall","f1","pr_auc","roc_auc","accuracy"]},
        },
    }
    # consistency: beat persistence in all evaluated windows?
    all_beat = len(valid_windows) > 0 and all(w.get("beats_persistence") for w in valid_windows)
    majority_beat = len(valid_windows) > 0 and (len(summary["windows_beating_persistence_f1_and_prauc"]) >= math.ceil(len(valid_windows) / 2))
    summary["consistently_beats_persistence_all_windows"] = all_beat
    summary["beats_persistence_majority_windows"] = majority_beat

    # decision: meaningful and reasonably consistent improvement over persistence across chronological evaluation windows
    # require: >=2 valid windows, beats in all valid windows on F1 and PR-AUC, and positive mean deltas
    mean_f1_delta = None
    mean_prauc_delta = None
    if valid_windows:
        deltas_f1 = [w["hgb_minus_persistence"]["f1"] for w in valid_windows if w["hgb_minus_persistence"]["f1"] is not None]
        deltas_pr = [w["hgb_minus_persistence"]["pr_auc"] for w in valid_windows if w["hgb_minus_persistence"]["pr_auc"] is not None]
        mean_f1_delta = float(np.mean(deltas_f1)) if deltas_f1 else None
        mean_prauc_delta = float(np.mean(deltas_pr)) if deltas_pr else None
    summary["mean_hgb_minus_persistence"] = {"f1": mean_f1_delta, "pr_auc": mean_prauc_delta}

    save_candidate = bool(
        len(valid_windows) >= 3
        and all_beat
        and (mean_f1_delta is not None and mean_f1_delta > 0.01)
        and (mean_prauc_delta is not None and mean_prauc_delta > 0.01)
    )
    summary["candidate_saved"] = save_candidate
    summary["candidate_decision_reason"] = (
        "Saved: HGB beat persistence on F1 and PR-AUC in all evaluated chronological windows with positive mean deltas."
        if save_candidate else
        "Not saved as successful candidate: did not demonstrate a meaningful and reasonably consistent improvement over persistence across all evaluated chronological windows."
    )

    report = {
        "experiment": "actuator_next10m_armerano_merged",
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "warning": "PREDICTS IRRIGATION ACTUATOR ACTIVITY (next 10-minute interval), NOT agronomic irrigation need. Reconstructed actuator/valve activity from telemetry; does not prove irrigation was needed.",
        "target": {
            "name": TARGET,
            "definition": "y_next10(t) = 1 if irrigation_duration_minutes(t+1) > 0 else 0",
            "positive_means": "actuator/valve active in next 10-minute bin (includes continuations and starts)",
            "horizon": "next 10-minute interval",
            "constraints": [
                "rows sorted by sector and timestamp",
                "target assigned only when consecutive rows are exactly 10 minutes apart",
                "no targets across missing time intervals",
                "final row of each sector excluded",
                "only features available at or before timestamp t used",
            ],
        },
        "dataset": {
            "source": "Arnesano Soil Moisture, Irrigation Actuator and Weather Dataset (merged, 10-min regular grid)",
            "source_dir": str(SRC_DIR),
            "sectors": SECTORS,
            **prep,
        },
        "features": {
            "numeric": NUMERIC_FEATURES,
            "categorical": CATEGORICAL_FEATURES,
            "all_in_order": FEATURES,
            "notes": [
                "irrigation_duration_minutes and liters_total are current-bin (t) actuator/water values, not future.",
                "water_vol_past_4h is backward rolling sum of liters_total over past 24 bins including t.",
                "irrig_any_past_1h indicates any irrigation in past 6 bins including t.",
                "weather/soil_temperature features from Open-Meteo/ERA5 in merged data (complete).",
                "ec/ph/soil_moisture are sparse in merged data and median-imputed inside pipeline.",
                "outside/inside on-site air sensors excluded due to 73-94% missingness in merged data.",
                "No future-derived columns or t+1 target information included.",
            ],
        },
        "validation_strategy": {
            "type": "multiple_chronological_expanding/time-block windows (global timeline, all sectors)",
            "threshold_selection": "max F1 on validation set only (no final test labels used for tuning)",
            "windows": [{"name": n, "train_end": str(a), "val_end": str(b), "test_end": str(c)} for n,a,b,c in windows],
        },
        "window_results": window_results,
        "summary": summary,
    }

    # save report files always
    report_json = OUT_DIR / "evaluation_report.json"
    report_md = OUT_DIR / "evaluation_report.md"
    with open(report_json, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, default=str)

    # build markdown
    lines = []
    lines.append(f"# Actuator next-10-minute experiment (offline)\n")
    lines.append(f"Generated: {report['generated_at_utc']}\n")
    lines.append(f"> **WARNING:** {report['warning']}\n")
    lines.append("## Sources\n")
    for s in prep["source_files"]:
        lines.append(f"- `{s}`")
    lines.append("\n## Target\n")
    lines.append(f"- `{TARGET}`: `{report['target']['definition']}` (actuator active in next 10-min bin)\n")
    lines.append("## Features (in order)\n")
    for f in FEATURES:
        lines.append(f"- `{f}`")
    lines.append("\n## Data preparation\n")
    lines.append(f"- Total usable rows: {prep['total_rows']} (positives {prep['total_positives']}, negatives {prep['total_negatives']}, rate {prep['overall_positive_rate']:.6f})")
    lines.append(f"- Dropped final rows per sector: {prep['dropped_final_rows']}; dropped non-10min-next transitions: {prep['dropped_non_10min_transitions']}")
    lines.append(f"- Leaky columns present in features: {prep['leaky_columns_in_features']}\n")
    lines.append("| Sector | Raw rows | Usable | Pos | Neg | Pos rate | Time range |")
    lines.append("|---:|---:|---:|---:|---:|---:|---|")
    for s in SECTORS:
        ss = prep['sectors'][s]
        tr = f"{ss['time_range'][0]} to {ss['time_range'][1]}"
        lines.append(f"| {s} | {ss['raw_rows']} | {ss['usable_rows']} | {ss['positives']} | {ss['negatives']} | {ss['positive_rate']:.6f} | {tr} |")
    lines.append("\n## Validation windows\n")
    for w in window_results:
        lines.append(f"### {w['name']}")
        if w.get('skipped'):
            lines.append(f"- SKIPPED: {w.get('issues')} {w.get('note','')}")
            c = w['counts']
            lines.append(f"- counts train {c['train']}, val {c['val']}, test {c['test']}\n")
            continue
        c = w['counts']
        lines.append(f"- train {w['train_range']} n={c['train']['n']} pos={c['train']['pos']} rate={c['train']['rate']}")
        lines.append(f"- val   {w['val_range']} n={c['val']['n']} pos={c['val']['pos']} rate={c['val']['rate']}")
        lines.append(f"- test  {w['test_range']} n={c['test']['n']} pos={c['test']['pos']} rate={c['test']['rate']}")
        lines.append(f"- threshold (val, max F1): {w['threshold_selection']['threshold']} (val F1 {w['threshold_selection']['f1']:.4f})")
        lines.append("")
        lines.append("| Model | Precision | Recall | F1 | PR-AUC | ROC-AUC | Acc | CM(tn,fp,fn,tp) |")
        lines.append("|---|---:|---:|---:|---:|---:|---:|---|")
        for mk,label in [("always_negative","Always-negative"),("persistence_current_state","Persistence"),("hist_gradient_boosting","HistGradientBoosting")]:
            m = w['models'][mk]
            cm = m['confusion_matrix']
            def fmt(x):
                return "n/a" if x is None else f"{x:.4f}"
            lines.append(f"| {label} | {fmt(m['precision'])} | {fmt(m['recall'])} | {fmt(m['f1'])} | {fmt(m['pr_auc'])} | {fmt(m['roc_auc'])} | {fmt(m['accuracy'])} | ({cm['tn']},{cm['fp']},{cm['fn']},{cm['tp']}) |")
        d = w['hgb_minus_persistence']
        lines.append(f"- HGB minus persistence: F1 {d['f1']:+.4f}, PR-AUC {d['pr_auc']:+.4f} (None means undefined), Recall {d['recall']:+.4f}, Precision {d['precision']:+.4f}")
        lines.append(f"- Beats persistence (F1 and PR-AUC): **{w['beats_persistence']}**\n")
        lines.append("**By sector (test, HGB vs persistence):**")
        lines.append("| Sector | Pers F1 | HGB F1 | ΔF1 | Pers PR-AUC | HGB PR-AUC | ΔPR-AUC | Pos rate |")
        lines.append("|---:|---:|---:|---:|---:|---:|---:|---:|")
        for s in [str(x) for x in SECTORS]:
            ps = w['by_sector']['persistence_current_state'].get(s)
            hs = w['by_sector']['hist_gradient_boosting'].get(s)
            if not ps or not hs:
                continue
            def g(m,k):
                v=m.get(k); return None if v is None else v
            df1 = None if g(hs,'f1') is None or g(ps,'f1') is None else g(hs,'f1')-g(ps,'f1')
            dpr = None if g(hs,'pr_auc') is None or g(ps,'pr_auc') is None else g(hs,'pr_auc')-g(ps,'pr_auc')
            def fmt(x): return "n/a" if x is None else f"{x:.4f}"
            def fmtd(x): return "n/a" if x is None else f"{x:+.4f}"
            lines.append(f"| {s} | {fmt(g(ps,'f1'))} | {fmt(g(hs,'f1'))} | {fmtd(df1)} | {fmt(g(ps,'pr_auc'))} | {fmt(g(hs,'pr_auc'))} | {fmtd(dpr)} | {fmt(g(hs,'positive_rate'))} |")
        lines.append("")

    lines.append("## Summary\n")
    lines.append(f"- Evaluated windows: {summary['n_windows_evaluated']} / {summary['n_windows_defined']}")
    lines.append(f"- Beat persistence in all evaluated windows (F1 and PR-AUC): **{summary['consistently_beats_persistence_all_windows']}**")
    lines.append(f"- Windows beating persistence: {summary['windows_beating_persistence_f1_and_prauc']}")
    lines.append(f"- Windows not beating persistence: {summary['windows_not_beating_persistence']}")
    lines.append(f"- Mean ΔF1 (HGB - persistence): {summary['mean_hgb_minus_persistence']['f1']}")
    lines.append(f"- Mean ΔPR-AUC (HGB - persistence): {summary['mean_hgb_minus_persistence']['pr_auc']}")
    lines.append(f"- Candidate artifact saved: **{summary['candidate_saved']}**")
    lines.append(f"- Decision: {summary['candidate_decision_reason']}\n")

    with open(report_md, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    # save candidate only if warranted
    if save_candidate:
        # train final candidate on train+val of last evaluated window? better: train on all data up to end of last evaluated window's val? 
        # "save candidate model..." - need a trained artifact; use a clear, documented fit scope.
        # We'll fit on all data <= last val_end of last evaluated window (maximizing training while respecting evaluation design) and record scope.
        last = valid_windows[-1]
        fit_end = pd.Timestamp(windows[[w[0] for w in windows].index(last['name'])][2]) if False else None
    # determine fit end properly
    if save_candidate and valid_windows:
        # fit on all data up to and including validation end of the last evaluated window (uses all pre-test info from that protocol)
        last_name = valid_windows[-1]['name']
        wdef = [w for w in windows if w[0] == last_name][0]
        fit_end = wdef[2]  # val_end
        fit_data = data[data['ts'] <= fit_end].copy()
        final_model = make_pipeline()
        final_model.fit(fit_data[FEATURES], fit_data[TARGET].values)
        bundle = {
            "model": final_model,
            "model_name": "HistGradientBoostingClassifier",
            "experiment": "actuator_next10m_armerano_merged",
            "version": "candidate-1",
            "target_name": TARGET,
            "target_definition": "y_next10(t) = 1 if irrigation_duration_minutes(t+1) > 0 else 0 (actuator active in next 10-min bin)",
            "target_warning": "Predicts irrigation actuator activity, NOT agronomic irrigation need.",
            "feature_columns": FEATURES,
            "numeric_features": NUMERIC_FEATURES,
            "categorical_features": CATEGORICAL_FEATURES,
            "dataset_provenance": {
                "source_dir": str(SRC_DIR),
                "files": prep['source_files'],
                "dataset": "Arnesano Soil Moisture, Irrigation Actuator and Weather Dataset - merged 10-min zone tables",
            },
            "training_date_utc": datetime.now(timezone.utc).isoformat(),
            "fit_scope": {"description": "fit on all usable rows with ts <= validation_end of last evaluated window", "fit_end": str(fit_end), "rows": int(len(fit_data)), "positives": int(fit_data[TARGET].sum())},
            "validation_summary": summary,
            "window_results": window_results,
            "notes": [
                "Reconstructed actuator activity from telemetry; not verified agronomic irrigation need.",
                "Evaluate persistence baseline before use; performance varies by season/sector.",
                "Threshold intended to be selected on validation in deployment-like protocol; bundle stores training metadata only.",
            ],
        }
        out_model = ARTIFACT_DIR / "bhoomi_actuator_next10m_candidate_v1.pkl"
        # safety: never overwrite existing v1 model
        if out_model.exists():
            # extremely unlikely, but do not overwrite silently
            out_model = ARTIFACT_DIR / "bhoomi_actuator_next10m_candidate_v1_new.pkl"
        joblib.dump(bundle, out_model)
        with open(OUT_DIR / "candidate_artifact.json", "w", encoding="utf-8") as f:
            json.dump({k:v for k,v in bundle.items() if k != "model"}, f, indent=2, default=str)
        print(f"CANDIDATE_SAVED={out_model}")
    else:
        print("CANDIDATE_SAVED=")

    print(f"REPORT_JSON={report_json}")
    print(f"REPORT_MD={report_md}")
    print(json.dumps({"candidate_saved": save_candidate, "evaluated_windows": len(valid_windows), "all_beat_persistence": all_beat, "mean_delta_f1": mean_f1_delta, "mean_delta_prauc": mean_prauc_delta}, default=str))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
