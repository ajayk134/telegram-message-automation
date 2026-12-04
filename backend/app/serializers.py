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
        "last_connected_at": account.last_connected_at,
        "flood_until": account.flood_until,
        "created_at": account.created_at,
    }
