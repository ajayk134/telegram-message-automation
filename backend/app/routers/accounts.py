"""Telegram account management endpoints."""
from __future__ import annotations

import os
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import activity
from ..config import settings
from ..crypto import encrypt
from ..db import get_db
from ..models import TelegramAccount
from ..schemas import (
    AccountCreate,
    AccountOut,
    AccountUpdate,
    CodeVerifyRequest,
    PasswordVerifyRequest,
    SendCodeRequest,
)
from ..security import require_csrf
from ..serializers import account_out
from ..telegram.manager import manager

router = APIRouter(prefix="/api/accounts", tags=["accounts"])


async def _get_account(db: AsyncSession, account_id: int) -> TelegramAccount:
    account = await db.get(TelegramAccount, account_id)
    if not account:
        raise HTTPException(status_code=404, detail="Account not found")
    return account


@router.get("", response_model=list[AccountOut])
async def list_accounts(db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    rows = (await db.execute(select(TelegramAccount).order_by(TelegramAccount.id))).scalars().all()
    return [account_out(a) for a in rows]


@router.post("", response_model=AccountOut, status_code=201)
async def create_account(
    payload: AccountCreate, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)
):
    api_id = payload.api_id or settings.default_telegram_api_id
    api_hash = payload.api_hash or settings.default_telegram_api_hash
    if not api_id or not api_hash:
        raise HTTPException(
            status_code=400,
            detail="API ID and API hash are required (no server default configured).",
        )
    account = TelegramAccount(
        name=payload.name,
        phone=payload.phone,
        api_id=api_id,
        api_hash_enc=encrypt(api_hash),
        session_path="",
        status="new",
        enabled=payload.enabled,
    )
    db.add(account)
    await db.flush()
    account.session_path = os.path.join(settings.sessions_dir, f"account_{account.id}_{uuid.uuid4().hex[:8]}")
    await db.commit()
    await db.refresh(account)
    await activity.record("account_created", "Telegram account added", account_id=account.id)
    return account_out(account)


@router.get("/{account_id}", response_model=AccountOut)
async def get_account(account_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    return account_out(await _get_account(db, account_id))


@router.patch("/{account_id}", response_model=AccountOut)
async def update_account(
    account_id: int, payload: AccountUpdate, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)
):
    account = await _get_account(db, account_id)
    data = payload.model_dump(exclude_unset=True)
    for field, value in data.items():
        setattr(account, field, value)
    await db.commit()
    await db.refresh(account)
    return account_out(account)


@router.delete("/{account_id}", status_code=200)
async def delete_account(account_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    account = await _get_account(db, account_id)
    await manager.disconnect_account(account_id)
    session_file = account.session_path + ".session" if account.session_path else None
    login_file = os.path.join(settings.sessions_dir, f"login_{account.id}.session")
    await db.delete(account)
    await db.commit()
    for path in (session_file, login_file, login_file + "-journal"):
        if path and os.path.exists(path):
            try:
                os.remove(path)
            except OSError:
                pass
    await activity.record("account_deleted", "Telegram account removed")
    return {"ok": True}


@router.post("/{account_id}/send_code")
async def send_code(
    account_id: int,
    payload: SendCodeRequest | None = None,
    db: AsyncSession = Depends(get_db),
    _=Depends(require_csrf),
):
    await _get_account(db, account_id)
    force_sms = bool(payload.force_sms) if payload else False
    ok, message, retry_after, channel = await manager.send_code(account_id, force_sms=force_sms)
    return {"ok": ok, "message": message, "retry_after": retry_after, "channel": channel}


@router.post("/{account_id}/verify_code")
async def verify_code(
    account_id: int, payload: CodeVerifyRequest, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)
):
    await _get_account(db, account_id)
    ok, message, password_required = await manager.verify_code(account_id, payload.code)
    return {"ok": ok, "message": message, "password_required": password_required}


@router.post("/{account_id}/verify_password")
async def verify_password(
    account_id: int, payload: PasswordVerifyRequest, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)
):
    await _get_account(db, account_id)
    ok, message = await manager.verify_password(account_id, payload.password)
    return {"ok": ok, "message": message}


@router.post("/{account_id}/connect")
async def connect_account(account_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    await _get_account(db, account_id)
    ok, message = await manager.connect_account(account_id)
    if not ok:
        raise HTTPException(status_code=400, detail=message)
    await manager.start_worker(account_id)
    return {"ok": True, "message": message}


@router.post("/{account_id}/disconnect")
async def disconnect_account(account_id: int, db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    await _get_account(db, account_id)
    await manager.disconnect_account(account_id)
    return {"ok": True}


@router.post("/reconnect-all")
async def reconnect_all(db: AsyncSession = Depends(get_db), _=Depends(require_csrf)):
    """Attempt to restore every enabled account that is offline or errored."""
    rows = (
        await db.execute(
            select(TelegramAccount).where(
                TelegramAccount.enabled.is_(True),
                TelegramAccount.status.in_(("disconnected", "error")),
            )
        )
    ).scalars().all()
    attempted = 0
    connected = 0
    failed: list[str] = []
    for account in rows:
        attempted += 1
        ok, _message = await manager.connect_account(account.id)
        if ok:
            await manager.start_worker(account.id)
            connected += 1
        else:
            failed.append(account.name)
    await activity.record(
        "accounts_reconnect_all",
        f"Reconnect all: {connected}/{attempted} account(s) restored",
        meta={"attempted": attempted, "connected": connected, "failed": failed},
    )
    return {"attempted": attempted, "connected": connected, "failed": failed}
