"""Activity-log retention: configurable policy + manual/automatic purge.

Skipped automatically when the test database is not configured/reachable.
"""
from __future__ import annotations

import asyncio
import os
from datetime import datetime, timedelta, timezone

import pytest

os.environ.setdefault("SESSIONS_DIR", "/tmp/tgc-test-sessions")

pytestmark = pytest.mark.skipif(
    not os.environ.get("TG_TEST_DATABASE"),
    reason="set TG_TEST_DATABASE=1 with DATABASE_URL pointing at a test database",
)


def test_retention_policy_and_purge():
    asyncio.run(_run())


async def _run() -> None:
    from sqlalchemy import delete, func, select

    from app.db import SessionLocal, engine, init_db
    from app.models import ActivityLog, AppSetting
    from app.services import cleanup

    await init_db()
    now = datetime.now(timezone.utc)
    tag = "retention-test"
    async with SessionLocal() as db:
        # Start from a clean slate for this key, then seed mixed-age rows.
        await db.execute(delete(AppSetting).where(AppSetting.key == cleanup.RETENTION_KEY))
        await db.execute(delete(ActivityLog).where(ActivityLog.event == tag))
        db.add_all(
            [
                ActivityLog(event=tag, message="40 days old", created_at=now - timedelta(days=40)),
                ActivityLog(event=tag, message="8 days old", created_at=now - timedelta(days=8)),
                ActivityLog(event=tag, message="fresh", created_at=now - timedelta(hours=1)),
            ]
        )
        await db.commit()

        # No stored policy yet -> falls back to the config default.
        assert await cleanup.get_retention_days(db) >= 0

        # Admin sets a 30-day window; the value round-trips through AppSetting.
        await cleanup.set_retention_days(db, 30)
        assert await cleanup.get_retention_days(db) == 30

        stats = await cleanup.activity_stats(db)
        assert stats["count"] >= 3

        # Auto sweep with the 30-day window keeps the fresh/8-day rows.
        removed = await cleanup.purge_activity_logs(db, 30)
        assert removed >= 1
        remaining = (
            await db.execute(select(ActivityLog.message).where(ActivityLog.event == tag))
        ).scalars().all()
        assert "40 days old" not in remaining
        assert "fresh" in remaining

        # 0 means "keep forever": retention reads back as 0.
        await cleanup.set_retention_days(db, 0)
        assert await cleanup.get_retention_days(db) == 0

        # Manual clear-everything.
        total = await cleanup.purge_activity_logs(db, None)
        assert total >= len(remaining)
        left = (await db.execute(select(func.count(ActivityLog.id)))).scalar_one()
        assert left == 0

        # Tidy up the stored policy so the test is re-runnable.
        await db.execute(delete(AppSetting).where(AppSetting.key == cleanup.RETENTION_KEY))
        await db.execute(delete(ActivityLog).where(ActivityLog.event == tag))
        await db.commit()

    # Drop pooled asyncpg connections bound to this loop before the next
    # asyncio.run test (same pattern as the other DB tests).
    await engine.dispose()
