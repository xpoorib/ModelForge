"""ModelForge ML service — FastAPI application.

Exposes the machine-learning pipeline (profiling, planning, preprocessing,
training, evaluation, code generation, prediction) as a REST API consumed by
the NestJS backend.
"""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from . import (
    ai_providers,
    codegen,
    datasets,
    evaluation,
    model_card,
    planning,
    preprocessing,
    prediction,
    training,
)
from .config import settings

logging.basicConfig(level=settings.log_level.upper())
logger = logging.getLogger("modelforge.ml")


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("ModelForge ML service starting")
    yield
    logger.info("ModelForge ML service stopping")


app = FastAPI(
    title="ModelForge ML Service",
    version="1.0.0",
    description="ML pipeline: profiling, planning, preprocessing, training, evaluation, prediction.",
    lifespan=lifespan,
)


# ---------------------------------------------------------------------------
# Request schemas
# ---------------------------------------------------------------------------
class ProfileRequest(BaseModel):
    storageKey: str
    source: str
    columns: list[str] | None = None


class PlanRequest(BaseModel):
    prompt: str
    datasetSchema: Any
    provider: str = "openai"
    model: str = "gpt-4o-mini"
    constraints: dict | None = None


class PreprocessRequest(BaseModel):
    storageKey: str
    plan: dict


class TrainRequest(BaseModel):
    jobId: str
    datasetKey: str
    datasetVersion: int
    plan: dict
    modelCandidates: list[dict]
    tuning: dict


class EvaluateRequest(BaseModel):
    jobId: str
    modelArtifactKey: str
    plan: dict


class CodeRequest(BaseModel):
    plan: dict
    modelClass: str


class PredictRequest(BaseModel):
    artifactKey: str
    input: Any


class PredictBatchRequest(BaseModel):
    artifactKey: str
    storageKey: str
    jobId: str
    source: str = "CSV"


class ModelCardRequest(BaseModel):
    modelVersion: dict


# ---------------------------------------------------------------------------
# Health
# ---------------------------------------------------------------------------
@app.get("/health")
async def health():
    return {"status": "healthy", "service": "modelforge-ml", "version": "1.0.0"}


# ---------------------------------------------------------------------------
# Datasets
# ---------------------------------------------------------------------------
@app.post("/v1/datasets/profile")
async def profile(req: ProfileRequest):
    try:
        return datasets.profile_dataset(req.storageKey, req.source, req.columns)
    except FileNotFoundError:
        raise HTTPException(404, "Dataset not found in storage")
    except Exception as e:
        logger.exception("Profiling failed")
        raise HTTPException(500, f"Profiling failed: {e}")


# ---------------------------------------------------------------------------
# Planning
# ---------------------------------------------------------------------------
@app.post("/v1/plans/generate")
async def generate_plan(req: PlanRequest):
    try:
        return planning.generate_plan(
            prompt=req.prompt,
            dataset_schema=req.datasetSchema or [],
            provider=req.provider,
            model=req.model,
            constraints=req.constraints,
        )
    except ai_providers.ProviderError as e:
        raise HTTPException(502, str(e))
    except Exception as e:
        logger.exception("Plan generation failed")
        raise HTTPException(500, f"Plan generation failed: {e}")


# ---------------------------------------------------------------------------
# Preprocessing
# ---------------------------------------------------------------------------
@app.post("/v1/preprocessing/run")
async def preprocess(req: PreprocessRequest):
    try:
        return preprocessing.run_preprocessing(req.storageKey, req.plan.get("source", "CSV"), req.plan)
    except Exception as e:
        logger.exception("Preprocessing failed")
        raise HTTPException(500, f"Preprocessing failed: {e}")


# ---------------------------------------------------------------------------
# Training
# ---------------------------------------------------------------------------
@app.post("/v1/training/run")
async def train(req: TrainRequest):
    try:
        return training.train_model(
            job_id=req.jobId,
            storage_key=req.datasetKey,
            source=req.plan.get("source", "CSV"),
            plan=req.plan,
            model_candidates=req.modelCandidates,
            tuning=req.tuning,
        )
    except Exception as e:
        logger.exception("Training failed")
        raise HTTPException(500, f"Training failed: {e}")


@app.get("/v1/training/{job_id}/status")
async def training_status(job_id: str):
    return training.get_status(job_id)


@app.post("/v1/training/{job_id}/cancel")
async def training_cancel(job_id: str):
    return training.cancel(job_id)


# ---------------------------------------------------------------------------
# Evaluation
# ---------------------------------------------------------------------------
@app.post("/v1/evaluation/run")
async def evaluate(req: EvaluateRequest):
    try:
        return evaluation.evaluate(req.jobId, req.plan.get("storageKey", ""), req.plan.get("source", "CSV"), req.plan)
    except FileNotFoundError:
        raise HTTPException(404, "Trained model not found")
    except Exception as e:
        logger.exception("Evaluation failed")
        raise HTTPException(500, f"Evaluation failed: {e}")


# ---------------------------------------------------------------------------
# Code generation
# ---------------------------------------------------------------------------
@app.post("/v1/code/generate")
async def generate_code(req: CodeRequest):
    try:
        return codegen.generate_code(req.plan, req.modelClass)
    except Exception as e:
        logger.exception("Code generation failed")
        raise HTTPException(500, f"Code generation failed: {e}")


# ---------------------------------------------------------------------------
# Prediction
# ---------------------------------------------------------------------------
@app.post("/v1/predict")
async def predict(req: PredictRequest):
    try:
        return prediction.predict(req.artifactKey, req.input)
    except FileNotFoundError:
        raise HTTPException(404, "Model artifact not found")
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception as e:
        logger.exception("Prediction failed")
        raise HTTPException(500, f"Prediction failed: {e}")


@app.post("/v1/predict/batch")
async def predict_batch(req: PredictBatchRequest):
    try:
        return prediction.predict_batch(req.artifactKey, req.storageKey, req.source, req.jobId)
    except FileNotFoundError:
        raise HTTPException(404, "Model artifact not found")
    except Exception as e:
        logger.exception("Batch prediction failed")
        raise HTTPException(500, f"Batch prediction failed: {e}")


# ---------------------------------------------------------------------------
# Model card
# ---------------------------------------------------------------------------
@app.post("/v1/models/model-card")
async def make_model_card(req: ModelCardRequest):
    return model_card.generate_model_card(req.modelVersion)
