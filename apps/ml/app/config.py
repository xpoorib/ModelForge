"""ModelForge ML service configuration."""
from __future__ import annotations

import os
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", case_sensitive=False)

    # Service
    ml_service_url: str = "http://localhost:8000"
    ml_artifact_dir: str = "./var/artifacts"
    ml_workers: int = 2
    log_level: str = "info"

    # AI provider fallbacks (per-workspace keys are stored/encrypted in the API)
    openai_api_key: str = ""
    anthropic_api_key: str = ""
    gemini_api_key: str = ""
    azure_openai_api_key: str = ""
    huggingface_api_key: str = ""

    # Storage (S3-compatible)
    storage_endpoint: str = "http://localhost:9000"
    storage_region: str = "us-east-1"
    storage_bucket: str = "modelforge"
    storage_access_key: str = "minioadmin"
    storage_secret_key: str = "minioadmin"
    storage_use_path_style: bool = True

    @property
    def artifact_dir(self) -> Path:
        p = Path(self.ml_artifact_dir)
        p.mkdir(parents=True, exist_ok=True)
        return p


settings = Settings()

# Ensure artifact dir exists on import.
settings.artifact_dir.mkdir(parents=True, exist_ok=True)
