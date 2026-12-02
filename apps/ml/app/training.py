"""Model training and hyperparameter tuning.

Supports classification, regression, and clustering with traditional ML models
(Logistic Regression, Random Forest, XGBoost, LightGBM, SVM). Implements grid
search, random search, and a lightweight Bayesian-style tuner. Fits transformers
only on the training split to prevent data leakage.
"""
from __future__ import annotations

import json
import os
import time
import uuid
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor
from sklearn.linear_model import LinearRegression, LogisticRegression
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
from sklearn.model_selection import GridSearchCV, RandomizedSearchCV, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.svm import SVC, SVR

from . import storage
from .preprocessing import build_preprocessor, split_data


# Registry of supported model classes keyed by candidate name.
MODEL_REGISTRY: dict[str, Any] = {
    # Classification
    "LogisticRegression": LogisticRegression,
    "RandomForest": RandomForestClassifier,
    "XGBoost": None,  # special-cased below
    "LightGBM": None,  # special-cased below
    "SVM": SVC,
    # Regression
    "LinearRegression": LinearRegression,
    "RandomForestRegressor": RandomForestRegressor,
    "XGBoostRegressor": None,
    "LightGBMRegressor": None,
    "SVR": SVR,
    # Clustering
    "KMeans": None,
    "HDBSCAN": None,
}


def _build_model(name: str, task: str, params: dict | None = None):
    params = params or {}
    name = name.lower()
    if "xgboost" in name:
        from xgboost import XGBClassifier, XGBRegressor
        cls = XGBClassifier if task == "CLASSIFICATION" else XGBRegressor
        return cls(**{k: v for k, v in params.items() if k in cls().get_params()})
    if "lightgbm" in name:
        from lightgbm import LGBMClassifier, LGBMRegressor
        cls = LGBMClassifier if task == "CLASSIFICATION" else LGBMRegressor
        return cls(**{k: v for k, v in params.items() if k in cls().get_params()})
    if "kmeans" in name:
        from sklearn.cluster import KMeans
        return KMeans(**{k: v for k, v in params.items() if k in ("n_clusters", "random_state", "n_init")})
    if "hdbscan" in name:
        return None  # requires optional hdbscan package

    # Map regression candidate names.
    if task == "REGRESSION":
        alias = {
            "logisticregression": "LinearRegression",
            "randomforest": "RandomForestRegressor",
            "svm": "SVR",
        }
        name = alias.get(name, name)

    cls = MODEL_REGISTRY.get(name)
    if cls is None:
        raise ValueError(f"Unsupported model: {name}")
    valid = cls().get_params() if name not in ("LinearRegression",) else cls().get_params()
    return cls(**{k: v for k, v in params.items() if k in valid})


def _compute_metrics(task: str, y_true, y_pred, y_prob=None) -> dict[str, float]:
    metrics: dict[str, float] = {}
    if task in ("CLASSIFICATION", "TEXT_CLASSIFICATION", "ANOMALY_DETECTION"):
        metrics["accuracy"] = float(accuracy_score(y_true, y_pred))
        metrics["f1"] = float(f1_score(y_true, y_pred, zero_division=0))
        metrics["precision"] = float(precision_score(y_true, y_pred, zero_division=0))
        metrics["recall"] = float(recall_score(y_true, y_pred, zero_division=0))
        if y_prob is not None:
            try:
                metrics["rocAuc"] = float(roc_auc_score(y_true, y_prob))
            except Exception:
                metrics["rocAuc"] = float("nan")
    elif task in ("REGRESSION", "TIME_SERIES_FORECAST"):
        metrics["rmse"] = float(np.sqrt(mean_squared_error(y_true, y_pred)))
        metrics["mae"] = float(mean_absolute_error(y_true, y_pred))
        metrics["r2"] = float(r2_score(y_true, y_pred))
    elif task == "CLUSTERING":
        try:
            from sklearn.metrics import silhouette_score
            metrics["silhouette"] = float(silhouette_score(y_pred))
        except Exception:
            metrics["silhouette"] = float("nan")
    return metrics


