"""Analytics endpoints (overview + time series + breakdowns)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import get_db
from ..models import (
    Campaign,
    GroupTarget,
    SendJob,
    TelegramAccount,
)
from ..schemas import AccountAnalytics, GroupAnalytics, OverviewStats, TimeseriesPoint
from ..security import require_csrf

router = APIRouter(prefix="/api/analytics", tags=["analytics"])


def _day_start() -> datetime:
    return datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)


@router.get("/overview", response_model=OverviewStats)
async def overview(db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    total_accounts = (await db.execute(select(func.count(TelegramAccount.id)))).scalar_one()
    connected_accounts = (
        await db.execute(select(func.count(TelegramAccount.id)).where(TelegramAccount.status == "connected"))
    ).scalar_one()
    total_campaigns = (await db.execute(select(func.count(Campaign.id)))).scalar_one()
    active_campaigns = (
        await db.execute(select(func.count(Campaign.id)).where(Campaign.status == "running"))
    ).scalar_one()
    paused_campaigns = (
        await db.execute(select(func.count(Campaign.id)).where(Campaign.status == "paused"))
    ).scalar_one()

    sent = (await db.execute(select(func.count(SendJob.id)).where(SendJob.status == "sent"))).scalar_one()
    failed = (await db.execute(select(func.count(SendJob.id)).where(SendJob.status == "failed"))).scalar_one()
    pending = (
        await db.execute(select(func.count(SendJob.id)).where(SendJob.status.in_(["pending", "sending"])))
    ).scalar_one()
    day_start = _day_start()
    sent_today = (
        await db.execute(
            select(func.count(SendJob.id)).where(SendJob.status == "sent", SendJob.sent_at >= day_start)
        )
    ).scalar_one()
    failed_today = (
        await db.execute(
            select(func.count(SendJob.id)).where(SendJob.status == "failed", SendJob.updated_at >= day_start)
        )
    ).scalar_one()

    total_groups = (await db.execute(select(func.count(GroupTarget.id)))).scalar_one()
    groups_joined = (
        await db.execute(select(func.count(GroupTarget.id)).where(GroupTarget.membership == "member"))
    ).scalar_one()

    last_send_at = (await db.execute(select(func.max(SendJob.sent_at)))).scalar_one()
    next_run_at = (
        await db.execute(select(func.min(Campaign.next_run_at)).where(Campaign.status == "running"))
    ).scalar_one()

    return OverviewStats(
        total_accounts=total_accounts,
        connected_accounts=connected_accounts,
        total_campaigns=total_campaigns,
        active_campaigns=active_campaigns,
        paused_campaigns=paused_campaigns,
        messages_sent=sent,
        messages_failed=failed,
        messages_pending=pending,
        sent_today=sent_today,
        failed_today=failed_today,
        total_groups=total_groups,
        groups_joined=groups_joined,
        last_send_at=last_send_at,
        next_run_at=next_run_at,
    )


@router.get("/timeseries", response_model=list[TimeseriesPoint])
async def timeseries(
    period: str = Query("daily", pattern="^(daily|weekly|monthly)$"),
    days: int = Query(30, ge=1, le=365),
    db: AsyncSession = Depends(get_db),
    _=Depends(require_csrf),
):
    trunc = {"daily": "day", "weekly": "week", "monthly": "month"}[period]
    since = datetime.now(timezone.utc) - timedelta(days=days)
    # Failed jobs never set sent_at, so bucket on the last state change instead of
    # dropping them into a NULL bucket (which made failures invisible in charts).
    bucket = func.date_trunc(trunc, func.coalesce(SendJob.sent_at, SendJob.updated_at))
    rows = (
        await db.execute(
            select(
                bucket.label("bucket"),
                func.count(SendJob.id).filter(SendJob.status == "sent").label("sent"),
                func.count(SendJob.id).filter(SendJob.status == "failed").label("failed"),
            )
            .where(SendJob.created_at >= since, SendJob.status.in_(["sent", "failed"]))
            .group_by(bucket)
            .order_by(bucket)
        )
    ).all()
    return [
        TimeseriesPoint(bucket=r.bucket.date().isoformat() if r.bucket else "", sent=r.sent, failed=r.failed)
        for r in rows
        if r.bucket
    ]


@router.get("/accounts", response_model=list[AccountAnalytics])
async def per_account(db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    accounts = (await db.execute(select(TelegramAccount).order_by(TelegramAccount.id))).scalars().all()
    rows = (
        await db.execute(
            select(
                SendJob.account_id,
                func.count(SendJob.id).filter(SendJob.status == "sent").label("sent"),
                func.count(SendJob.id).filter(SendJob.status == "failed").label("failed"),
                func.count(SendJob.id)
                .filter(SendJob.status.in_(["pending", "sending"]))
                .label("pending"),
            ).group_by(SendJob.account_id)
        )
    ).all()
    stats = {r.account_id: r for r in rows}
    out = []
    for account in accounts:
        row = stats.get(account.id)
        out.append(
            AccountAnalytics(
                account_id=account.id,
                name=account.name,
                status=account.status,
                sent=row.sent if row else 0,
                failed=row.failed if row else 0,
                pending=row.pending if row else 0,
            )
        )
    return out


@router.get("/groups", response_model=list[GroupAnalytics])
async def per_group(
    account_id: int | None = None, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)
):
    stmt = select(GroupTarget).order_by(GroupTarget.sent_count.desc()).limit(100)
    if account_id is not None:
        stmt = stmt.where(GroupTarget.account_id == account_id)
    groups = (await db.execute(stmt)).scalars().all()
    account_ids = {g.account_id for g in groups}
    accounts = {
        a.id: a.name
        for a in (await db.execute(select(TelegramAccount).where(TelegramAccount.id.in_(account_ids)))).scalars().all()
    } if account_ids else {}
    return [
        GroupAnalytics(
            group_id=g.id,
            title=g.title,
            link=g.link,
            sent=g.sent_count,
            failed=g.failed_count,
            membership=g.membership,
            account_name=accounts.get(g.account_id),
        )
        for g in groups
    ]


@router.get("/campaigns")
async def per_campaign(db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    """Campaign comparison data for the analytics workspace."""
    campaigns = (await db.execute(select(Campaign).order_by(Campaign.id.desc()))).scalars().all()
    rows = (
        await db.execute(
            select(
                SendJob.campaign_id,
                func.count(SendJob.id).filter(SendJob.status == "sent").label("sent"),
                func.count(SendJob.id).filter(SendJob.status == "failed").label("failed"),
                func.count(SendJob.id)
                .filter(SendJob.status.in_(["pending", "sending"]))
                .label("pending"),
            ).group_by(SendJob.campaign_id)
        )
    ).all()
    stats = {r.campaign_id: r for r in rows}
    account_ids = {c.account_id for c in campaigns}
    accounts = {
        a.id: a.name
        for a in (
            await db.execute(select(TelegramAccount).where(TelegramAccount.id.in_(account_ids)))
        ).scalars().all()
    } if account_ids else {}
    out = []
    for campaign in campaigns:
        row = stats.get(campaign.id)
        sent = row.sent if row else 0
        failed = row.failed if row else 0
        pending = row.pending if row else 0
        total = sent + failed
        out.append(
            {
                "campaign_id": campaign.id,
                "name": campaign.name,
                "account_name": accounts.get(campaign.account_id, "—"),
                "status": campaign.status,
                "sent": sent,
                "failed": failed,
                "pending": pending,
                "success_rate": round((sent / total) * 100) if total else 100,
                "last_run_at": campaign.last_run_at,
                "next_run_at": campaign.next_run_at,
            }
        )
    return out
