"""BHOOMI MLflow experiment tracking & model version registry helper.

Uses MLflow (tracking URI from MLFLOW_TRACKING_URI or local SQLite DB
ml-model/mlflow.db) when the `mlflow` package is installed, and also maintains
a structured JSON ledger at ml-model/mlflow_runs.json so FastAPI endpoints
(/model-versions) can inspect tracked runs and model versions even in lightweight
inference environments.
"""

from __future__ import annotations

import json
import os
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

BASE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BASE_DIR.parent
LEDGER_PATH = Path(
    os.getenv("BHOOMI_MLFLOW_LEDGER", str(PROJECT_ROOT / "ml-model" / "mlflow_runs.json"))
)
DEFAULT_TRACKING_URI = f"sqlite:///{PROJECT_ROOT / 'ml-model' / 'mlflow.db'}"
DEFAULT_EXPERIMENT = os.getenv("BHOOMI_MLFLOW_EXPERIMENT", "bhoomi-irrigation-models")


def is_mlflow_available() -> bool:
    try:
        import mlflow  # noqa: F401
        return True
    except ImportError:
        return False


def _load_ledger() -> Dict[str, Any]:
    if not LEDGER_PATH.exists():
        return {"experiment": DEFAULT_EXPERIMENT, "runs": []}
    try:
        data = json.loads(LEDGER_PATH.read_text(encoding="utf-8"))
        if isinstance(data, dict) and isinstance(data.get("runs"), list):
            return data
    except Exception:
        pass
    return {"experiment": DEFAULT_EXPERIMENT, "runs": []}


def _save_ledger(data: Dict[str, Any]) -> None:
    LEDGER_PATH.parent.mkdir(parents=True, exist_ok=True)
    LEDGER_PATH.write_text(json.dumps(data, indent=2), encoding="utf-8")


def log_experiment_run(
    *,
    model_name: str,
    model_type: str,
    version: str,
    params: Dict[str, Any],
    metrics: Dict[str, float],
    tags: Optional[Dict[str, str]] = None,
    artifact_path: Optional[str] = None,
    registered_model_name: Optional[str] = None,
    sklearn_model: Any = None,
    experiment_name: str = DEFAULT_EXPERIMENT,
) -> Dict[str, Any]:
    """Log a training/evaluation run to MLflow (if installed) and the local ledger."""
    run_id = uuid.uuid4().hex
    mlflow_logged = False
    registered_version: Optional[str] = None
    mlflow_tracking_uri = os.getenv("MLFLOW_TRACKING_URI", DEFAULT_TRACKING_URI)

    if is_mlflow_available():
        import mlflow  # type: ignore

        LEDGER_PATH.parent.mkdir(parents=True, exist_ok=True)
        mlflow.set_tracking_uri(mlflow_tracking_uri)
        mlflow.set_experiment(experiment_name)
        with mlflow.start_run(run_name=f"{model_name}-{version}") as active_run:
            run_id = active_run.info.run_id
            for k, v in params.items():
                mlflow.log_param(k, v)
            for k, v in metrics.items():
                if v is not None:
                    mlflow.log_metric(k, float(v))
            if tags:
                mlflow.set_tags(tags)
            mlflow.set_tag("model_version", version)
            mlflow.set_tag("model_type", model_type)
            artifact_rel_path: Optional[str] = None
            if artifact_path and Path(artifact_path).exists():
                mlflow.log_artifact(str(artifact_path))
                artifact_rel_path = Path(artifact_path).name
            if sklearn_model is not None and registered_model_name:
                try:
                    import mlflow.sklearn  # type: ignore

                    model_info = mlflow.sklearn.log_model(
                        sklearn_model,
                        name="model",
                        serialization_format="cloudpickle",
                        registered_model_name=registered_model_name,
                    )
                    if getattr(model_info, "registered_model_version", None) is not None:
                        registered_version = str(model_info.registered_model_version)
                except TypeError:
                    model_info = mlflow.sklearn.log_model(
                        sklearn_model,
                        artifact_path="model",
                        registered_model_name=registered_model_name,
                    )
                    if getattr(model_info, "registered_model_version", None) is not None:
                        registered_version = str(model_info.registered_model_version)
            elif registered_model_name and artifact_rel_path:
                client = mlflow.tracking.MlflowClient()
                try:
                    client.create_registered_model(registered_model_name)
                except Exception:
                    pass
                mv = client.create_model_version(
                    name=registered_model_name,
                    source=f"{active_run.info.artifact_uri}/{artifact_rel_path}",
                    run_id=run_id,
                )
                registered_version = str(mv.version)
        mlflow_logged = True

    entry = {
        "run_id": run_id,
        "experiment": experiment_name,
        "model_name": model_name,
        "model_type": model_type,
        "version": version,
        "registered_version": registered_version,
        "params": params,
        "metrics": {k: float(v) for k, v in metrics.items() if v is not None},
        "tags": tags or {},
        "artifact_path": artifact_path,
        "registered_model_name": registered_model_name,
        "mlflow_logged": mlflow_logged,
        "recorded_at_utc": datetime.now(timezone.utc).isoformat(),
    }

    ledger = _load_ledger()
    ledger["experiment"] = experiment_name
    runs: List[Dict[str, Any]] = ledger.get("runs", [])
    runs.append(entry)
    ledger["runs"] = runs[-100:]
    _save_ledger(ledger)
    return entry


def list_model_versions() -> Dict[str, Any]:
    ledger = _load_ledger()
    runs = ledger.get("runs", [])
    latest_by_model: Dict[str, Dict[str, Any]] = {}
    for run in runs:
        key = run.get("registered_model_name") or run.get("model_name")
        if key:
            latest_by_model[str(key)] = {
                "run_id": run.get("run_id"),
                "model_name": run.get("model_name"),
                "model_type": run.get("model_type"),
                "version": run.get("version"),
                "registered_version": run.get("registered_version"),
                "metrics": run.get("metrics", {}),
                "mlflow_logged": run.get("mlflow_logged", False),
                "recorded_at_utc": run.get("recorded_at_utc"),
            }
    return {
        "ok": True,
        "mlflow_installed": is_mlflow_available(),
        "tracking_uri": os.getenv("MLFLOW_TRACKING_URI", DEFAULT_TRACKING_URI),
        "experiment": ledger.get("experiment", DEFAULT_EXPERIMENT),
        "run_count": len(runs),
        "latest_by_model": latest_by_model,
        "runs": runs,
    }
