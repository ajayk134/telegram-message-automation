"""FastAPI application entrypoint."""
from __future__ import annotations

import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select

from .config import settings
from .db import SessionLocal, init_db
from .logging_conf import configure_logging
from .models import AdminUser
from .routers import accounts, analytics, auth, campaigns, deliveries, groups, logs, messages, settings as settings_router
from .security import hash_password, verify_password
from .services.scheduler import scheduler
from .telegram.manager import manager

configure_logging()
logger = logging.getLogger("tgc.main")

FRONTEND_DIST = os.environ.get(
    "FRONTEND_DIST", os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "frontend", "dist")
)


async def _seed_admin() -> None:
    async with SessionLocal() as db:
        result = await db.execute(select(AdminUser).where(AdminUser.username == settings.admin_username))
        admin = result.scalar_one_or_none()
        if admin is None:
            admin = AdminUser(
                username=settings.admin_username, password_hash=hash_password(settings.admin_password)
            )
            db.add(admin)
            await db.commit()
            logger.info("seeded admin user %s", settings.admin_username)
        elif not verify_password(settings.admin_password, admin.password_hash):
            admin.password_hash = hash_password(settings.admin_password)
            await db.commit()
            logger.info("rotated admin password for %s", settings.admin_username)


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    await _seed_admin()
    await manager.start_all()
    scheduler.start()
    logger.info("application started (env=%s)", settings.app_env)
    try:
        yield
    finally:
        await scheduler.stop()
        await manager.shutdown()
        logger.info("application stopped")


app = FastAPI(title="Telegram Campaign Manager", version="1.0.0", docs_url=None, redoc_url=None, lifespan=lifespan)

if settings.cors_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"
    if settings.cookie_secure:
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


@app.get("/api/health")
async def health():
    return {"status": "ok", "env": settings.app_env}


app.include_router(auth.router)
app.include_router(accounts.router)
app.include_router(messages.router)
app.include_router(groups.router)
app.include_router(campaigns.router)
app.include_router(deliveries.router)
app.include_router(analytics.router)
app.include_router(logs.router)
app.include_router(settings_router.router)

if os.path.isdir(FRONTEND_DIST):
    assets_dir = os.path.join(FRONTEND_DIST, "assets")
    if os.path.isdir(assets_dir):
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}")
    async def spa(full_path: str):
        if full_path.startswith("api/"):
            return JSONResponse(status_code=404, content={"detail": "Not found"})
        candidate = os.path.join(FRONTEND_DIST, full_path)
        if full_path and os.path.isfile(candidate):
            return FileResponse(candidate)
        return FileResponse(os.path.join(FRONTEND_DIST, "index.html"))
