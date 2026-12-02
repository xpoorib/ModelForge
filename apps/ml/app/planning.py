"""AI-assisted model planning.

Converts a natural-language prompt into a structured model specification:
problem type, target variable, features, preprocessing steps, model
candidates, evaluation metrics, and deployment requirements.

Uses an AI provider when available; falls back to a deterministic rule-based
planner so the pipeline remains functional without a provider key.
"""
from __future__ import annotations

import json
import re
from typing import Any

from . import ai_providers

PROBLEM_KEYWORDS = {
    "CLASSIFICATION": ["classify", "classification", "churn", "spam", "fraud", "predict a category", "label"],
    "REGRESSION": ["predict", "forecast a value", "price", "sales", "revenue", "continuous", "amount"],
    "CLUSTERING": ["cluster", "segment", "group", "segmentation"],
    "TIME_SERIES_FORECAST": ["time series", "forecast", "forecasting", "time-series", "trend"],
    "RECOMMENDATION": ["recommend", "recommendation", "recommendations"],
    "ANOMALY_DETECTION": ["anomaly", "fraud detection", "outlier detection", "detect anomalies"],
    "TEXT_CLASSIFICATION": ["text", "sentiment", "sentiment analysis", "classify text", "nlp"],
}


def infer_problem_type(prompt: str) -> str:
    p = prompt.lower()
    for ptype, keywords in PROBLEM_KEYWORDS.items():
        if any(k in p for k in keywords):
            return ptype
    return "CLASSIFICATION"


DEFAULT_MODELS: dict[str, list[dict]] = {
    "CLASSIFICATION": [
        {"name": "LogisticRegression", "family": "TRADITIONAL", "library": "scikit-learn", "rationale": "Fast, interpretable baseline for binary/multiclass problems."},
        {"name": "RandomForest", "family": "TRADITIONAL", "library": "scikit-learn", "rationale": "Robust, handles non-linearities, built-in feature importance."},
        {"name": "XGBoost", "family": "TRADITIONAL", "library": "xgboost", "rationale": "Strong tabular performance, handles missing values natively."},
    ],
    "REGRESSION": [
        {"name": "LinearRegression", "family": "TRADITIONAL", "library": "scikit-learn", "rationale": "Simple, interpretable baseline."},
        {"name": "RandomForestRegressor", "family": "TRADITIONAL", "library": "scikit-learn", "rationale": "Non-linear regression, robust to outliers."},
        {"name": "XGBoostRegressor", "family": "TRADITIONAL", "library": "xgboost", "rationale": "High accuracy on tabular regression."},
    ],
    "CLUSTERING": [
        {"name": "KMeans", "family": "TRADITIONAL", "library": "scikit-learn", "rationale": "Scalable, deterministic clustering baseline."},
        {"name": "HDBSCAN", "family": "TRADITIONAL", "library": "scikit-learn", "rationale": "Density-based clustering, finds arbitrary shapes."},
    ],
    "TIME_SERIES_FORECAST": [
        {"name": "Prophet", "family": "TRADITIONAL", "library": "prophet", "rationale": "Handles seasonality and trend."},
        {"name": "ExponentialSmoothing", "family": "TRADITIONAL", "library": "scikit-learn", "rationale": "Classical forecasting baseline."},
    ],
    "RECOMMENDATION": [
        {"name": "MatrixFactorization", "family": "TRADITIONAL", "library": "surprise", "rationale": "Latent factor recommendation."},
    ],
    "ANOMALY_DETECTION": [
        {"name": "IsolationForest", "family": "TRADITIONAL", "library": "scikit-learn", "rationale": "Efficient unsupervised anomaly detection."},
        {"name": "OneClassSVM", "family": "TRADITIONAL", "library": "scikit-learn", "rationale": "Boundary-based anomaly detection."},
    ],
    "TEXT_CLASSIFICATION": [
        {"name": "LogisticRegression", "family": "TRADITIONAL", "library": "scikit-learn", "rationale": "Fast TF-IDF + linear text classifier."},
        {"name": "LogisticRegressionTfidf", "family": "TRADITIONAL", "library": "scikit-learn", "rationale": "TF-IDF engineered text baseline."},
    ],
}

