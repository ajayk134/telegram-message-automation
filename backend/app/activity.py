"""Activity log writer (opens its own DB session so it is safe from workers)."""
from __future__ import annotations

import logging
from typing import Any, Optional

from sqlalchemy.ext.asyncio import AsyncSession

from .db import SessionLocal
from .models import ActivityLog

logger = logging.getLogger("tgc.activity")


async def record(
    event: str,
    message: str,
    *,
    level: str = "info",
    account_id: Optional[int] = None,
    campaign_id: Optional[int] = None,
    group_id: Optional[int] = None,
    meta: Optional[dict[str, Any]] = None,
    db: Optional[AsyncSession] = None,
) -> None:
    payload = ActivityLog(
        event=event,
        message=message[:4000],
        level=level,
        account_id=account_id,
        campaign_id=campaign_id,
        group_id=group_id,
        meta=meta or {},
    )
    try:
        if db is not None:
            db.add(payload)
            await db.flush()
        else:
            async with SessionLocal() as session:
                session.add(payload)
                await session.commit()
    except Exception:  # pragma: no cover - logging must never crash callers
        logger.exception("failed to persist activity log")
