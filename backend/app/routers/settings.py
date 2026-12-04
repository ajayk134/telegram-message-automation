"""Read-only settings endpoint."""
from __future__ import annotations

from fastapi import APIRouter, Depends

from ..config import settings
from ..schemas import SettingsOut
from ..security import require_csrf

router = APIRouter(prefix="/api/settings", tags=["settings"])


@router.get("", response_model=SettingsOut)
async def get_settings_endpoint(_=Depends(require_csrf)):
    return SettingsOut(
        default_timezone=settings.default_timezone,
        app_env=settings.app_env,
        app_base_url=settings.app_base_url,
        scheduler_tick_seconds=settings.scheduler_tick_seconds,
    )
