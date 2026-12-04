"""Campaign CRUD and lifecycle control."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from zoneinfo import ZoneInfo

from .. import activity
from ..db import get_db
from ..models import (
    Campaign,
    CampaignMessage,
    CampaignTarget,
    GroupTarget,
    Message,
    SendJob,
    TelegramAccount,
)
from ..schemas import CampaignCreate, CampaignOut, CampaignTargetOut, CampaignUpdate
from ..security import require_csrf

router = APIRouter(prefix="/api/campaigns", tags=["campaigns"])


def _tz(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name or "UTC")
    except Exception:
        return ZoneInfo("UTC")


async def _campaign(db: AsyncSession, campaign_id: int) -> Campaign:
    campaign = await db.get(Campaign, campaign_id)
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    return campaign


async def _serialize(db: AsyncSession, campaign: Campaign) -> dict:
    account = await db.get(TelegramAccount, campaign.account_id)
    message_ids = (
        await db.execute(
            select(CampaignMessage.message_id).where(CampaignMessage.campaign_id == campaign.id)
        )
    ).scalars().all()
    targets = (
        await db.execute(select(CampaignTarget).where(CampaignTarget.campaign_id == campaign.id))
    ).scalars().all()
    day_start = (
        datetime.now(timezone.utc)
        .astimezone(_tz(campaign.timezone))
        .replace(hour=0, minute=0, second=0, microsecond=0)
        .astimezone(timezone.utc)
    )
    sent_today = (
        await db.execute(
            select(func.count(SendJob.id)).where(
                SendJob.campaign_id == campaign.id,
                SendJob.status == "sent",
                SendJob.sent_at >= day_start,
            )
        )
    ).scalar_one()
    return {
        "id": campaign.id,
        "account_id": campaign.account_id,
        "account_name": account.name if account else "—",
        "name": campaign.name,
        "status": campaign.status,
        "min_interval_seconds": campaign.min_interval_seconds,
        "max_interval_seconds": campaign.max_interval_seconds,
        "daily_limit": campaign.daily_limit,
        "operating_hours_start": campaign.operating_hours_start,
        "operating_hours_end": campaign.operating_hours_end,
        "timezone": campaign.timezone,
        "randomize_messages": campaign.randomize_messages,
        "randomize_order": campaign.randomize_order,
        "message_count": len(message_ids),
        "group_count": len(targets),
        "message_ids": list(message_ids),
        "group_ids": [t.group_id for t in targets],
        "sent_count": campaign.sent_count,
        "failed_count": campaign.failed_count,
        "sent_today": sent_today,
        "last_run_at": campaign.last_run_at,
        "next_run_at": campaign.next_run_at,
        "last_error": campaign.last_error,
        "created_at": campaign.created_at,
    }


async def _validate_relations(db: AsyncSession, account_id: int, message_ids, group_ids) -> None:
    if message_ids:
        owned = (
            await db.execute(
                select(Message.id).where(Message.account_id == account_id, Message.id.in_(message_ids))
            )
        ).scalars().all()
        if set(owned) != set(message_ids):
            raise HTTPException(status_code=400, detail="One or more messages do not belong to this account")
    if group_ids:
        owned = (
            await db.execute(
                select(GroupTarget.id).where(
                    GroupTarget.account_id == account_id, GroupTarget.id.in_(group_ids)
                )
            )
        ).scalars().all()
        if set(owned) != set(group_ids):
            raise HTTPException(status_code=400, detail="One or more groups do not belong to this account")


async def _set_relations(db: AsyncSession, campaign: Campaign, message_ids, group_ids) -> None:
    if message_ids is not None:
        for row in (
            await db.execute(select(CampaignMessage).where(CampaignMessage.campaign_id == campaign.id))
        ).scalars().all():
            await db.delete(row)
        for mid in message_ids:
            db.add(CampaignMessage(campaign_id=campaign.id, message_id=mid))
    if group_ids is not None:
        existing = {
            t.group_id: t
            for t in (
                await db.execute(select(CampaignTarget).where(CampaignTarget.campaign_id == campaign.id))
            ).scalars().all()
        }
        for gid in group_ids:
            if gid not in existing:
                db.add(CampaignTarget(campaign_id=campaign.id, group_id=gid))
        for gid, target in existing.items():
            if gid not in group_ids:
                await db.delete(target)


@router.get("", response_model=list[CampaignOut])
async def list_campaigns(
    account_id: int | None = None, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)
):
    stmt = select(Campaign).order_by(Campaign.id.desc())
    if account_id is not None:
        stmt = stmt.where(Campaign.account_id == account_id)
    campaigns = (await db.execute(stmt)).scalars().all()
    return [await _serialize(db, c) for c in campaigns]


@router.post("", response_model=CampaignOut, status_code=201)
async def create_campaign(payload: CampaignCreate, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    account = await db.get(TelegramAccount, payload.account_id)
    if not account:
        raise HTTPException(status_code=404, detail="Account not found")
    await _validate_relations(db, payload.account_id, payload.message_ids, payload.group_ids)
    campaign = Campaign(
        account_id=payload.account_id,
        name=payload.name,
        status="draft",
        min_interval_seconds=payload.min_interval_seconds,
        max_interval_seconds=max(payload.max_interval_seconds, payload.min_interval_seconds),
        daily_limit=payload.daily_limit,
        operating_hours_start=payload.operating_hours_start,
        operating_hours_end=payload.operating_hours_end,
        timezone=payload.timezone,
        randomize_messages=payload.randomize_messages,
        randomize_order=payload.randomize_order,
    )
    db.add(campaign)
    await db.flush()
    await _set_relations(db, campaign, payload.message_ids, payload.group_ids)
    await db.commit()
    await db.refresh(campaign)
    await activity.record("campaign_created", f"Campaign '{campaign.name}' created", account_id=account.id, campaign_id=campaign.id)
    return await _serialize(db, campaign)


@router.get("/{campaign_id}", response_model=CampaignOut)
async def get_campaign(campaign_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    return await _serialize(db, await _campaign(db, campaign_id))


@router.patch("/{campaign_id}", response_model=CampaignOut)
async def update_campaign(
    campaign_id: int, payload: CampaignUpdate, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)
):
    campaign = await _campaign(db, campaign_id)
    data = payload.model_dump(exclude_unset=True)
    message_ids = data.pop("message_ids", None)
    group_ids = data.pop("group_ids", None)
    for field, value in data.items():
        setattr(campaign, field, value)
    if campaign.max_interval_seconds < campaign.min_interval_seconds:
        campaign.max_interval_seconds = campaign.min_interval_seconds
    await _validate_relations(db, campaign.account_id, message_ids, group_ids)
    await _set_relations(db, campaign, message_ids, group_ids)
    await db.commit()
    await db.refresh(campaign)
    return await _serialize(db, campaign)


@router.delete("/{campaign_id}")
async def delete_campaign(campaign_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    campaign = await _campaign(db, campaign_id)
    await db.delete(campaign)
    await db.commit()
    return {"ok": True}


@router.post("/{campaign_id}/start", response_model=CampaignOut)
async def start_campaign(campaign_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    campaign = await _campaign(db, campaign_id)
    message_count = (
        await db.execute(
            select(func.count(CampaignMessage.id)).where(CampaignMessage.campaign_id == campaign.id)
        )
    ).scalar_one()
    target_rows = (
        await db.execute(select(CampaignTarget).where(CampaignTarget.campaign_id == campaign.id))
    ).scalars().all()
    if not message_count:
        raise HTTPException(status_code=400, detail="Add at least one message before starting")
    if not target_rows:
        raise HTTPException(status_code=400, detail="Add at least one group before starting")
    account = await db.get(TelegramAccount, campaign.account_id)
    if not account or account.status != "connected":
        raise HTTPException(status_code=400, detail="Connect the Telegram account before starting")
    from datetime import datetime, timezone

    now = datetime.now(timezone.utc)
    campaign.status = "running"
    campaign.started_at = now
    campaign.stopped_at = None
    campaign.paused_at = None
    campaign.last_error = None
    for target in target_rows:
        if target.next_run_at is None:
            target.next_run_at = now
    await db.commit()
    await db.refresh(campaign)
    await activity.record("campaign_started", f"Campaign '{campaign.name}' started", level="success", account_id=account.id, campaign_id=campaign.id)
    return await _serialize(db, campaign)


@router.post("/{campaign_id}/pause", response_model=CampaignOut)
async def pause_campaign(campaign_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    campaign = await _campaign(db, campaign_id)
    campaign.status = "paused"
    campaign.paused_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(campaign)
    await activity.record("campaign_paused", f"Campaign '{campaign.name}' paused", account_id=campaign.account_id, campaign_id=campaign.id)
    return await _serialize(db, campaign)


@router.post("/{campaign_id}/resume", response_model=CampaignOut)
async def resume_campaign(campaign_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    campaign = await _campaign(db, campaign_id)
    campaign.status = "running"
    campaign.paused_at = None
    await db.commit()
    await db.refresh(campaign)
    await activity.record("campaign_resumed", f"Campaign '{campaign.name}' resumed", account_id=campaign.account_id, campaign_id=campaign.id)
    return await _serialize(db, campaign)


@router.post("/{campaign_id}/stop", response_model=CampaignOut)
async def stop_campaign(campaign_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    campaign = await _campaign(db, campaign_id)
    campaign.status = "stopped"
    campaign.stopped_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(campaign)
    await activity.record("campaign_stopped", f"Campaign '{campaign.name}' stopped", account_id=campaign.account_id, campaign_id=campaign.id)
    return await _serialize(db, campaign)


@router.get("/{campaign_id}/targets", response_model=list[CampaignTargetOut])
async def campaign_targets(campaign_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    campaign = await _campaign(db, campaign_id)
    rows = (
        await db.execute(select(CampaignTarget).where(CampaignTarget.campaign_id == campaign.id))
    ).scalars().all()
    out = []
    for t in rows:
        group = await db.get(GroupTarget, t.group_id)
        out.append(
            CampaignTargetOut(
                group_id=t.group_id,
                title=group.title if group else None,
                link=group.link if group else "",
                membership=group.membership if group else "unknown",
                enabled=t.enabled,
                sent_count=t.sent_count,
                failed_count=t.failed_count,
                last_sent_at=t.last_sent_at,
                next_run_at=t.next_run_at,
                last_error=t.last_error,
            )
        )
    return out
