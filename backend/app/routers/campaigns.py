"""Campaign CRUD and lifecycle control."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from zoneinfo import ZoneInfo

from .. import activity
from ..db import get_db
from ..models import (
    ActivityLog,
    Campaign,
    CampaignMessage,
    CampaignTarget,
    CampaignTemplate,
    GroupTarget,
    Message,
    PendingOperation,
    SendJob,
    TelegramAccount,
)
from ..schemas import (
    BulkCampaignCreate,
    CampaignCreate,
    CampaignOut,
    CampaignTargetOut,
    CampaignTemplateCreate,
    CampaignUpdate,
    TemplateInstantiateRequest,
)
from ..security import require_csrf
from ..telegram.util import display_link, parse_link

router = APIRouter(prefix="/api/campaigns", tags=["campaigns"])


def _tz(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name or "UTC")
    except Exception:
        return ZoneInfo("UTC")


def _day_start(tz_name: str) -> datetime:
    return (
        datetime.now(timezone.utc)
        .astimezone(_tz(tz_name))
        .replace(hour=0, minute=0, second=0, microsecond=0)
        .astimezone(timezone.utc)
    )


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
    day_start = _day_start(campaign.timezone)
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
        "batch_id": campaign.batch_id,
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
        "scheduled_start_at": campaign.scheduled_start_at,
        "max_sends_per_target": campaign.max_sends_per_target,
        "message_count": len(message_ids),
        "group_count": len(targets),
        "message_ids": list(message_ids),
        "group_ids": [t.group_id for t in targets],
        "sent_count": campaign.sent_count,
        "failed_count": campaign.failed_count,
        "sent_today": sent_today,
        "last_run_at": campaign.last_run_at,
        "next_run_at": campaign.next_run_at,
        "completed_at": campaign.completed_at,
        "last_error": campaign.last_error,
        "created_at": campaign.created_at,
    }


async def _serialize_many(db: AsyncSession, campaigns: list[Campaign]) -> list[dict]:
    """Batched serialization for list views (avoids N+1 query fan-out)."""
    if not campaigns:
        return []
    ids = [c.id for c in campaigns]
    account_ids = {c.account_id for c in campaigns}
    accounts = {
        a.id: a.name
        for a in (
            await db.execute(select(TelegramAccount).where(TelegramAccount.id.in_(account_ids)))
        ).scalars().all()
    }
    msg_rows = (
        await db.execute(
            select(CampaignMessage.campaign_id, CampaignMessage.message_id).where(
                CampaignMessage.campaign_id.in_(ids)
            )
        )
    ).all()
    messages: dict[int, list[int]] = {}
    for cid, mid in msg_rows:
        messages.setdefault(cid, []).append(mid)
    tgt_rows = (
        await db.execute(
            select(CampaignTarget.campaign_id, CampaignTarget.group_id).where(
                CampaignTarget.campaign_id.in_(ids)
            )
        )
    ).all()
    targets: dict[int, list[int]] = {}
    for cid, gid in tgt_rows:
        targets.setdefault(cid, []).append(gid)

    day_starts = {c.id: _day_start(c.timezone) for c in campaigns}
    min_start = min(day_starts.values()) if day_starts else datetime.now(timezone.utc)
    sent_rows = (
        await db.execute(
            select(SendJob.campaign_id, SendJob.sent_at).where(
                SendJob.campaign_id.in_(ids),
                SendJob.status == "sent",
                SendJob.sent_at >= min_start,
            )
        )
    ).all()
    sent_today: dict[int, int] = {}
    for cid, sent_at in sent_rows:
        if sent_at and sent_at >= day_starts.get(cid, min_start):
            sent_today[cid] = sent_today.get(cid, 0) + 1

    out = []
    for c in campaigns:
        message_ids = messages.get(c.id, [])
        group_ids = targets.get(c.id, [])
        out.append(
            {
                "id": c.id,
                "account_id": c.account_id,
                "account_name": accounts.get(c.account_id, "—"),
                "batch_id": c.batch_id,
                "name": c.name,
                "status": c.status,
                "min_interval_seconds": c.min_interval_seconds,
                "max_interval_seconds": c.max_interval_seconds,
                "daily_limit": c.daily_limit,
                "operating_hours_start": c.operating_hours_start,
                "operating_hours_end": c.operating_hours_end,
                "timezone": c.timezone,
                "randomize_messages": c.randomize_messages,
                "randomize_order": c.randomize_order,
                "scheduled_start_at": c.scheduled_start_at,
                "max_sends_per_target": c.max_sends_per_target,
                "message_count": len(message_ids),
                "group_count": len(group_ids),
                "message_ids": message_ids,
                "group_ids": group_ids,
                "sent_count": c.sent_count,
                "failed_count": c.failed_count,
                "sent_today": sent_today.get(c.id, 0),
                "last_run_at": c.last_run_at,
                "next_run_at": c.next_run_at,
                "completed_at": c.completed_at,
                "last_error": c.last_error,
                "created_at": c.created_at,
            }
        )
    return out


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
        existing_msgs = {
            row.message_id: row
            for row in (
                await db.execute(select(CampaignMessage).where(CampaignMessage.campaign_id == campaign.id))
            ).scalars().all()
        }
        for mid in message_ids:
            if mid not in existing_msgs:
                db.add(CampaignMessage(campaign_id=campaign.id, message_id=mid))
        for mid, row in existing_msgs.items():
            if mid not in message_ids:
                await db.delete(row)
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


async def _ensure_messages(db: AsyncSession, account_id: int, texts) -> list[int]:
    """Reuse existing messages with identical text, otherwise create them."""
    ids: list[int] = []
    for text in texts:
        existing = (
            await db.execute(
                select(Message).where(Message.account_id == account_id, Message.text == text)
            )
        ).scalar_one_or_none()
        if existing:
            ids.append(existing.id)
        else:
            message = Message(account_id=account_id, text=text)
            db.add(message)
            await db.flush()
            ids.append(message.id)
    return ids


async def _ensure_groups(db: AsyncSession, account_id: int, links) -> list[int]:
    """Reuse existing group targets for a link, otherwise create + queue a check."""
    ids: list[int] = []
    for raw in links:
        parsed = parse_link(raw)
        if parsed.kind == "invalid":
            continue
        normalized = display_link(parsed, raw)
        existing = (
            await db.execute(
                select(GroupTarget).where(
                    GroupTarget.account_id == account_id, GroupTarget.link == normalized
                )
            )
        ).scalar_one_or_none()
        if existing:
            ids.append(existing.id)
            continue
        group = GroupTarget(
            account_id=account_id,
            link=normalized,
            kind="invite" if parsed.kind == "invite" else "unknown",
        )
        db.add(group)
        await db.flush()
        db.add(PendingOperation(account_id=account_id, group_id=group.id, op_type="check_membership"))
        ids.append(group.id)
    return ids


@router.get("", response_model=list[CampaignOut])
async def list_campaigns(
    account_id: int | None = None, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)
):
    stmt = select(Campaign).order_by(Campaign.id.desc())
    if account_id is not None:
        stmt = stmt.where(Campaign.account_id == account_id)
    campaigns = (await db.execute(stmt)).scalars().all()
    return await _serialize_many(db, list(campaigns))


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
        scheduled_start_at=payload.scheduled_start_at,
        max_sends_per_target=payload.max_sends_per_target,
    )
    db.add(campaign)
    await db.flush()
    await _set_relations(db, campaign, payload.message_ids, payload.group_ids)
    await db.commit()
    await db.refresh(campaign)
    await activity.record("campaign_created", f"Campaign '{campaign.name}' created", account_id=account.id, campaign_id=campaign.id)
    return await _serialize(db, campaign)


async def _materialize_bulk(
    db: AsyncSession,
    *,
    name: str,
    accounts,
    messages,
    group_links,
    cfg: dict,
    auto_start: bool,
):
    """Shared bulk materialisation used by global campaigns and templates."""
    batch_id = uuid.uuid4().hex
    now = datetime.now(timezone.utc)
    created = []
    warnings = []
    for account in accounts:
        message_ids = await _ensure_messages(db, account.id, messages)
        group_ids = await _ensure_groups(db, account.id, group_links)
        if not group_ids:
            warnings.append(f"{account.name}: no valid group links")
            continue
        start = auto_start and account.status == "connected"
        if auto_start and not start:
            warnings.append(f"{account.name}: created as draft (account not connected)")
        min_interval = int(cfg.get("min_interval_seconds", 60))
        campaign = Campaign(
            account_id=account.id,
            batch_id=batch_id,
            name=name,
            status="running" if start else "draft",
            min_interval_seconds=min_interval,
            max_interval_seconds=max(int(cfg.get("max_interval_seconds", 180)), min_interval),
            daily_limit=int(cfg.get("daily_limit", 50)),
            operating_hours_start=cfg.get("operating_hours_start", "00:00"),
            operating_hours_end=cfg.get("operating_hours_end", "23:59"),
            timezone=cfg.get("timezone", "UTC"),
            randomize_messages=bool(cfg.get("randomize_messages", True)),
            randomize_order=bool(cfg.get("randomize_order", False)),
            scheduled_start_at=cfg.get("scheduled_start_at"),
            max_sends_per_target=int(cfg.get("max_sends_per_target", 0) or 0),
            started_at=now if start else None,
        )
        db.add(campaign)
        await db.flush()
        for message_id in message_ids:
            db.add(CampaignMessage(campaign_id=campaign.id, message_id=message_id))
        for group_id in group_ids:
            db.add(
                CampaignTarget(
                    campaign_id=campaign.id,
                    group_id=group_id,
                    next_run_at=now if start else None,
                )
            )
        created.append(
            {
                "campaign_id": campaign.id,
                "account_id": account.id,
                "account": account.name,
                "status": campaign.status,
            }
        )
    return batch_id, created, warnings


@router.post("/bulk")
async def bulk_create_campaigns(
    payload: BulkCampaignCreate, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)
):
    """Create one campaign per account from shared messages and group links."""
    stmt = select(TelegramAccount)
    if payload.account_ids:
        stmt = stmt.where(TelegramAccount.id.in_(payload.account_ids))
    accounts = (await db.execute(stmt)).scalars().all()
    if not accounts:
        raise HTTPException(status_code=400, detail="No matching accounts")

    batch_id, created, warnings = await _materialize_bulk(
        db,
        name=payload.name,
        accounts=accounts,
        messages=payload.messages,
        group_links=payload.group_links,
        cfg=payload.model_dump(),
        auto_start=payload.auto_start,
    )
    await db.commit()
    await activity.record(
        "campaigns_bulk_created",
        f"Global campaign '{payload.name}' created for {len(created)} account(s)",
        meta={"batch_id": batch_id, "accounts": len(accounts)},
    )
    return {"batch_id": batch_id, "created": len(created), "campaigns": created, "warnings": warnings}


# ----------------------------------------------------------------- templates
@router.get("/templates")
async def list_templates(db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    rows = (await db.execute(select(CampaignTemplate).order_by(CampaignTemplate.id.desc()))).scalars().all()
    return [
        {"id": t.id, "name": t.name, "description": t.description, "config": t.config, "created_at": t.created_at}
        for t in rows
    ]


@router.post("/templates", status_code=201)
async def create_template(
    payload: CampaignTemplateCreate, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)
):
    template = CampaignTemplate(
        name=payload.name,
        description=payload.description,
        config=payload.model_dump(exclude={"name", "description"}),
    )
    db.add(template)
    await db.commit()
    await db.refresh(template)
    await activity.record("campaign_template_created", f"Template '{template.name}' saved")
    return {
        "id": template.id,
        "name": template.name,
        "description": template.description,
        "config": template.config,
        "created_at": template.created_at,
    }


@router.delete("/templates/{template_id}")
async def delete_template(template_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    template = await db.get(CampaignTemplate, template_id)
    if not template:
        raise HTTPException(status_code=404, detail="Template not found")
    await db.delete(template)
    await db.commit()
    return {"ok": True}


@router.post("/templates/{template_id}/instantiate")
async def instantiate_template(
    template_id: int,
    payload: TemplateInstantiateRequest,
    db: AsyncSession = Depends(get_db),
    _=Depends(require_csrf),
):
    template = await db.get(CampaignTemplate, template_id)
    if not template:
        raise HTTPException(status_code=404, detail="Template not found")
    stmt = select(TelegramAccount)
    if payload.account_ids:
        stmt = stmt.where(TelegramAccount.id.in_(payload.account_ids))
    accounts = (await db.execute(stmt)).scalars().all()
    if not accounts:
        raise HTTPException(status_code=400, detail="No matching accounts")
    cfg = template.config or {}
    batch_id, created, warnings = await _materialize_bulk(
        db,
        name=payload.name or template.name,
        accounts=accounts,
        messages=cfg.get("messages", []),
        group_links=cfg.get("group_links", []),
        cfg=cfg,
        auto_start=payload.auto_start,
    )
    await db.commit()
    await activity.record(
        "campaign_template_instantiated",
        f"Template '{template.name}' used for {len(created)} account(s)",
        meta={"batch_id": batch_id},
    )
    return {"batch_id": batch_id, "created": len(created), "campaigns": created, "warnings": warnings}


@router.get("/batches")
async def list_batches(db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    rows = (
        await db.execute(
            select(Campaign).where(Campaign.batch_id.is_not(None)).order_by(Campaign.id.desc())
        )
    ).scalars().all()
    batches: dict[str, dict] = {}
    for campaign in rows:
        batch = batches.setdefault(
            campaign.batch_id,
            {
                "batch_id": campaign.batch_id,
                "name": campaign.name,
                "total": 0,
                "running": 0,
                "paused": 0,
                "stopped": 0,
                "draft": 0,
            },
        )
        batch["total"] += 1
        if campaign.status in batch:
            batch[campaign.status] += 1
    return list(batches.values())


@router.post("/batch/{batch_id}/{action}")
async def batch_action(
    batch_id: str, action: str, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)
):
    if action not in ("start", "pause", "resume", "stop"):
        raise HTTPException(status_code=400, detail="Invalid action")
    campaigns = (
        await db.execute(select(Campaign).where(Campaign.batch_id == batch_id))
    ).scalars().all()
    if not campaigns:
        raise HTTPException(status_code=404, detail="Batch not found")
    now = datetime.now(timezone.utc)
    for campaign in campaigns:
        if action in ("start", "resume"):
            campaign.status = "running"
            if action == "start":
                campaign.started_at = now
            targets = (
                await db.execute(select(CampaignTarget).where(CampaignTarget.campaign_id == campaign.id))
            ).scalars().all()
            for target in targets:
                if target.next_run_at is None:
                    target.next_run_at = now
        elif action == "pause":
            campaign.status = "paused"
            campaign.paused_at = now
        else:
            campaign.status = "stopped"
            campaign.stopped_at = now
    await db.commit()
    await activity.record(
        "campaign_batch_action",
        f"Global campaign batch {action} ({len(campaigns)} accounts)",
        meta={"batch_id": batch_id, "action": action},
    )
    return {"ok": True, "batch_id": batch_id, "updated": len(campaigns), "action": action}


@router.post("/control/{action}")
async def control_all(action: str, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    """Emergency controls applied to every campaign (start/resume/pause/stop)."""
    if action not in ("start", "resume", "pause", "stop"):
        raise HTTPException(status_code=400, detail="Invalid action")
    campaigns = (await db.execute(select(Campaign))).scalars().all()
    now = datetime.now(timezone.utc)
    updated = 0
    for campaign in campaigns:
        if action in ("start", "resume"):
            if campaign.status == "completed":
                continue
            campaign.status = "running"
            campaign.paused_at = None
            if campaign.started_at is None:
                campaign.started_at = now
            targets = (
                await db.execute(select(CampaignTarget).where(CampaignTarget.campaign_id == campaign.id))
            ).scalars().all()
            for target in targets:
                if target.enabled and target.next_run_at is None:
                    target.next_run_at = now
        elif action == "pause":
            if campaign.status != "running":
                continue
            campaign.status = "paused"
            campaign.paused_at = now
        else:  # stop
            if campaign.status in ("stopped", "completed", "draft"):
                continue
            campaign.status = "stopped"
            campaign.stopped_at = now
        updated += 1
    await db.commit()
    await activity.record(
        "campaign_control_all",
        f"Global control: {action} applied to {updated} campaign(s)",
        meta={"action": action, "updated": updated},
    )
    return {"ok": True, "action": action, "updated": updated}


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
    await activity.record(
        "campaign_updated",
        f"Campaign '{campaign.name}' updated · {campaign.sent_count} delivered, {campaign.failed_count} failed so far",
        account_id=campaign.account_id,
        campaign_id=campaign.id,
    )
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
    await activity.record(
        "campaign_started",
        f"Campaign '{campaign.name}' started · {campaign.sent_count} delivered, {campaign.failed_count} failed so far",
        level="success",
        account_id=account.id,
        campaign_id=campaign.id,
    )
    return await _serialize(db, campaign)


@router.post("/{campaign_id}/pause", response_model=CampaignOut)
async def pause_campaign(campaign_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    campaign = await _campaign(db, campaign_id)
    campaign.status = "paused"
    campaign.paused_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(campaign)
    await activity.record(
        "campaign_paused",
        f"Campaign '{campaign.name}' paused · {campaign.sent_count} delivered, {campaign.failed_count} failed so far",
        account_id=campaign.account_id,
        campaign_id=campaign.id,
    )
    return await _serialize(db, campaign)


@router.post("/{campaign_id}/resume", response_model=CampaignOut)
async def resume_campaign(campaign_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    campaign = await _campaign(db, campaign_id)
    campaign.status = "running"
    campaign.paused_at = None
    await db.commit()
    await db.refresh(campaign)
    await activity.record(
        "campaign_resumed",
        f"Campaign '{campaign.name}' resumed · {campaign.sent_count} delivered, {campaign.failed_count} failed so far",
        account_id=campaign.account_id,
        campaign_id=campaign.id,
    )
    return await _serialize(db, campaign)


@router.post("/{campaign_id}/stop", response_model=CampaignOut)
async def stop_campaign(campaign_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    campaign = await _campaign(db, campaign_id)
    campaign.status = "stopped"
    campaign.stopped_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(campaign)
    await activity.record(
        "campaign_stopped",
        f"Campaign '{campaign.name}' stopped · {campaign.sent_count} delivered, {campaign.failed_count} failed so far",
        account_id=campaign.account_id,
        campaign_id=campaign.id,
    )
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


@router.get("/{campaign_id}/detail")
async def campaign_detail(campaign_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    """Aggregated view used by the campaign detail drawer."""
    campaign = await _campaign(db, campaign_id)
    data = await _serialize(db, campaign)

    message_ids = (
        await db.execute(
            select(CampaignMessage.message_id).where(CampaignMessage.campaign_id == campaign.id)
        )
    ).scalars().all()
    messages = []
    if message_ids:
        rows = (
            await db.execute(select(Message).where(Message.id.in_(message_ids)).order_by(Message.id))
        ).scalars().all()
        messages = [{"id": m.id, "text": m.text, "enabled": m.enabled} for m in rows]

    targets = await campaign_targets(campaign_id, db=db, _=None)  # type: ignore[arg-type]

    logs = (
        await db.execute(
            select(ActivityLog)
            .where(ActivityLog.campaign_id == campaign.id)
            .order_by(ActivityLog.id.desc())
            .limit(25)
        )
    ).scalars().all()

    pending_jobs = (
        await db.execute(
            select(func.count(SendJob.id)).where(
                SendJob.campaign_id == campaign.id,
                SendJob.status.in_(["pending", "sending"]),
            )
        )
    ).scalar_one()
    failed_jobs = (
        await db.execute(
            select(func.count(SendJob.id)).where(
                SendJob.campaign_id == campaign.id, SendJob.status == "failed"
            )
        )
    ).scalar_one()

    return {
        "campaign": data,
        "messages": messages,
        "targets": [t.model_dump() for t in targets],
        "logs": [
            {
                "id": lg.id,
                "created_at": lg.created_at,
                "level": lg.level,
                "event": lg.event,
                "message": lg.message,
            }
            for lg in logs
        ],
        "pending_jobs": pending_jobs,
        "failed_jobs": failed_jobs,
    }


@router.post("/{campaign_id}/retry-failed")
async def retry_failed(campaign_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    """Requeue failed deliveries for a campaign (respecting normal scheduling)."""
    campaign = await _campaign(db, campaign_id)
    jobs = (
        await db.execute(
            select(SendJob).where(SendJob.campaign_id == campaign.id, SendJob.status == "failed")
        )
    ).scalars().all()
    now = datetime.now(timezone.utc)
    for job in jobs:
        job.status = "pending"
        job.scheduled_at = now
        job.error = None
        job.attempts = 0
    targets = (
        await db.execute(select(CampaignTarget).where(CampaignTarget.campaign_id == campaign.id))
    ).scalars().all()
    for target in targets:
        if target.next_run_at is None or target.next_run_at > now:
            target.next_run_at = now
    await db.commit()
    await activity.record(
        "campaign_retry_failed",
        f"Requeued {len(jobs)} failed message(s)",
        account_id=campaign.account_id,
        campaign_id=campaign.id,
    )
    return {"ok": True, "retried": len(jobs)}


@router.post("/{campaign_id}/duplicate", response_model=CampaignOut)
async def duplicate_campaign(campaign_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    source = await _campaign(db, campaign_id)
    message_ids = (
        await db.execute(
            select(CampaignMessage.message_id).where(CampaignMessage.campaign_id == source.id)
        )
    ).scalars().all()
    group_ids = (
        await db.execute(
            select(CampaignTarget.group_id).where(CampaignTarget.campaign_id == source.id)
        )
    ).scalars().all()
    copy = Campaign(
        account_id=source.account_id,
        name=f"{source.name} (copy)"[:160],
        status="draft",
        min_interval_seconds=source.min_interval_seconds,
        max_interval_seconds=source.max_interval_seconds,
        daily_limit=source.daily_limit,
        operating_hours_start=source.operating_hours_start,
        operating_hours_end=source.operating_hours_end,
        timezone=source.timezone,
        randomize_messages=source.randomize_messages,
        randomize_order=source.randomize_order,
        max_sends_per_target=source.max_sends_per_target,
    )
    db.add(copy)
    await db.flush()
    for message_id in message_ids:
        db.add(CampaignMessage(campaign_id=copy.id, message_id=message_id))
    for group_id in group_ids:
        db.add(CampaignTarget(campaign_id=copy.id, group_id=group_id))
    await db.commit()
    await db.refresh(copy)
    await activity.record(
        "campaign_duplicated",
        f"Campaign '{source.name}' duplicated",
        account_id=source.account_id,
        campaign_id=copy.id,
    )
    return await _serialize(db, copy)
