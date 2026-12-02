"""Prediction serving: real-time and batch.

Loads a trained model (by job id) and runs predictions with input validation,
latency tracking, and structured responses.
"""
from __future__ import annotations

import io
import time
from typing import Any

import pandas as pd

from .datasets import load_dataset
from .training import load_model, load_meta, storage_settings_dir


def _prepare_input(input_data: Any, meta: dict) -> pd.DataFrame:
    """Coerce the incoming prediction input into a DataFrame with expected features."""
    if isinstance(input_data, list):
        df = pd.DataFrame(input_data)
    elif isinstance(input_data, dict):
        df = pd.DataFrame([input_data])
    else:
        raise ValueError("Input must be a dict or list of dicts")

    feature_names = meta.get("featureNames", [])
    if feature_names:
        for col in feature_names:
            if col not in df.columns:
                df[col] = None
        df = df[feature_names]
    return df


def predict(artifact_key: str, input_data: Any) -> dict[str, Any]:
    """Run a real-time prediction.

    `artifact_key` is the storage key of the model; we resolve the job id from
    it and load the persisted model + metadata.
    """
    job_id = _job_id_from_artifact(artifact_key)
    start = time.time()
    meta = load_meta(job_id)
    model = load_model(job_id)
    df = _prepare_input(input_data, meta)
    prediction = model.predict(df)
    latency_ms = (time.time() - start) * 1000

    result: Any
    if len(prediction) == 1:
        result = _scalar(prediction[0])
    else:
        result = [_scalar(p) for p in prediction]

    return {
        "prediction": result,
        "modelClass": meta.get("modelClass"),
        "task": meta.get("task"),
        "latencyMs": round(latency_ms, 3),
        "requestCount": len(df),
    }


def _scalar(v):
    if hasattr(v, "item"):
        try:
            return v.item()
        except Exception:
            return str(v)
    return v


def _job_id_from_artifact(artifact_key: str) -> str:
    # artifact keys look like models/<job_id>/best_model.joblib
    parts = artifact_key.strip("/").split("/")
    for part in parts:
        if part.startswith("models"):
            continue
    # The job id is the segment after "models".
    try:
        idx = parts.index("models")
        return parts[idx + 1]
    except (ValueError, IndexError):
        # Fall back: strip extension and use the last segment.
        return parts[-1].split(".")[0]


def predict_batch(artifact_key: str, storage_key: str, source: str, job_id: str) -> dict[str, Any]:
    """Run batch prediction over a dataset file stored in object storage."""
    start = time.time()
    meta = load_meta(_job_id_from_artifact(artifact_key))
    model = load_model(_job_id_from_artifact(artifact_key))
    df = load_dataset(storage_key, source)

    feature_names = meta.get("featureNames", [])
    if feature_names:
        # Drop the target if present, keep only feature columns that exist.
        cols = [c for c in feature_names if c in df.columns]
        df = df[cols]
    else:
        df = df.drop(columns=[meta.get("target")], errors="ignore")

    predictions = model.predict(df)
    latency_ms = (time.time() - start) * 1000

    results = []
    for i, pred in enumerate(predictions):
        results.append({"index": i, "prediction": _scalar(pred)})

    return {
        "jobId": job_id,
        "rowCount": len(df),
        "predictions": results,
        "latencyMs": round(latency_ms, 3),
    }
