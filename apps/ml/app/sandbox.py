"""Sandboxed execution of AI-generated training code.

Uses RestrictedPython to execute generated code in a constrained environment
so unsafe operations (filesystem access, network, subprocess) are blocked.
The sandbox exposes a minimal, safe set of builtins and a controlled file
handle for reading the dataset CSV.
"""
from __future__ import annotations

import io
import traceback
from typing import Any

from RestrictedPython import compile_restricted_exec, safe_globals
from RestrictedPython.PrintCollector import PrintCollector


class SandboxError(Exception):
    pass


def _build_safe_globals(dataset_csv: str) -> dict:
    """Construct a restricted globals dict with a safe subset of modules."""
    import numpy as np
    import pandas as pd
    from sklearn.model_selection import train_test_split

    base = safe_globals.copy()


    # Restrict __import__ to an allow-list of safe ML/data libraries.
    allowed = {
        "pandas", "numpy", "sklearn", "sklearn.model_selection",
        "sklearn.pipeline", "sklearn.compose", "sklearn.impute",
        "sklearn.preprocessing", "sklearn.linear_model", "sklearn.ensemble",
        "sklearn.metrics", "sklearn.svm",
    }

    def _safe_import(name, *args, **kwargs):
        if name not in allowed:
            raise SandboxError(f"Import of '{name}' is not allowed in the sandbox")
        return __import__(name, *args, **kwargs)

    base["__builtins__"] = dict(base.get("__builtins__", {}))
    base["__builtins__"]["__import__"] = _safe_import

    # Provide safe references to common libraries.
    base["pd"] = pd
    base["np"] = np
    base["train_test_split"] = train_test_split
    base["dataset_csv"] = dataset_csv
    # Replace `open` with a controlled reader bound to the dataset CSV.
    base["__builtins__"]["open"] = lambda *a, **k: io.StringIO(dataset_csv)
    return base


def execute(code: str, dataset_csv: str, timeout_seconds: int = 60) -> dict[str, Any]:
    """Execute generated training code in the sandbox and capture output."""
    try:
        compiled = compile_restricted_exec(code, "<generated>", "exec")
        source = compiled.code
    except Exception as e:
        return {"stdout": "", "error": f"Compilation error: {e}", "success": False, "traceback": traceback.format_exc()}

    g = _build_safe_globals(dataset_csv)
    # RestrictedPython rewrites `print(...)` to call `_print_(_getattr_)` then
    # `._call_print(...)` on the result. So `_print_` must be the PrintCollector
    # class; the instance is stored under the name `_print` in the globals.
    g["_print_"] = PrintCollector
    result: dict[str, Any] = {"stdout": "", "error": None, "success": False}

    try:
        exec(source, g, g)  # type: ignore[arg-type]
        result["success"] = True
    except Exception as e:
        result["error"] = str(e)
        result["traceback"] = traceback.format_exc()
    collector = g.get("_print")
    result["stdout"] = "".join(collector.txt) if collector is not None else ""
    return result
