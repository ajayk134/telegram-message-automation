"""Authentication endpoints (single admin)."""
from __future__ import annotations

import time
from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings
from ..db import get_db
from ..models import AdminUser
from ..schemas import AdminOut, LoginRequest, MeResponse
from ..security import (
    create_session,
    get_current_session,
    revoke_session,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])

_attempts: dict[str, list[float]] = defaultdict(list)
_MAX_ATTEMPTS = 8
_WINDOW = 300.0


def _rate_limit(key: str) -> None:
    now = time.time()
    history = [t for t in _attempts[key] if now - t < _WINDOW]
    _attempts[key] = history
    if len(history) >= _MAX_ATTEMPTS:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many attempts. Try later.")


def _record_failure(key: str) -> None:
    _attempts[key].append(time.time())


@router.post("/login", response_model=MeResponse)
async def login(payload: LoginRequest, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    key = (request.client.host if request.client else "unknown") + ":" + payload.username
    _rate_limit(key)
    result = await db.execute(select(AdminUser).where(AdminUser.username == payload.username))
    admin = result.scalar_one_or_none()
    if not admin or not verify_password(payload.password, admin.password_hash):
        _record_failure(key)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

    token, session = await create_session(db, admin, request)
    response.set_cookie(
        key=settings.cookie_name,
        value=token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        max_age=settings.session_ttl_hours * 3600,
        path="/",
    )
    return MeResponse(admin=AdminOut(id=admin.id, username=admin.username), csrf_token=session.csrf_token)


@router.post("/logout")
async def logout(request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    token = request.cookies.get(settings.cookie_name)
    if token:
        await revoke_session(db, token)
    response.delete_cookie(settings.cookie_name, path="/")
    return {"ok": True}


@router.get("/me", response_model=MeResponse)
async def me(session=Depends(get_current_session), db: AsyncSession = Depends(get_db)):
    admin = await db.get(AdminUser, session.admin_id)
    if not admin:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")
    return MeResponse(admin=AdminOut(id=admin.id, username=admin.username), csrf_token=session.csrf_token)