DEFAULT_METRICS: dict[str, list[str]] = {
    "CLASSIFICATION": ["accuracy", "precision", "recall", "f1", "rocAuc"],
    "REGRESSION": ["rmse", "mae", "r2"],
    "CLUSTERING": ["silhouette"],
    "TIME_SERIES_FORECAST": ["rmse", "mae", "mape"],
    "RECOMMENDATION": ["precision", "recall", "ndcg"],
    "ANOMALY_DETECTION": ["precision", "recall", "f1", "rocAuc"],
    "TEXT_CLASSIFICATION": ["accuracy", "f1", "precision", "recall"],
}

DEFAULT_PREPROCESSING: list[dict] = [
    {"type": "MISSING_VALUE_HANDLING", "description": "Impute missing values (median for numeric, mode for categorical).", "config": {"strategy": "median_mode"}},
    {"type": "ENCODING", "description": "One-hot encode categorical features.", "config": {"method": "onehot"}},
    {"type": "SCALING", "description": "Standardize numeric features.", "config": {"method": "standard"}},
    {"type": "OUTLIER_TREATMENT", "description": "Clip outliers using IQR bounds.", "config": {"method": "iqr_clip"}},
    {"type": "SPLIT", "description": "Split into train/validation/test (70/15/15) with stratification.", "config": {"ratios": [0.7, 0.15, 0.15]}},
]


def _extract_target(prompt: str, schema: list[dict]) -> str | None:
    m = re.search(r"predict\s+(?:the\s+)?(?:value\s+of\s+)?([a-zA-Z_][\w]*)", prompt, re.IGNORECASE)
    if m:
        name = m.group(1)
        for c in schema:
            if c.get("name", "").lower() == name.lower():
                return c["name"]
        return name
    return None


def generate_plan(
    prompt: str,
    dataset_schema: list[dict],
    provider: str = "openai",
    model: str = "gpt-4o-mini",
    constraints: dict | None = None,
    api_key: str | None = None,
    base_url: str | None = None,
) -> dict[str, Any]:
    constraints = constraints or {}
    problem_type = infer_problem_type(prompt)
    target = _extract_target(prompt, dataset_schema)

    features = [c["name"] for c in dataset_schema if c.get("role") != "TARGET" and c.get("role") != "ID"]
    # Heuristic: if a target-like column is found among the schema, use it.
    if not target:
        for c in dataset_schema:
            if c.get("role") == "UNKNOWN" and "target" in c["name"].lower():
                target = c["name"]
                break

    plan = {
        "prompt": prompt,
        "problemType": problem_type,
        "targetVariable": target,
        "features": features,
        "preprocessing": DEFAULT_PREPROCESSING,
        "modelCandidates": DEFAULT_MODELS.get(problem_type, DEFAULT_MODELS["CLASSIFICATION"]),
        "evaluationMetrics": DEFAULT_METRICS.get(problem_type, DEFAULT_METRICS["CLASSIFICATION"]),
        "deploymentRequirements": {
            "latencyBudgetMs": constraints.get("latencyBudgetMs", 200),
            "expectedQps": constraints.get("expectedQps", 50),
            "needsAuth": True,
            "environment": "STAGING",
        },
        "estimatedTrainTimeSec": constraints.get("estimatedTrainTimeSec", 120),
        "rationale": f"Planned for {problem_type} task based on prompt analysis.",
    }

    # Try the AI provider for a richer plan.
    if api_key or _has_provider_key(provider):
        try:
            messages = [
                {"role": "system", "content": (
                    "You are an ML architect. Given a user goal and dataset schema, produce a JSON "
                    "model plan with keys: problemType, targetVariable, features, preprocessing "
                    "(list of {type, description, config}), modelCandidates (list of "
                    "{name, family, library, rationale, hyperparameters}), evaluationMetrics, "
                    "deploymentRequirements, estimatedTrainTimeSec, rationale."
                )},
                {"role": "user", "content": (
                    f"Goal: {prompt}\n"
                    f"Dataset columns: {json.dumps(dataset_schema)}\n"
                    f"Problem type hint: {problem_type}"
                )},
            ]
            ai_plan = ai_providers.chat_json(provider, model, messages, base_url, api_key)
            plan.update({k: v for k, v in ai_plan.items() if k in plan or k in ("modelCandidates", "evaluationMetrics", "preprocessing")})
            plan["rationale"] = ai_plan.get("rationale", plan["rationale"])
        except Exception as e:
            plan["rationale"] += f" (AI provider unavailable, used heuristic planner: {e})"

    return plan


def _has_provider_key(provider: str) -> bool:
    return bool(ai_providers._resolve_key(provider))

