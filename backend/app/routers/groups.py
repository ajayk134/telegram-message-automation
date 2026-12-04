"""Group target endpoints (membership, join, per-group stats)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import activity
from ..config import settings
from ..db import get_db
from ..models import GroupTarget, PendingOperation, TelegramAccount
from ..schemas import BulkGroupCreate, GroupCreate, GroupOut, GroupUpdate
from ..security import require_csrf
from ..telegram.util import display_link, parse_link

router = APIRouter(prefix="/api", tags=["groups"])


def _aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def next_join_time(
    now: datetime,
    last_pending: datetime | None,
    last_requested: datetime | None,
    interval_seconds: int,
) -> datetime:
    """Space joins so they never burst (Telegram rate-limit safety).

    A new join is scheduled at least ``interval_seconds`` after the latest of:
    the newest queued join, the most recent completed join request, and now.
    """
    now = _aware(now) or datetime.now(timezone.utc)
    interval = timedelta(seconds=max(1, interval_seconds))
    candidates = [now]
    pending = _aware(last_pending)
    requested = _aware(last_requested)
    if pending:
        candidates.append(pending + interval)
    if requested:
        candidates.append(requested + interval)
    return max(candidates)


async def _account(db: AsyncSession, account_id: int) -> TelegramAccount:
    account = await db.get(TelegramAccount, account_id)
    if not account:
        raise HTTPException(status_code=404, detail="Account not found")
    return account


async def _group(db: AsyncSession, group_id: int) -> GroupTarget:
    group = await db.get(GroupTarget, group_id)
    if not group:
        raise HTTPException(status_code=404, detail="Group not found")
    return group


@router.get("/accounts/{account_id}/groups", response_model=list[GroupOut])
async def list_groups(account_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    await _account(db, account_id)
    rows = (
        await db.execute(select(GroupTarget).where(GroupTarget.account_id == account_id).order_by(GroupTarget.id))
    ).scalars().all()
    return rows


@router.post("/accounts/{account_id}/groups", response_model=GroupOut, status_code=201)
async def create_group(
    account_id: int, payload: GroupCreate, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)
):
    await _account(db, account_id)
    parsed = parse_link(payload.link)
    if parsed.kind == "invalid":
        raise HTTPException(status_code=400, detail="Unrecognised group link")
    normalized = display_link(parsed, payload.link.strip())
    existing = (
        await db.execute(
            select(GroupTarget).where(GroupTarget.account_id == account_id, GroupTarget.link == normalized)
        )
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail="Group already added for this account")
    group = GroupTarget(
        account_id=account_id,
        link=normalized,
        join_authorized=payload.join_authorized,
        kind="invite" if parsed.kind == "invite" else "unknown",
    )
    db.add(group)
    await db.commit()
    await db.refresh(group)
    db.add(PendingOperation(account_id=account_id, group_id=group.id, op_type="check_membership"))
    await db.commit()
    await activity.record("group_added", f"Group added: {normalized}", account_id=account_id, group_id=group.id)
    return group


@router.post("/groups/bulk")
async def bulk_create_groups(
    payload: BulkGroupCreate, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)
):
    """Add one or more group links to all accounts, or to a selected subset."""
    raw_links = list(payload.links)
    if payload.link:
        raw_links.append(payload.link)
    if not raw_links:
        raise HTTPException(status_code=400, detail="Provide at least one group link")

    normalized_links: list[tuple[str, object]] = []
    invalid: list[str] = []
    seen: set[str] = set()
    for raw in raw_links:
        parsed = parse_link(raw)
        if parsed.kind == "invalid":
            invalid.append(raw)
            continue
        normalized = display_link(parsed, raw.strip())
        if normalized in seen:
            continue
        seen.add(normalized)
        normalized_links.append((normalized, parsed))
    if not normalized_links:
        raise HTTPException(status_code=400, detail="No valid group links provided")

    stmt = select(TelegramAccount)
    if payload.account_ids:
        stmt = stmt.where(TelegramAccount.id.in_(payload.account_ids))
    accounts = (await db.execute(stmt)).scalars().all()
    if not accounts:
        raise HTTPException(status_code=400, detail="No matching accounts")

    created = 0
    skipped = 0
    details = []
    for account in accounts:
        for normalized, parsed in normalized_links:
            existing = (
                await db.execute(
                    select(GroupTarget).where(
                        GroupTarget.account_id == account.id, GroupTarget.link == normalized
                    )
                )
            ).scalar_one_or_none()
            if existing:
                skipped += 1
                details.append(
                    {
                        "account_id": account.id,
                        "account": account.name,
                        "link": normalized,
                        "group_id": existing.id,
                        "status": "exists",
                    }
                )
                continue
            group = GroupTarget(
                account_id=account.id,
                link=normalized,
                join_authorized=payload.join_authorized,
                kind="invite" if parsed.kind == "invite" else "unknown",
            )
            db.add(group)
            await db.flush()
            db.add(PendingOperation(account_id=account.id, group_id=group.id, op_type="check_membership"))
            created += 1
            details.append(
                {
                    "account_id": account.id,
                    "account": account.name,
                    "link": normalized,
                    "group_id": group.id,
                    "status": "added",
                }
            )
    await db.commit()
    await activity.record(
        "groups_bulk_added",
        f"{len(normalized_links)} group link(s) added to {len(accounts)} account(s)",
        meta={"created": created, "skipped": skipped, "links": len(normalized_links)},
    )
    return {
        "created": created,
        "skipped": skipped,
        "accounts": len(accounts),
        "links": len(normalized_links),
        "invalid": invalid,
        "details": details,
    }


@router.patch("/groups/{group_id}", response_model=GroupOut)
async def update_group(
    group_id: int, payload: GroupUpdate, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)
):
    group = await _group(db, group_id)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(group, field, value)
    await db.commit()
    await db.refresh(group)
    return group


@router.delete("/groups/{group_id}")
async def delete_group(group_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    group = await _group(db, group_id)
    await db.delete(group)
    await db.commit()
    return {"ok": True}


@router.post("/groups/{group_id}/check")
async def check_group(group_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    group = await _group(db, group_id)
    db.add(PendingOperation(account_id=group.account_id, group_id=group.id, op_type="check_membership"))
    await db.commit()
    return {"ok": True, "message": "Membership check queued"}


@router.post("/groups/{group_id}/join")
async def join_group(group_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    group = await _group(db, group_id)
    if not group.join_authorized:
        raise HTTPException(
            status_code=400,
            detail="Joining is not authorised for this group. Enable 'authorize join' first.",
        )
    if group.membership in ("member", "joined"):
        return {"ok": True, "message": "Already a member", "queued": False}

    # Serialise queueing per account so concurrent clicks cannot bunch up.
    account = (
        await db.execute(
            select(TelegramAccount)
            .where(TelegramAccount.id == group.account_id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if not account or account.status != "connected":
        raise HTTPException(status_code=400, detail="Connect the account before joining groups")

    # Idempotent: never queue a second join for a group already in flight.
    existing = (
        await db.execute(
            select(PendingOperation).where(
                PendingOperation.account_id == group.account_id,
                PendingOperation.group_id == group.id,
                PendingOperation.op_type == "join_group",
                PendingOperation.status.in_(("pending", "running")),
            )
        )
    ).scalars().first()
    if existing:
        run_at = existing.run_after.isoformat() if existing.run_after else None
        await db.rollback()
        return {"ok": True, "message": "Join already queued", "queued": False, "run_after": run_at}

    now = datetime.now(timezone.utc)
    last_pending = (
        await db.execute(
            select(func.max(PendingOperation.run_after)).where(
                PendingOperation.account_id == group.account_id,
                PendingOperation.op_type == "join_group",
                PendingOperation.status.in_(("pending", "running")),
            )
        )
    ).scalar_one_or_none()
    last_requested = (
        await db.execute(
            select(func.max(GroupTarget.join_requested_at)).where(
                GroupTarget.account_id == group.account_id
            )
        )
    ).scalar_one_or_none()

    run_after = next_join_time(now, last_pending, last_requested, settings.join_interval_seconds)
    db.add(
        PendingOperation(
            account_id=group.account_id,
            group_id=group.id,
            op_type="join_group",
            run_after=run_after,
        )
    )
    await db.commit()
    return {
        "ok": True,
        "message": "Join queued (paced to respect Telegram limits)",
        "queued": True,
        "run_after": run_after.isoformat(),
    }
