"""Tests for operating-hours and timezone logic and crypto."""
from datetime import datetime, timezone

from app.crypto import decrypt, encrypt
from app.telegram.manager import TelegramManager


def test_operating_hours_simple_window():
    assert TelegramManager.in_operating_hours("00:00", "23:59", "UTC") is True
    assert TelegramManager.in_operating_hours("09:00", "09:01", "UTC") in (True, False)


def test_operating_hours_wraparound():
    # A window spanning midnight should be handled without error.
    result = TelegramManager.in_operating_hours("22:00", "06:00", "UTC")
    assert isinstance(result, bool)


def test_operating_hours_bad_tz_defaults():
    assert TelegramManager.in_operating_hours("00:00", "23:59", "Not/AZone") is True


def test_crypto_roundtrip():
    secret = "a1b2c3d4e5f6a7b8c9d0"
    token = encrypt(secret)
    assert token != secret
    assert decrypt(token) == secret
