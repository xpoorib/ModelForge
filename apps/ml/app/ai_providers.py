"""Provider-agnostic AI client for the ML service.

The ML service calls AI providers to generate model plans and training code.
Mirrors the provider abstraction in the NestJS backend so multiple providers
(OpenAI, Anthropic, Gemini, Azure OpenAI, Hugging Face, custom OpenAI-compatible)
can be used without changing the core.
"""
from __future__ import annotations

import json
from typing import Any

import httpx

from .config import settings


class ProviderError(Exception):
    pass


def _chat(
    provider: str,
    model: str,
    messages: list[dict],
    api_key: str,
    base_url: str | None,
    temperature: float = 0.2,
    max_tokens: int = 2000,
    json_mode: bool = False,
) -> str:
    provider = provider or "openai"

    if provider == "anthropic":
        url = (base_url or "https://api.anthropic.com/v1").rstrip("/") + "/messages"
        headers = {
            "x-api-key": api_key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        }
        system = next((m["content"] for m in messages if m["role"] == "system"), "")
        payload = {
            "model": model,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "messages": [m for m in messages if m["role"] != "system"],
        }
        if system:
            payload["system"] = system
    elif provider == "huggingface":
        url = (base_url or "https://api-inference.huggingface.co").rstrip("/") + f"/models/{model}"
        headers = {"Authorization": f"Bearer {api_key}", "content-type": "application/json"}
        payload = {"inputs": " ".join(m["content"] for m in messages)}
    else:
        # OpenAI-compatible (OpenAI, Gemini, Azure OpenAI, custom)
        url = (base_url or "https://api.openai.com/v1").rstrip("/") + "/chat/completions"
        headers = {"Authorization": f"Bearer {api_key}", "content-type": "application/json"}
        payload = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}

    try:
        with httpx.Client(timeout=60.0) as client:
            r = client.post(url, headers=headers, json=payload)
            if not r.ok:
                raise ProviderError(f"{provider} API error {r.status_code}: {r.text[:200]}")
            data = r.json()
    except httpx.HTTPError as e:
        raise ProviderError(f"{provider} request failed: {e}") from e

    if provider == "anthropic":
        return "".join(b.get("text", "") for b in data.get("content", []))
    if provider == "huggingface":
        return json.dumps(data)
    return data["choices"][0]["message"]["content"]


def _resolve_key(provider: str) -> str:
    mapping = {
        "openai": settings.openai_api_key,
        "anthropic": settings.anthropic_api_key,
        "gemini": settings.gemini_api_key,
        "azure_openai": settings.azure_openai_api_key,
        "huggingface": settings.huggingface_api_key,
        "custom_openai": settings.openai_api_key,
    }
    return mapping.get(provider, "")


def chat(
    provider: str,
    model: str,
    messages: list[dict],
    base_url: str | None = None,
    api_key: str | None = None,
    **kwargs: Any,
) -> str:
    key = api_key or _resolve_key(provider)
    if not key:
        raise ProviderError(f"No API key available for provider '{provider}'")
    return _chat(provider, model, messages, key, base_url, **kwargs)


def chat_json(
    provider: str,
    model: str,
    messages: list[dict],
    base_url: str | None = None,
    api_key: str | None = None,
) -> dict:
    content = chat(provider, model, messages, base_url, api_key, json_mode=True)
    try:
        return json.loads(content)
    except json.JSONDecodeError:
        # Extract the first JSON object from the response.
        start = content.find("{")
        end = content.rfind("}")
        if start != -1 and end != -1:
            return json.loads(content[start : end + 1])
        raise ProviderError("Provider did not return valid JSON")
