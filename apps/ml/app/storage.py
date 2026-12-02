"""S3-compatible storage client for the ML service.

Reads datasets and writes model artifacts to MinIO / S3 / Cloudflare R2.
Signs requests with AWS SigV4 so it works against any S3-compatible store.
"""
from __future__ import annotations

import hashlib
import hmac
from datetime import datetime, timezone
from urllib.parse import urlparse

import httpx

from .config import settings


def _sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _hmac(key: bytes, data: str) -> bytes:
    return hmac.new(key, data.encode("utf-8"), hashlib.sha256).digest()


def _host() -> str:
    return urlparse(settings.storage_endpoint).netloc


def _canonical_uri(key: str) -> str:
    path = f"/{settings.storage_bucket}/{key.lstrip('/')}"
    return "/".join(p.replace(" ", "%20") for p in path.split("/"))


def _sign(method: str, url: str, body: bytes) -> dict:
    now = datetime.now(timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")
    payload_hash = _sha256_hex(body)
    canonical_headers = (
        f"host:{_host()}\n"
        f"x-amz-content-sha256:{payload_hash}\n"
        f"x-amz-date:{amz_date}\n"
    )
    signed_headers = "host;x-amz-content-sha256;x-amz-date"
    canonical_request = "\n".join([method, _canonical_uri(urlparse(url).path), "", canonical_headers, signed_headers, payload_hash])
    credential_scope = f"{date_stamp}/{settings.storage_region}/s3/aws4_request"
    string_to_sign = "\n".join(["AWS4-HMAC-SHA256", amz_date, credential_scope, _sha256_hex(canonical_request.encode())])
    k_date = _hmac(f"AWS4{settings.storage_secret_key}".encode(), date_stamp)
    k_region = _hmac(k_date, settings.storage_region)
    k_service = _hmac(k_region, "s3")
    k_signing = _hmac(k_service, "aws4_request")
    signature = hmac.new(k_signing, string_to_sign.encode(), hashlib.sha256).hexdigest()
    return {
        "host": _host(),
        "x-amz-date": amz_date,
        "x-amz-content-sha256": payload_hash,
        "Authorization": (
            f"AWS4-HMAC-SHA256 Credential={settings.storage_access_key}/{credential_scope}, "
            f"SignedHeaders={signed_headers}, Signature={signature}"
        ),
    }


def _url(key: str) -> str:
    return f"{settings.storage_endpoint.rstrip('/')}/{settings.storage_bucket}/{key.lstrip('/')}"


def put_object(key: str, data: bytes, content_type: str = "application/octet-stream") -> str:
    body = data
    headers = _sign("PUT", _url(key), body)
    headers["Content-Type"] = content_type
    with httpx.Client() as client:
        r = client.put(_url(key), content=body, headers=headers)
        r.raise_for_status()
    return _url(key)


def get_object(key: str) -> bytes:
    headers = _sign("GET", _url(key), b"")
    headers.pop("Content-Type", None)
    with httpx.Client() as client:
        r = client.get(_url(key), headers=headers)
        r.raise_for_status()
    return r.content


def delete_object(key: str) -> None:
    headers = _sign("DELETE", _url(key), b"")
    with httpx.Client() as client:
        r = client.delete(_url(key), headers=headers)
        r.raise_for_status()


def save_artifact(name: str, data: bytes) -> str:
    """Persist an artifact under the artifact dir and return its storage key."""
    key = f"artifacts/{name}"
    return put_object(key, data)
