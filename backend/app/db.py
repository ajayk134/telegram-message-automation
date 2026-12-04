"""Async database engine, session factory and base model."""
from __future__ import annotations

from typing import AsyncGenerator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy import text

from .config import settings

engine = create_async_engine(
    settings.database_url,
    echo=False,
    pool_pre_ping=True,
    pool_size=10,
    max_overflow=20,
)

SessionLocal = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with SessionLocal() as session:
        yield session


async def init_db() -> None:
    """Create tables and required indexes (idempotent), and drop legacy columns."""
    from . import models  # noqa: F401  (register metadata)

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        # Scheduling config moved to Campaign; remove the old per-account columns.
        for column in _LEGACY_ACCOUNT_COLUMNS:
            await conn.execute(text(f'ALTER TABLE telegram_accounts DROP COLUMN IF EXISTS "{column}"'))
        # Global campaign batches (idempotent add for existing databases).
        await conn.execute(text("ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS batch_id VARCHAR(64)"))
        await conn.execute(text("CREATE INDEX IF NOT EXISTS ix_campaigns_batch_id ON campaigns (batch_id)"))
        # Automation fields: deferred start, finite sends, completion marker.
        await conn.execute(
            text("ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS scheduled_start_at TIMESTAMPTZ")
        )
        await conn.execute(
            text("ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS max_sends_per_target INTEGER DEFAULT 0")
        )
        await conn.execute(
            text("ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ")
        )
        # Delivery monitoring: fast lookup of recent jobs by status/time.
        await conn.execute(
            text("CREATE INDEX IF NOT EXISTS ix_send_jobs_created_at ON send_jobs (created_at DESC)")
        )


_LEGACY_ACCOUNT_COLUMNS = (
    "timezone",
    "min_interval_seconds",
    "max_interval_seconds",
    "daily_limit",
    "operating_hours_start",
    "operating_hours_end",
    "randomize_order",
)
