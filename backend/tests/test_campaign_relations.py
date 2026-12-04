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
