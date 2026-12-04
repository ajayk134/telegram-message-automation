"""Instance settings and activity-log retention.

Settings are read-only runtime config from the environment, except the
activity-log retention policy which the admin can change at runtime and which
also powers the manual "clear logs" action.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from .. import activity
from ..config import settings
from ..db import get_db
from ..schemas import ActivityPurgeRequest, ActivityPurgeResult, SettingsOut, SettingsUpdate
from ..security import require_csrf
from ..services import cleanup

router = APIRouter(prefix="/api/settings", tags=["settings"])


async def _settings_out(db: AsyncSession) -> SettingsOut:
    stats = await cleanup.activity_stats(db)
    return SettingsOut(
        default_timezone=settings.default_timezone,
        app_env=settings.app_env,
        app_base_url=settings.app_base_url,
        scheduler_tick_seconds=settings.scheduler_tick_seconds,
        activity_retention_days=await cleanup.get_retention_days(db),
        activity_count=stats["count"],
        activity_oldest=stats["oldest"],
    )


@router.get("", response_model=SettingsOut)
async def get_settings_endpoint(db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    return await _settings_out(db)


@router.patch("", response_model=SettingsOut)
async def update_settings(
    payload: SettingsUpdate, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)
):
    if payload.activity_retention_days is not None:
        await cleanup.set_retention_days(db, payload.activity_retention_days)
        if payload.activity_retention_days == 0:
            summary = "Activity logs will be kept forever"
        else:
            summary = f"Activity logs kept for {payload.activity_retention_days} day(s)"
        await activity.record("settings_updated", summary, db=db)
        await db.commit()
    return await _settings_out(db)


@router.post("/activity/purge", response_model=ActivityPurgeResult)
async def purge_activity(
    payload: ActivityPurgeRequest | None = None,
    db: AsyncSession = Depends(get_db),
    _=Depends(require_csrf),
):
    older_than = payload.older_than_days if payload else None
    deleted = await cleanup.purge_activity_logs(db, older_than)
    scope = "all activity" if older_than is None else f"activity older than {older_than} day(s)"
    noun = "entry" if deleted == 1 else "entries"
    await activity.record("activity_purged", f"Cleared {deleted} {noun} ({scope})", db=db)
    await db.commit()
    return ActivityPurgeResult(deleted=deleted)
