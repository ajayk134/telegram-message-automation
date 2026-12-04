"""Data retention for activity logs.

The admin picks how long activity history is kept (Settings). A daily sweep in
the scheduler deletes older rows, and the same policy powers the manual
"clear logs" action. A retention of 0 means "keep everything".
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings
from ..db import SessionLocal
from ..models import ActivityLog, AppSetting

logger = logging.getLogger("tgc.retention")

RETENTION_KEY = "activity_retention"
PRUNE_INTERVAL_HOURS = 24
_last_prune: datetime | None = None


def _now() -> datetime:
    return datetime.now(timezone.utc)


async def get_retention_days(db: AsyncSession) -> int:
    """Current policy in days (0 = keep forever), falling back to config."""
    row = await db.get(AppSetting, RETENTION_KEY)
    value = row.value if row and isinstance(row.value, dict) else None
    if value and "days" in value:
        try:
            return max(0, int(value["days"]))
        except (TypeError, ValueError):
            pass
    return max(0, settings.activity_retention_days)


async def set_retention_days(db: AsyncSession, days: int) -> int:
    days = max(0, int(days))
    row = await db.get(AppSetting, RETENTION_KEY)
    if row is None:
        db.add(AppSetting(key=RETENTION_KEY, value={"days": days}))
    else:
        row.value = {"days": days}
    await db.commit()
    return days


async def activity_stats(db: AsyncSession) -> dict:
    count = (await db.execute(select(func.count(ActivityLog.id)))).scalar_one()
    oldest = (await db.execute(select(func.min(ActivityLog.created_at)))).scalar_one()
    return {"count": int(count or 0), "oldest": oldest}


async def purge_activity_logs(db: AsyncSession, older_than_days: int | None = None) -> int:
    """Delete activity rows. ``older_than_days=None`` clears everything."""
    stmt = delete(ActivityLog)
    if older_than_days is not None:
        cutoff = _now() - timedelta(days=max(0, older_than_days))
        stmt = stmt.where(ActivityLog.created_at < cutoff)
    result = await db.execute(stmt)
    await db.commit()
    return int(result.rowcount or 0)


async def prune_activity_logs(force: bool = False) -> int:
    """Daily sweep used by the scheduler; honours the configured retention."""
    global _last_prune
    now = _now()
    if not force and _last_prune and now - _last_prune < timedelta(hours=PRUNE_INTERVAL_HOURS):
        return 0
    _last_prune = now
    async with SessionLocal() as db:
        days = await get_retention_days(db)
        if days <= 0:
            return 0
        removed = await purge_activity_logs(db, days)
    if removed:
        logger.info("retention: removed %s activity log row(s) older than %s day(s)", removed, days)
    return removed
