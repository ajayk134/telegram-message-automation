"""Group target endpoints (membership, join, per-group stats)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import activity
from ..db import get_db
from ..models import GroupTarget, PendingOperation, TelegramAccount
from ..schemas import GroupCreate, GroupOut, GroupUpdate
from ..security import require_csrf
from ..telegram.util import display_link, parse_link

router = APIRouter(prefix="/api", tags=["groups"])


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
    account = await db.get(TelegramAccount, group.account_id)
    if not account or account.status != "connected":
        raise HTTPException(status_code=400, detail="Connect the account before joining groups")
    db.add(PendingOperation(account_id=group.account_id, group_id=group.id, op_type="join_group"))
    await db.commit()
    return {"ok": True, "message": "Join queued (respecting Telegram limits)"}
