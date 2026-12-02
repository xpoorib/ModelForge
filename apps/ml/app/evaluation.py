"""Model evaluation.

Computes accuracy, precision, recall, F1, ROC-AUC, confusion matrix, RMSE,
MAE, R2, and custom metrics. Produces a structured evaluation report.
"""
from __future__ import annotations

import json
from typing import Any

import numpy as np
import pandas as pd
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    mean_absolute_error,
    mean_squared_error,
    precision_score,
    r2_score,
    recall_score,
    roc_auc_score,
)

from .datasets import load_dataset
from .training import load_model, load_meta, _compute_metrics


def evaluate(job_id: str, storage_key: str, source: str, plan: dict) -> dict[str, Any]:
    """Run evaluation on the test split and return a full report."""
    meta = load_meta(job_id)
    model = load_model(job_id)
    task = meta.get("task", "CLASSIFICATION")
    target = meta.get("target")

    df = load_dataset(storage_key, source)
    if target not in df.columns:
        target = df.columns[-1]

    feature_names = meta.get("featureNames", [])
    X = df[feature_names] if feature_names else df.drop(columns=[target], errors="ignore")
    y_true = df[target]

    y_pred = model.predict(X)
    metrics = _compute_metrics(task, y_true, y_pred)

    report: dict[str, Any] = {
        "jobId": job_id,
        "task": task,
        "target": target,
        "metrics": metrics,
        "sampleCount": int(len(y_true)),
    }

    if task in ("CLASSIFICATION", "TEXT_CLASSIFICATION", "ANOMALY_DETECTION"):
        cm = confusion_matrix(y_true, y_pred)
        report["confusionMatrix"] = cm.tolist()
        report["classLabels"] = sorted(set(y_true.unique().tolist()) | set(y_pred.unique().tolist()))
        report["perClassPrecision"] = _per_class(y_true, y_pred, "precision")
        report["perClassRecall"] = _per_class(y_true, y_pred, "recall")
        try:
            probs = model.predict_proba(X)[:, 1] if hasattr(model, "predict_proba") else None
            if probs is not None:
                report["rocAuc"] = float(roc_auc_score(y_true, probs))
        except Exception:
            pass
    elif task in ("REGRESSION", "TIME_SERIES_FORECAST"):
        report["predictionsVsActual"] = list(zip([float(v) for v in y_true.head(50)], [float(v) for v in y_pred.head(50)]))

    report["featureImportance"] = meta.get("featureImportance", [])
    return report


def _per_class(y_true, y_pred, metric: str) -> dict:
    from sklearn.metrics import precision_recall_fscore_support
    precisions, recalls, _, _ = precision_recall_fscore_support(y_true, y_pred, zero_division=0)
    classes = np.unique(y_true)
    if metric == "precision":
        return {str(c): round(float(p), 4) for c, p in zip(classes, precisions)}
    return {str(c): round(float(r), 4) for c, r in zip(classes, recalls)}


def compute_custom_metric(metric_name: str, y_true, y_pred) -> float:
    """Compute a named custom metric."""
    if metric_name in ("accuracy", "f1", "precision", "recall", "rocAuc"):
        fn = {
            "accuracy": accuracy_score,
            "f1": f1_score,
            "precision": precision_score,
            "recall": recall_score,
        }.get(metric_name)
        return float(fn(y_true, y_pred, zero_division=0)) if fn else 0.0
    if metric_name == "rmse":
        return float(np.sqrt(mean_squared_error(y_true, y_pred)))
    if metric_name == "mae":
        return float(mean_absolute_error(y_true, y_pred))
    if metric_name == "r2":
        return float(r2_score(y_true, y_pred))
    raise ValueError(f"Unknown metric: {metric_name}")
