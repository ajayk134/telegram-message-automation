"""Tests for password hashing and session token helpers."""
from app.security import hash_password, new_csrf, new_token, verify_password


def test_password_hash_roundtrip():
    h = hash_password("s3cret-password")
    assert h != "s3cret-password"
    assert verify_password("s3cret-password", h) is True
    assert verify_password("wrong", h) is False


def test_tokens_are_unique():
    assert new_token() != new_token()
    assert new_csrf() != new_csrf()
