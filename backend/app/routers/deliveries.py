"""Delivery monitoring: per-job feed, summary stats and retry controls.

Exposes the persistent ``SendJob`` queue so operators can see individual
deliveries (queued, sending, sent, failed), filter them and requeue failures.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from .. import activity
from ..db import get_db
from ..models import Campaign, GroupTarget, Message, SendJob, TelegramAccount
from ..schemas import DeliveryOut, DeliveryStats
from ..security import require_csrf

router = APIRouter(prefix="/api/deliveries", tags=["deliveries"])

ACTIVE = ("pending", "sending")
FAILED = "failed"


@router.get("/stats", response_model=DeliveryStats)
async def delivery_stats(
    account_id: int | None = None,
    campaign_id: int | None = None,
    db: AsyncSession = Depends(get_db),
    _=Depends(require_csrf),
):
    def scope(stmt):
        if account_id is not None:
            stmt = stmt.where(SendJob.account_id == account_id)
        if campaign_id is not None:
            stmt = stmt.where(SendJob.campaign_id == campaign_id)
        return stmt

    def count_for(statuses):
        return scope(select(func.count(SendJob.id)).where(SendJob.status.in_(statuses)))

    sent = (await db.execute(count_for(["sent"]))).scalar_one()
    failed = (await db.execute(count_for([FAILED]))).scalar_one()
    pending = (await db.execute(count_for(["pending"]))).scalar_one()
    sending = (await db.execute(count_for(["sending"]))).scalar_one()
    ignored = (await db.execute(count_for(["skipped"]))).scalar_one()

    hour_ago = datetime.now(timezone.utc) - timedelta(hours=1)
    sent_last_hour = (
        await db.execute(
            scope(
                select(func.count(SendJob.id)).where(
                    SendJob.status == "sent", SendJob.sent_at >= hour_ago
                )
            )
        )
    ).scalar_one()
    failed_last_hour = (
        await db.execute(
            scope(
                select(func.count(SendJob.id)).where(
                    SendJob.status == FAILED, SendJob.updated_at >= hour_ago
                )
            )
        )
    ).scalar_one()

    total = sent + failed + pending + sending
    success_rate = round((sent / (sent + failed)) * 100) if (sent + failed) else 100
    return DeliveryStats(
        sent=sent,
        failed=failed,
        pending=pending,
        sending=sending,
        total=total + ignored,
        success_rate=success_rate,
        sent_last_hour=sent_last_hour,
        failed_last_hour=failed_last_hour,
    )


@router.get("", response_model=list[DeliveryOut])
async def list_deliveries(
    status: str | None = None,
    account_id: int | None = None,
    campaign_id: int | None = None,
    q: str | None = None,
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    _=Depends(require_csrf),
):
    stmt = (
        select(SendJob)
        .join(Campaign, Campaign.id == SendJob.campaign_id)
        .join(TelegramAccount, TelegramAccount.id == SendJob.account_id)
        .join(GroupTarget, GroupTarget.id == SendJob.group_id)
        .join(Message, Message.id == SendJob.message_id)
        .order_by(SendJob.id.desc())
        .limit(limit)
        .offset(offset)
    )
    if status == "active":
        stmt = stmt.where(SendJob.status.in_(ACTIVE))
    elif status:
        stmt = stmt.where(SendJob.status == status)
    if account_id is not None:
        stmt = stmt.where(SendJob.account_id == account_id)
    if campaign_id is not None:
        stmt = stmt.where(SendJob.campaign_id == campaign_id)
    if q:
        like = f"%{q}%"
        stmt = stmt.where(
            or_(
                GroupTarget.title.ilike(like),
                GroupTarget.link.ilike(like),
                Campaign.name.ilike(like),
                TelegramAccount.name.ilike(like),
                Message.text.ilike(like),
            )
        )
    jobs = (await db.execute(stmt)).scalars().all()
    if not jobs:
        return []

    campaign_ids = {j.campaign_id for j in jobs}
    account_ids = {j.account_id for j in jobs}
    group_ids = {j.group_id for j in jobs}
    message_ids = {j.message_id for j in jobs}
    campaigns = {
        c.id: c.name
        for c in (await db.execute(select(Campaign).where(Campaign.id.in_(campaign_ids)))).scalars().all()
    }
    accounts = {
        a.id: a.name
        for a in (
            await db.execute(select(TelegramAccount).where(TelegramAccount.id.in_(account_ids)))
        ).scalars().all()
    }
    groups = {
        g.id: g
        for g in (await db.execute(select(GroupTarget).where(GroupTarget.id.in_(group_ids)))).scalars().all()
    }
    messages = {
        m.id: m.text
        for m in (await db.execute(select(Message).where(Message.id.in_(message_ids)))).scalars().all()
    }

    out = []
    for job in jobs:
        group = groups.get(job.group_id)
        preview = (messages.get(job.message_id) or "").strip().replace("\n", " ")
        if len(preview) > 140:
            preview = preview[:137] + "…"
        out.append(
            DeliveryOut(
                id=job.id,
                campaign_id=job.campaign_id,
                campaign_name=campaigns.get(job.campaign_id, "—"),
                account_id=job.account_id,
                account_name=accounts.get(job.account_id, "—"),
                group_id=job.group_id,
                group_title=group.title if group else None,
                group_link=group.link if group else "",
                message_preview=preview,
                status=job.status,
                attempts=job.attempts,
                error=job.error,
                scheduled_at=job.scheduled_at,
                sent_at=job.sent_at,
                created_at=job.created_at,
            )
        )
    return out


@router.post("/retry-failed")
async def retry_all_failed(
    account_id: int | None = None,
    campaign_id: int | None = None,
    db: AsyncSession = Depends(get_db),
    _=Depends(require_csrf),
):
    """Requeue failed deliveries (one per group), skipping groups already queued."""
    stmt = select(SendJob).where(SendJob.status == FAILED)
    if account_id is not None:
        stmt = stmt.where(SendJob.account_id == account_id)
    if campaign_id is not None:
        stmt = stmt.where(SendJob.campaign_id == campaign_id)
    jobs = (await db.execute(stmt)).scalars().all()

    active = {
        (cid, gid)
        for cid, gid in (
            await db.execute(
                select(SendJob.campaign_id, SendJob.group_id).where(SendJob.status.in_(ACTIVE))
            )
        ).all()
    }
    now = datetime.now(timezone.utc)
    retried = 0
    skipped = 0
    for job in jobs:
        key = (job.campaign_id, job.group_id)
        if key in active:
            skipped += 1
            continue
        active.add(key)
        job.status = "pending"
        job.scheduled_at = now
        job.error = None
        job.attempts = 0
        retried += 1
    await db.commit()
    await activity.record(
        "deliveries_retry_failed",
        f"Requeued {retried} failed delivery(ies) ({skipped} already queued)",
        meta={"account_id": account_id, "campaign_id": campaign_id, "retried": retried, "skipped": skipped},
    )
    return {"ok": True, "retried": retried, "skipped": skipped}


@router.post("/{job_id}/retry")
async def retry_delivery(job_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    job = await db.get(SendJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Delivery not found")
    active_exists = (
        await db.execute(
            select(func.count(SendJob.id)).where(
                SendJob.campaign_id == job.campaign_id,
                SendJob.group_id == job.group_id,
                SendJob.status.in_(ACTIVE),
                SendJob.id != job.id,
            )
        )
    ).scalar_one()
    if active_exists:
        raise HTTPException(status_code=409, detail="A delivery for this group is already queued")
    job.status = "pending"
    job.scheduled_at = datetime.now(timezone.utc)
    job.error = None
    job.attempts = 0
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status_code=409, detail="A delivery for this group is already queued")
    await activity.record(
        "delivery_retry",
        "Delivery requeued",
        account_id=job.account_id,
        campaign_id=job.campaign_id,
        group_id=job.group_id,
    )
    return {"ok": True, "id": job_id}
