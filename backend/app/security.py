"""Password hashing, session tokens and request authentication helpers."""
from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

import bcrypt
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .config import settings
from .db import get_db
from .models import AdminUser, AuthSession


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt(rounds=12)).decode("ascii")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("ascii"))
    except ValueError:
        return False


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def new_token() -> str:
    return secrets.token_urlsafe(40)


def new_csrf() -> str:
    return secrets.token_urlsafe(32)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


async def create_session(
    db: AsyncSession, admin: AdminUser, request: Request
) -> tuple[str, AuthSession]:
    token = new_token()
    session = AuthSession(
        token_hash=_hash_token(token),
        csrf_token=new_csrf(),
        admin_id=admin.id,
        expires_at=utcnow() + timedelta(hours=settings.session_ttl_hours),
        user_agent=(request.headers.get("user-agent") or "")[:255],
        ip_address=(request.client.host if request.client else None),
    )
    db.add(session)
    await db.commit()
    await db.refresh(session)
    return token, session


async def revoke_session(db: AsyncSession, token: str) -> None:
    result = await db.execute(select(AuthSession).where(AuthSession.token_hash == _hash_token(token)))
    session = result.scalar_one_or_none()
    if session:
        session.revoked = True
        await db.commit()


async def get_current_session(request: Request, db: AsyncSession = Depends(get_db)) -> AuthSession:
    token = request.cookies.get(settings.cookie_name)
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")
    result = await db.execute(select(AuthSession).where(AuthSession.token_hash == _hash_token(token)))
    session = result.scalar_one_or_none()
    if not session or session.revoked:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session invalid")
    if session.expires_at.replace(tzinfo=timezone.utc) < utcnow():
        session.revoked = True
        await db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired")
    session.last_seen_at = utcnow()
    await db.commit()
    return session


async def require_csrf(request: Request, session: AuthSession = Depends(get_current_session)) -> AuthSession:
    """CSRF double-submit check for unsafe HTTP methods."""
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return session
    header = request.headers.get("x-csrf-token") or request.headers.get("X-CSRF-Token")
    if not header or not hmac.compare_digest(header, session.csrf_token):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid CSRF token")
    return session
