"""Dataset loading and profiling.

Supports CSV, Excel, JSON, Parquet, and SQL sources. Profiling computes data
types, missing values, duplicates, outliers, class imbalance, correlations,
and data-quality warnings.
"""
from __future__ import annotations

import io
import json
from typing import Any

import numpy as np
import pandas as pd

from . import storage


def load_dataset(storage_key: str, source: str) -> pd.DataFrame:
    """Load a dataset from object storage into a pandas DataFrame."""
    raw = storage.get_object(storage_key)
    source = (source or "CSV").upper()
    if source == "CSV":
        return pd.read_csv(io.BytesIO(raw))
    if source == "EXCEL":
        return pd.read_excel(io.BytesIO(raw))
    if source == "JSON":
        return pd.read_json(io.BytesIO(raw))
    if source == "PARQUET":
        return pd.read_parquet(io.BytesIO(raw))
    if source == "SQL":
        # For SQL sources the raw payload is a JSON descriptor; in a full
        # deployment this would open a SQLAlchemy engine. Here we fall back to
        # reading an embedded CSV if present.
        try:
            desc = json.loads(raw)
            if "csv" in desc:
                return pd.read_csv(io.BytesIO(desc["csv"].encode()))
        except Exception:
            pass
        return pd.read_csv(io.BytesIO(raw))
    # Default fallback: try CSV.
    return pd.read_csv(io.BytesIO(raw))


def infer_role(col: str, df: pd.DataFrame) -> str:
    name = col.lower()
    if name in ("id", "uuid", "guid", "index") or name.endswith("_id"):
        return "ID"
    if df[col].dtype == object and df[col].astype(str).str.match(r"^\d{4}-\d{2}-\d{2}").mean() > 0.5:
        return "UNKNOWN"
    return "FEATURE"


def profile_dataset(storage_key: str, source: str, columns: list[str] | None = None) -> dict[str, Any]:
    """Profile a dataset and return structured quality insights."""
    df = load_dataset(storage_key, source)
    if columns:
        df = df[[c for c in columns if c in df.columns]]

    row_count = int(df.shape[0])
    column_count = int(df.shape[1])

    col_profiles: list[dict[str, Any]] = []
    for col in df.columns:
        s = df[col]
        missing = int(s.isna().sum())
        missing_ratio = float(missing / row_count) if row_count else 0.0
        unique = int(s.nunique(dropna=True))
        sample_values = [
            v if not (isinstance(v, float) and np.isnan(v)) else None
            for v in s.dropna().head(3).tolist()
        ]
        col_profiles.append(
            {
                "name": col,
                "dtype": str(s.dtype),
                "role": infer_role(col, df),
                "missing": missing,
                "missingRatio": round(missing_ratio, 4),
                "unique": unique,
                "sampleValues": [
                    v.item() if hasattr(v, "item") else v for v in sample_values
                ],
            }
        )

    warnings: list[str] = []
    numeric_cols = df.select_dtypes(include=[np.number]).columns.tolist()

    # Missing-value warnings.
    high_missing = [c["name"] for c in col_profiles if c["missingRatio"] > 0.3]
    if high_missing:
        warnings.append(
            f"Columns with >30% missing values: {', '.join(high_missing)}. Consider dropping or imputing."
        )

    # Duplicate rows.
    dup_count = int(df.duplicated().sum())
    if dup_count:
        warnings.append(f"{dup_count} duplicate rows detected; consider deduplication.")

    # Outliers (numeric).
    outlier_info: dict[str, int] = {}
    for col in numeric_cols:
        q1 = df[col].quantile(0.25)
        q3 = df[col].quantile(0.75)
        iqr = q3 - q1
        if iqr and iqr > 0:
            lo, hi = q1 - 1.5 * iqr, q3 + 1.5 * iqr
            outliers = int(((df[col] < lo) | (df[col] > hi)).sum())
            if outliers:
                outlier_info[col] = outliers
    if outlier_info:
        warnings.append(
            f"Potential outliers detected in: {', '.join(outlier_info.keys())} (IQR method)."
        )

    # Class imbalance for likely-target categorical columns.
    imbalance: dict[str, float] = {}
    for col in df.columns:
        if df[col].dtype == object and df[col].nunique() <= 20 and df[col].nunique() > 1:
            vc = df[col].value_counts(normalize=True)
            if len(vc) and vc.max() > 0.9:
                imbalance[col] = round(float(vc.max()), 4)
    if imbalance:
        warnings.append(
            f"Possible class imbalance: {', '.join(imbalance.keys())} (majority >90%)."
        )

    # Correlations (numeric).
    correlations: dict[str, float] = {}
    if len(numeric_cols) >= 2:
        corr = df[numeric_cols].corr().unstack()
        pairs = corr.where(lambda x: x.abs() >= 0.7)
        seen = set()
        for a, b in pairs.index:
            if a < b and (a, b) not in seen:
                seen.add((a, b))
                correlations[f"{a}~{b}"] = round(float(pairs.loc[a, b]), 4)

    profile = {
        "rowCount": row_count,
        "columnCount": column_count,
        "columns": col_profiles,
        "missingValues": {c["name"]: c["missing"] for c in col_profiles if c["missing"]},
        "duplicates": dup_count,
        "outliers": outlier_info,
        "classImbalance": imbalance,
        "correlations": correlations,
        "warnings": warnings,
        "preprocessingRecommendations": build_recommendations(col_profiles, numeric_cols, warnings),
    }
    return profile


def build_recommendations(cols: list[dict], numeric_cols: list[str], warnings: list[str]) -> list[str]:
    recs: list[str] = []
    for c in cols:
        if c["missingRatio"] > 0.3:
            recs.append(f"Impute or drop '{c['name']}' (high missing ratio).")
        elif c["missingRatio"] > 0:
            recs.append(f"Impute missing values in '{c['name']}'.")
        if c["dtype"] in ("object", "category") and c["role"] == "FEATURE":
            recs.append(f"Encode categorical feature '{c['name']}' (e.g. one-hot or ordinal).")
    for col in numeric_cols:
        recs.append(f"Consider scaling numeric feature '{col}' for distance-based models.")
    if not recs:
        recs.append("No major preprocessing steps required; dataset appears clean.")
    return recs
