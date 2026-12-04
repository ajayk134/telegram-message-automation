"""Activity log and live status endpoints."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings
from ..db import get_db
from ..models import ActivityLog, Campaign, SendJob, TelegramAccount
from ..schemas import LogOut, StatusOut
from ..security import require_csrf

router = APIRouter(prefix="/api", tags=["logs"])


@router.get("/logs", response_model=list[LogOut])
async def list_logs(
    level: str | None = None,
    account_id: int | None = None,
    campaign_id: int | None = None,
    event: str | None = None,
    q: str | None = None,
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    _=Depends(require_csrf),
):
    stmt = select(ActivityLog).order_by(ActivityLog.id.desc())
    if level:
        stmt = stmt.where(ActivityLog.level == level)
    if account_id is not None:
        stmt = stmt.where(ActivityLog.account_id == account_id)
    if campaign_id is not None:
        stmt = stmt.where(ActivityLog.campaign_id == campaign_id)
    if event:
        stmt = stmt.where(ActivityLog.event == event)
    if q:
        stmt = stmt.where(ActivityLog.message.ilike(f"%{q}%"))
    stmt = stmt.limit(limit).offset(offset)
    rows = (await db.execute(stmt)).scalars().all()
    return rows


@router.get("/status", response_model=StatusOut)
async def status(db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    connected = (
        await db.execute(select(func.count(TelegramAccount.id)).where(TelegramAccount.status == "connected"))
    ).scalar_one()
    running = (
        await db.execute(select(func.count(Campaign.id)).where(Campaign.status == "running"))
    ).scalar_one()
    pending = (
        await db.execute(select(func.count(SendJob.id)).where(SendJob.status.in_(["pending", "sending"])))
    ).scalar_one()
    return StatusOut(
        server_time=datetime.now(timezone.utc),
        accounts_connected=connected,
        campaigns_running=running,
        jobs_pending=pending,
    )
