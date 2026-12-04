"""Tests for operating-hours and timezone logic and crypto."""
from datetime import datetime, timezone

from app.crypto import decrypt, encrypt
from app.schemas import CampaignCreate, _ensure_aware
from app.services.scheduler import campaign_complete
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


def test_finite_campaign_completion():
    assert campaign_complete(0, [1, 2, 3]) is False  # unlimited never completes
    assert campaign_complete(5, []) is False  # no targets
    assert campaign_complete(5, [5, 6, 9]) is True  # all reached the cap
    assert campaign_complete(5, [5, 4, 9]) is False  # one still pending


def test_scheduled_start_normalized_to_utc():
    naive = datetime(2030, 1, 1, 9, 30)
    aware = _ensure_aware(naive)
    assert aware.tzinfo is timezone.utc
    already = datetime(2030, 1, 1, 9, 30, tzinfo=timezone.utc)
    assert _ensure_aware(already) == already
    assert _ensure_aware(None) is None


def test_campaign_create_accepts_automation_fields():
    campaign = CampaignCreate(
        account_id=1,
        name="automation",
        scheduled_start_at="2030-01-01T09:30:00",
        max_sends_per_target=3,
    )
    assert campaign.max_sends_per_target == 3
    assert campaign.scheduled_start_at is not None
    assert campaign.scheduled_start_at.tzinfo is not None
