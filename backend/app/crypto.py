"""Symmetric encryption helpers for secrets stored at rest (API hashes).

The Fernet key is derived from SECRET_KEY, which lives only in Doppler. Secrets
encrypted with this module are never returned to the UI or written to logs.
"""
from __future__ import annotations

import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken

from .config import settings


def _fernet() -> Fernet:
    digest = hashlib.sha256(f"tgc-enc::{settings.secret_key}".encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt(plaintext: str) -> str:
    return _fernet().encrypt(plaintext.encode("utf-8")).decode("ascii")


def decrypt(token: str) -> str:
    try:
        return _fernet().decrypt(token.encode("ascii")).decode("utf-8")
    except InvalidToken as exc:  # pragma: no cover - defensive
        raise ValueError("Unable to decrypt secret (SECRET_KEY changed?)") from exc