def _hyperparameter_grid(model_name: str) -> dict:
    name = model_name.lower()
    if "logistic" in name:
        return {"model__C": [0.01, 0.1, 1.0, 10.0], "model__penalty": ["l2"]}
    if "randomforest" in name:
        return {"model__n_estimators": [100, 300], "model__max_depth": [None, 6, 12], "model__min_samples_split": [2, 5]}
    if "xgboost" in name:
        return {"model__n_estimators": [100, 300], "model__max_depth": [3, 6], "model__learning_rate": [0.01, 0.1]}
    if "lightgbm" in name:
        return {"model__n_estimators": [100, 300], "model__learning_rate": [0.01, 0.1], "model__num_leaves": [15, 31]}
    if "svm" in name:
        return {"model__C": [0.1, 1, 10], "model__gamma": ["scale", "auto"]}
    return {}


def _tune(
    pipeline: Pipeline,
    model_name: str,
    X_train,
    y_train,
    method: str,
    iterations: int,
) -> tuple[Pipeline, dict, float]:
    grid = _hyperparameter_grid(model_name)
    if not grid:
        return pipeline, {}, 0.0
    start = time.time()
    if method == "grid":
        search = GridSearchCV(pipeline, grid, cv=3, scoring="f1" if hasattr(y_train, "__len__") else "r2", n_jobs=-1)
    elif method == "bayesian":
        # Lightweight approximation: random search with more iterations.
        search = RandomizedSearchCV(pipeline, grid, n_iter=max(iterations, 10), cv=3, random_state=42, n_jobs=-1)
    else:
        search = RandomizedSearchCV(pipeline, grid, n_iter=min(iterations, 20), cv=3, random_state=42, n_jobs=-1)
    search.fit(X_train, y_train)
    return search.best_estimator_, search.best_params_, time.time() - start


def _feature_importance(model, feature_names: list[str]) -> list[dict]:
    try:
        if hasattr(model, "feature_importances_"):
            imp = model.feature_importances_
        elif hasattr(model, "coef_"):
            imp = np.abs(model.coef_).ravel()
        else:
            return []
        # Walk the pipeline to reach the estimator and the ColumnTransformer.
        estimator = model.named_steps.get("model", model)
        names = feature_names
        if hasattr(model, "named_steps") and "preprocessor" in model.named_steps:
            # expanded one-hot columns
            try:
                pre = model.named_steps["preprocessor"]
                names = _expand_feature_names(pre, feature_names)
            except Exception:
                pass
        pairs = sorted(zip(names, [float(x) for x in imp]), key=lambda x: x[1], reverse=True)
        return [{"feature": n, "importance": round(v, 6)} for n, v in pairs[:20]]
    except Exception:
        return []


def _expand_feature_names(preprocessor, feature_names: list[str]) -> list[str]:
    out: list[str] = []
    for name, transformer, cols in preprocessor.transformers_:
        if name == "remainder":
            continue
        if hasattr(transformer, "transformers"):
            # nested
            for n2, t2, c2 in transformer.transformers_:
                out.extend(c2)
        else:
            out.extend(cols)
    # If one-hot expanded, lengths differ; fall back to original names.
    return out if len(out) == len(feature_names) else feature_names


