"""Safe serialization helpers (never expose secrets)."""
from __future__ import annotations

from .telegram.manager import manager, mask_phone


def account_out(account) -> dict:
    return {
        "id": account.id,
        "name": account.name,
        "phone_masked": mask_phone(account.phone),
        "api_id": account.api_id,
        "status": account.status,
        "connected": manager.is_connected(account.id),
        "enabled": account.enabled,
        "tg_username": account.tg_username,
        "first_name": account.first_name,
        "last_name": account.last_name,
        "last_error": account.last_error,
        "timezone": account.timezone,
        "min_interval_seconds": account.min_interval_seconds,
        "max_interval_seconds": account.max_interval_seconds,
        "daily_limit": account.daily_limit,
        "operating_hours_start": account.operating_hours_start,
        "operating_hours_end": account.operating_hours_end,
        "randomize_order": account.randomize_order,
        "last_connected_at": account.last_connected_at,
        "created_at": account.created_at,
    }
