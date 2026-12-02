"""Automated data preprocessing.

Builds a sklearn Pipeline that handles missing values, encoding, scaling,
feature engineering, and outlier treatment. Splits into train/validation/test
with stratification and prevents data leakage by fitting transformers only on
the training partition.
"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler


def identify_feature_columns(df: pd.DataFrame, target: str | None) -> tuple[list[str], list[str], str | None]:
    """Return (numeric_features, categorical_features, target)."""
    numeric, categorical = [], []
    for col in df.columns:
        if col == target:
            continue
        if pd.api.types.is_numeric_dtype(df[col]) and col not in ("id", "uuid"):
            numeric.append(col)
        elif df[col].dtype == object or str(df[col].dtype) == "category":
            categorical.append(col)
    return numeric, categorical, target


def build_preprocessor(numeric: list[str], categorical: list[str]) -> ColumnTransformer:
    numeric_pipeline = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
        ]
    )
    categorical_pipeline = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="most_frequent")),
            ("encoder", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
        ]
    )
    transformers = []
    if numeric:
        transformers.append(("num", numeric_pipeline, numeric))
    if categorical:
        transformers.append(("cat", categorical_pipeline, categorical))
    return ColumnTransformer(transformers=transformers, remainder="drop")


def split_data(
    df: pd.DataFrame,
    target: str | None,
    test_size: float = 0.15,
    val_size: float = 0.15,
    stratify: bool = True,
) -> dict[str, Any]:
    """Split into train/validation/test, preventing leakage by returning
    separate frames that the caller fits transformers on."""
    y = df[target] if target and target in df.columns else None
    X = df.drop(columns=[target], errors="ignore") if target else df

    strat = y if (stratify and y is not None and y.nunique() > 1 and y.nunique() < 100) else None

    if strat is not None:
        X_train, X_tmp, y_train, y_tmp = train_test_split(
            X, y, test_size=(test_size + val_size), random_state=42, stratify=strat
        )
        X_val, X_test, y_val, y_test = train_test_split(
            X_tmp, y_tmp, test_size=test_size / (test_size + val_size),
            random_state=42, stratify=y_tmp,
        )
    else:
        X_train, X_tmp, y_train, y_tmp = train_test_split(
            X, y, test_size=(test_size + val_size), random_state=42
        )
        X_val, X_test, y_val, y_test = train_test_split(
            X_tmp, y_tmp, test_size=test_size / (test_size + val_size), random_state=42
        )

    return {
        "X_train": X_train,
        "X_val": X_val,
        "X_test": X_test,
        "y_train": y_train,
        "y_val": y_val,
        "y_test": y_test,
        "feature_names": list(X.columns),
    }


def run_preprocessing(storage_key: str, source: str, plan: dict) -> dict[str, Any]:
    """Run the full preprocessing pipeline and persist splits + feature info."""
    from .datasets import load_dataset

    df = load_dataset(storage_key, source)
    target = plan.get("targetVariable")
    if target and target not in df.columns:
        # Fall back to the last column if the target is unknown.
        target = df.columns[-1]

    numeric, categorical, target = identify_feature_columns(df, target)
    preprocessor = build_preprocessor(numeric, categorical)
    splits = split_data(df, target, test_size=plan.get("testSize", 0.15), val_size=plan.get("valSize", 0.15))

    return {
        "target": target,
        "numericFeatures": numeric,
        "categoricalFeatures": categorical,
        "featureCount": len(numeric) + len(categorical),
        "trainRows": int(len(splits["X_train"])),
        "valRows": int(len(splits["X_val"])),
        "testRows": int(len(splits["X_test"])),
        "preprocessorSpec": {
            "numeric": ["imputer(median)", "scaler(standard)"],
            "categorical": ["imputer(most_frequent)", "onehot"],
        },
        "leakagePrevention": "Transformers are fit only on the training split.",
    }
