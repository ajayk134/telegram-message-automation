"""Message pool endpoints (per account)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import get_db
from ..models import Message, TelegramAccount
from ..schemas import MessageCreate, MessageOut, MessageUpdate
from ..security import require_csrf

router = APIRouter(prefix="/api", tags=["messages"])


async def _account(db: AsyncSession, account_id: int) -> TelegramAccount:
    account = await db.get(TelegramAccount, account_id)
    if not account:
        raise HTTPException(status_code=404, detail="Account not found")
    return account


@router.get("/accounts/{account_id}/messages", response_model=list[MessageOut])
async def list_messages(account_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    await _account(db, account_id)
    rows = (
        await db.execute(select(Message).where(Message.account_id == account_id).order_by(Message.id))
    ).scalars().all()
    return rows


@router.post("/accounts/{account_id}/messages", response_model=MessageOut, status_code=201)
async def create_message(
    account_id: int, payload: MessageCreate, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)
):
    await _account(db, account_id)
    message = Message(account_id=account_id, text=payload.text, weight=payload.weight, enabled=payload.enabled)
    db.add(message)
    await db.commit()
    await db.refresh(message)
    return message


@router.patch("/messages/{message_id}", response_model=MessageOut)
async def update_message(
    message_id: int, payload: MessageUpdate, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)
):
    message = await db.get(Message, message_id)
    if not message:
        raise HTTPException(status_code=404, detail="Message not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(message, field, value)
    await db.commit()
    await db.refresh(message)
    return message


@router.delete("/messages/{message_id}")
async def delete_message(message_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    message = await db.get(Message, message_id)
    if not message:
        raise HTTPException(status_code=404, detail="Message not found")
    await db.delete(message)
    await db.commit()
    return {"ok": True}
