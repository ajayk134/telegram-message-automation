"""Tests for operating-hours and timezone logic and crypto."""
from datetime import datetime, timedelta, timezone

from app.crypto import decrypt, encrypt
from app.routers.groups import next_join_time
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


def _utc(*args):
    return datetime(*args, tzinfo=timezone.utc)


def test_next_join_time_first_join_is_immediate():
    now = _utc(2030, 1, 1, 12, 0)
    assert next_join_time(now, None, None, 900) == now


def test_next_join_time_after_pending_join():
    now = _utc(2030, 1, 1, 12, 0)
    pending = now + timedelta(minutes=5)
    # New join is spaced 15 min after the last queued join.
    assert next_join_time(now, pending, None, 900) == pending + timedelta(minutes=15)


def test_next_join_time_after_recent_request():
    now = _utc(2030, 1, 1, 12, 0)
    requested = now - timedelta(minutes=2)
    assert next_join_time(now, None, requested, 900) == requested + timedelta(minutes=15)


def test_next_join_time_old_activity_does_not_delay():
    now = _utc(2030, 1, 1, 12, 0)
    old = now - timedelta(hours=3)
    # Both old pending and old request => now wins (no artificial delay).
    assert next_join_time(now, old, old, 900) == now


def test_next_join_time_handles_naive_datetimes():
    now = datetime(2030, 1, 1, 12, 0)  # naive
    out = next_join_time(now, None, None, 900)
    assert out.tzinfo is not None
    assert out == now.replace(tzinfo=timezone.utc)


def test_next_join_time_interval_floor():
    now = _utc(2030, 1, 1, 12, 0)
    requested = now
    # A non-positive interval still yields at least a one-second gap.
    assert next_join_time(now, None, requested, 0) == now + timedelta(seconds=1)
