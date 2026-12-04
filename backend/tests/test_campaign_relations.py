"""Regression tests for campaign relation updates.

Editing a campaign re-sends the full relation set. The update path must be
idempotent: re-sending the same message/group ids must not violate the
``uq_campaign_message`` / ``uq_campaign_target`` unique constraints.

Skipped automatically when the test database is not configured/reachable.
"""
from __future__ import annotations

import asyncio
import os

import pytest
from sqlalchemy import select

os.environ.setdefault("SESSIONS_DIR", "/tmp/tgc-test-sessions")

pytestmark = pytest.mark.skipif(
    not os.environ.get("TG_TEST_DATABASE"),
    reason="set TG_TEST_DATABASE=1 with DATABASE_URL pointing at a test database",
)


def test_set_relations_is_idempotent():
    asyncio.run(_run())


async def _run() -> None:
    from app.crypto import encrypt
    from app.db import SessionLocal, engine, init_db
    from app.models import Campaign, CampaignMessage, GroupTarget, Message, TelegramAccount
    from app.routers.campaigns import _set_relations

    try:
        await init_db()
        async with SessionLocal() as db:
            account = TelegramAccount(
                name="relations-test",
                phone="+10000000000",
                api_id=1,
                api_hash_enc=encrypt("0" * 32),
                session_path="/tmp/tgc-test-sessions/relations-test",
            )
            db.add(account)
            await db.flush()
            message = Message(account_id=account.id, text="hello")
            group = GroupTarget(account_id=account.id, link="@example")
            campaign = Campaign(account_id=account.id, name="relations-test")
            db.add_all([message, group, campaign])
            await db.flush()

            # Initial create.
            await _set_relations(db, campaign, [message.id], [group.id])
            await db.commit()

            # A PATCH that re-sends the same ids must not raise or duplicate rows.
            await _set_relations(db, campaign, [message.id], [group.id])
            await db.commit()

            messages = (
                await db.execute(
                    select(CampaignMessage).where(CampaignMessage.campaign_id == campaign.id)
                )
            ).scalars().all()
            assert [row.message_id for row in messages] == [message.id]

            # Removing relations works and is repeatable.
            await _set_relations(db, campaign, [], [])
            await db.commit()
            await _set_relations(db, campaign, [], [])
            await db.commit()
            messages = (
                await db.execute(
                    select(CampaignMessage).where(CampaignMessage.campaign_id == campaign.id)
                )
            ).scalars().all()
            assert messages == []

            await db.delete(campaign)
            await db.delete(account)
            await db.commit()
    finally:
        # Release pooled connections bound to this test's event loop.
        await engine.dispose()


def test_lifecycle_actions_keep_delivery_counters():
    """Pause, resume, start and edit must never reset previously logged counts."""
    asyncio.run(_run_counters())


async def _run_counters() -> None:
    from app.crypto import encrypt
    from app.db import SessionLocal, engine, init_db
    from app.models import ActivityLog, Campaign, GroupTarget, Message, TelegramAccount
    from app.routers.campaigns import (
        pause_campaign,
        resume_campaign,
        start_campaign,
        update_campaign,
    )
    from app.schemas import CampaignUpdate
    from sqlalchemy import delete, select

    await init_db()
    async with SessionLocal() as db:
        account = TelegramAccount(
            name="counters-test",
            phone="+10000000001",
            api_id=1,
            api_hash_enc=encrypt("0" * 32),
            session_path="/tmp/tgc-test-sessions/counters-test",
            status="connected",
        )
        db.add(account)
        await db.flush()
        message = Message(account_id=account.id, text="counter message")
        group = GroupTarget(account_id=account.id, link="@counter-example")
        campaign = Campaign(
            account_id=account.id,
            name="counters-test",
            status="paused",
            sent_count=7,
            failed_count=2,
        )
        db.add_all([message, group, campaign])
        await db.flush()
        from app.routers.campaigns import _set_relations

        await _set_relations(db, campaign, [message.id], [group.id])
        await db.commit()

        paused = await pause_campaign(campaign.id, db=db, _=None)
        assert (paused["sent_count"], paused["failed_count"]) == (7, 2)

        resumed = await resume_campaign(campaign.id, db=db, _=None)
        assert (resumed["sent_count"], resumed["failed_count"]) == (7, 2)

        edited = await update_campaign(
            campaign.id, CampaignUpdate(name="counters-test edited"), db=db, _=None
        )
        assert (edited["sent_count"], edited["failed_count"]) == (7, 2)

        started = await start_campaign(campaign.id, db=db, _=None)
        assert (started["sent_count"], started["failed_count"]) == (7, 2)

        logs = (
            await db.execute(
                select(ActivityLog.message).where(ActivityLog.campaign_id == campaign.id)
            )
        ).scalars().all()
        assert any("7 delivered, 2 failed" in text for text in logs)

        await db.execute(delete(ActivityLog).where(ActivityLog.campaign_id == campaign.id))
        await db.delete(campaign)
        await db.delete(account)
        await db.commit()
    # Drop pooled asyncpg connections bound to this loop before the next asyncio.run test.
    await engine.dispose()