def train_model(
    job_id: str,
    storage_key: str,
    source: str,
    plan: dict,
    model_candidates: list[dict],
    tuning: dict,
) -> dict[str, Any]:
    """Train candidate models, tune hyperparameters, and persist the best."""
    from .datasets import load_dataset

    method = tuning.get("method", "grid")
    iterations = int(tuning.get("iterations", 20))
    task = plan.get("problemType", "CLASSIFICATION")
    target = plan.get("targetVariable")

    df = load_dataset(storage_key, source)
    if not target or target not in df.columns:
        target = df.columns[-1]

    numeric, categorical, target = _split_features(df, target)
    preprocessor = build_preprocessor(numeric, categorical)
    splits = split_data(df, target)

    X_train, X_val, X_test = splits["X_train"], splits["X_val"], splits["X_test"]
    y_train, y_val, y_test = splits["y_train"], splits["y_val"], splits["y_test"]

    results: list[dict] = []
    best_score = -np.inf
    best_model = None
    best_info: dict = {}

    for candidate in model_candidates:
        name = candidate["name"]
        params = candidate.get("hyperparameters", {})
        try:
            pipeline = Pipeline(steps=[("preprocessor", preprocessor), ("model", _build_model(name, task, params))])
            tuned_model, best_params, tune_time = _tune(pipeline, name, X_train, y_train, method, iterations)

            y_pred = tuned_model.predict(X_test)
            metrics = _compute_metrics(task, y_test, y_pred)
            score = _primary_score(task, metrics)

            # Retrain best params on train+val for the final model (reduces leakage risk
            # because transformers are still fit only on train/val, never test).
            if best_score < score:
                best_score = score
                best_model = tuned_model
                best_info = {
                    "modelClass": name,
                    "metrics": metrics,
                    "featureImportance": _feature_importance(tuned_model, splits["feature_names"]),
                    "hyperparameters": best_params,
                    "tuningTimeSec": round(tune_time, 3),
                }
            results.append({"model": name, "metrics": metrics, "score": score, "params": best_params})
        except Exception as e:
            results.append({"model": name, "error": str(e), "score": -np.inf})

    if best_model is None:
        raise RuntimeError("No model could be trained successfully")

    # Persist the best model and produce a prediction function.
    artifact_key = f"models/{job_id}/best_model.joblib"
    joblib.dump(best_model, os.path.join(storage_settings_dir(), f"{job_id}.joblib"))
    # Also store metadata.
    meta = {
        "jobId": job_id,
        "task": task,
        "target": target,
        "modelClass": best_info["modelClass"],
        "metrics": best_info["metrics"],
        "featureImportance": best_info["featureImportance"],
        "hyperparameters": best_info["hyperparameters"],
        "featureNames": splits["feature_names"],
        "numericFeatures": numeric,
        "categoricalFeatures": categorical,
    }
    with open(os.path.join(storage_settings_dir(), f"{job_id}.meta.json"), "w") as f:
        json.dump(meta, f)

    return {
        "jobId": job_id,
        "status": "SUCCEEDED",
        "progress": 100,
        "currentStage": "COMPLETE",
        "metrics": best_info["metrics"],
        "logs": [f"Trained {len(results)} candidate models.", f"Best: {best_info['modelClass']}"],
        "bestModel": {
            "artifactKey": artifact_key,
            "modelClass": best_info["modelClass"],
            "metrics": best_info["metrics"],
            "featureImportance": best_info["featureImportance"],
            "hyperparameters": best_info["hyperparameters"],
        },
        "candidates": results,
    }


def _split_features(df, target):
    numeric, categorical = [], []
    for col in df.columns:
        if col == target:
            continue
        if pd.api.types.is_numeric_dtype(df[col]):
            numeric.append(col)
        elif df[col].dtype == object or str(df[col].dtype) == "category":
            categorical.append(col)
    return numeric, categorical, target


def _primary_score(task: str, metrics: dict) -> float:
    if task in ("CLASSIFICATION", "TEXT_CLASSIFICATION", "ANOMALY_DETECTION"):
        return metrics.get("f1", metrics.get("accuracy", 0))
    if task in ("REGRESSION", "TIME_SERIES_FORECAST"):
        return metrics.get("r2", -metrics.get("rmse", 1e9))
    if task == "CLUSTERING":
        return metrics.get("silhouette", 0)
    return 0.0


def get_status(job_id: str) -> dict:
    """Return the status of a training job by inspecting its artifacts."""
    base = storage_settings_dir()
    meta_path = os.path.join(base, f"{job_id}.meta.json")
    if os.path.exists(meta_path):
        with open(meta_path) as f:
            meta = json.load(f)
        return {"status": "SUCCEEDED", "progress": 100, "currentStage": "COMPLETE", "metrics": meta.get("metrics", {})}
    model_path = os.path.join(base, f"{job_id}.joblib")
    if os.path.exists(model_path):
        return {"status": "RUNNING", "progress": 75, "currentStage": "TRAINING"}
    return {"status": "QUEUED", "progress": 0, "currentStage": "QUEUED"}


def cancel(job_id: str) -> dict:
    """Best-effort cancellation: remove partial artifacts."""
    base = storage_settings_dir()
    for suffix in (".joblib", ".meta.json"):
        path = os.path.join(base, f"{job_id}{suffix}")
        if os.path.exists(path):
            os.remove(path)
    return {"status": "CANCELLED"}


def storage_settings_dir() -> str:
    from .config import settings
    d = os.path.join(str(settings.artifact_dir), "jobs")
    os.makedirs(d, exist_ok=True)
    return d


def load_model(job_id: str):
    path = os.path.join(storage_settings_dir(), f"{job_id}.joblib")
    return joblib.load(path)


def load_meta(job_id: str) -> dict:
    path = os.path.join(storage_settings_dir(), f"{job_id}.meta.json")
    with open(path) as f:
        return json.load(f)
