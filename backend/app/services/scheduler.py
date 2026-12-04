"""Persistent campaign scheduler.

Every tick it reads campaign/target state from PostgreSQL, enforces operating
hours and daily limits, and enqueues persistent ``SendJob`` rows. Duplicate
sends are prevented by a partial unique index on active jobs, so a crash or a
double tick can never enqueue the same group twice.
"""
from __future__ import annotations

import asyncio
import logging
import random
import uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from .. import activity
from ..config import settings
from ..db import SessionLocal
from ..models import (
    Campaign,
    CampaignMessage,
    CampaignTarget,
    GroupTarget,
    SendJob,
    TelegramAccount,
    utcnow,
)
from ..telegram.manager import manager
from . import cleanup

logger = logging.getLogger("tgc.scheduler")

STALE_JOB_SECONDS = 300


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _tz(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name or "UTC")
    except Exception:
        return ZoneInfo("UTC")


def _day_start(tz: ZoneInfo) -> datetime:
    return _now().astimezone(tz).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)


def campaign_complete(max_sends_per_target: int, sent_counts) -> bool:
    """A finite campaign is complete once every target reached its send cap."""
    counts = list(sent_counts)
    return bool(max_sends_per_target) and bool(counts) and all(
        c >= max_sends_per_target for c in counts
    )


class Scheduler:
    def __init__(self) -> None:
        self._task: asyncio.Task | None = None
        self._running = False

    def start(self) -> None:
        if self._task and not self._task.done():
            return
        self._running = True
        self._task = asyncio.create_task(self._loop(), name="scheduler")

    async def stop(self) -> None:
        self._running = False
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):
                pass
            self._task = None

    async def _loop(self) -> None:
        logger.info("scheduler started")
        while self._running:
            try:
                await self._recover_stale_jobs()
                await self._tick()
            except asyncio.CancelledError:
                break
            except Exception:
                logger.exception("scheduler tick failed")
            try:
                await cleanup.prune_activity_logs()
            except asyncio.CancelledError:
                break
            except Exception:
                logger.exception("activity retention sweep failed")
            await asyncio.sleep(settings.scheduler_tick_seconds)
        logger.info("scheduler stopped")

    async def _recover_stale_jobs(self) -> None:
        """Return jobs stuck in 'sending' (e.g. crash) to the queue."""
        cutoff = _now() - timedelta(seconds=STALE_JOB_SECONDS)
        async with SessionLocal() as db:
            rows = (
                await db.execute(
                    select(SendJob).where(SendJob.status == "sending", SendJob.updated_at < cutoff)
                )
            ).scalars().all()
            for job in rows:
                job.status = "pending"
                job.scheduled_at = _now()
                job.error = "Recovered after interruption"
            if rows:
                await db.commit()
                logger.warning("recovered %s stale send jobs", len(rows))

    async def _tick(self) -> None:
        async with SessionLocal() as db:
            campaigns = (
                await db.execute(select(Campaign).where(Campaign.status == "running"))
            ).scalars().all()
            for campaign in campaigns:
                try:
                    await self._schedule_campaign(db, campaign)
                except Exception:
                    logger.exception("failed scheduling campaign %s", campaign.id)
            await db.commit()

    async def _schedule_campaign(self, db, campaign: Campaign) -> None:
        account = await db.get(TelegramAccount, campaign.account_id)
        if not account or account.status != "connected" or not account.enabled:
            campaign.last_error = "Account not connected"
            return

        now = _now()
        # Deferred start: hold all work until the scheduled instant.
        if campaign.scheduled_start_at and _aware(campaign.scheduled_start_at) > now:
            campaign.last_error = None
            campaign.next_run_at = _aware(campaign.scheduled_start_at)
            return

        tz = _tz(campaign.timezone)
        all_targets = (
            await db.execute(
                select(CampaignTarget).where(CampaignTarget.campaign_id == campaign.id)
            )
        ).scalars().all()
        if not all_targets:
            campaign.last_error = "No groups configured"
            campaign.next_run_at = None
            return

        # Finite campaign: once every group has reached the cap, complete it.
        if campaign_complete(campaign.max_sends_per_target, [t.sent_count for t in all_targets]):
            campaign.status = "completed"
            campaign.completed_at = now
            campaign.next_run_at = None
            campaign.last_error = None
            await activity.record(
                "campaign_completed",
                f"Campaign '{campaign.name}' completed after {campaign.max_sends_per_target} send(s) per group",
                level="success",
                account_id=campaign.account_id,
                campaign_id=campaign.id,
            )
            return

        targets = [t for t in all_targets if t.enabled]
        if not targets:
            campaign.last_error = "All groups finished"
            campaign.next_run_at = None
            return

        message_ids = (
            await db.execute(
                select(CampaignMessage.message_id).where(CampaignMessage.campaign_id == campaign.id)
            )
        ).scalars().all()
        if not message_ids:
            campaign.last_error = "No messages configured"
            campaign.next_run_at = None
            return

        # Update next_run_at for visibility even when paused by hours/limits.
        upcoming = [t.next_run_at for t in targets if t.next_run_at]
        campaign.next_run_at = min(upcoming) if upcoming else None

        if not manager.in_operating_hours(
            campaign.operating_hours_start, campaign.operating_hours_end, campaign.timezone
        ):
            campaign.last_error = None
            return

        # Daily limits.
        day_start = _day_start(tz)
        sent_today = (
            await db.execute(
                select(func.count(SendJob.id)).where(
                    SendJob.campaign_id == campaign.id,
                    SendJob.status == "sent",
                    SendJob.sent_at >= day_start,
                )
            )
        ).scalar_one()
        if sent_today >= campaign.daily_limit:
            campaign.last_error = "Daily limit reached"
            return

        # Gather member groups across targets.
        groups = {
            g.id: g
            for g in (
                await db.execute(
                    select(GroupTarget).where(GroupTarget.id.in_([t.group_id for t in targets]))
                )
            ).scalars().all()
        }

        any_member = False
        ordered_targets = list(targets)
        if campaign.randomize_order:
            random.shuffle(ordered_targets)
        for target in ordered_targets:
            group = groups.get(target.group_id)
            if not group:
                continue
            if campaign.max_sends_per_target and target.sent_count >= campaign.max_sends_per_target:
                target.enabled = False
                continue
            if group.membership == "member":
                any_member = True
            if target.next_run_at and target.next_run_at > now:
                continue
            if group.membership != "member":
                # Only member groups receive messages; check membership in background.
                await self._enqueue_check(db, account.id, group.id)
                continue
            if group.flood_until and group.flood_until > now:
                continue
            if sent_today >= campaign.daily_limit:
                break

            message_id = self._pick_message(message_ids, campaign)
            interval = random.randint(
                max(5, campaign.min_interval_seconds),
                max(campaign.min_interval_seconds, campaign.max_interval_seconds),
            )
            job = SendJob(
                campaign_id=campaign.id,
                account_id=account.id,
                group_id=group.id,
                message_id=message_id,
                dedupe_key=uuid.uuid4().hex,
                status="pending",
                scheduled_at=now,
            )
            try:
                async with db.begin_nested():
                    db.add(job)
                    await db.flush()
            except IntegrityError:
                # An active job for this group already exists: skip this cycle.
                continue
            target.next_run_at = now + timedelta(seconds=interval)
            sent_today += 1

        campaign.last_error = None if any_member else "No member groups yet"
        upcoming = [t.next_run_at for t in targets if t.next_run_at]
        campaign.next_run_at = min(upcoming) if upcoming else None

    async def _enqueue_check(self, db, account_id: int, group_id: int) -> None:
        """Queue a membership check unless one is already pending for the group."""
        from ..models import PendingOperation

        existing = (
            await db.execute(
                select(PendingOperation.id).where(
                    PendingOperation.account_id == account_id,
                    PendingOperation.group_id == group_id,
                    PendingOperation.op_type == "check_membership",
                    PendingOperation.status.in_(["pending", "running"]),
                )
            )
        ).first()
        if existing:
            return
        db.add(
            PendingOperation(
                account_id=account_id,
                group_id=group_id,
                op_type="check_membership",
                run_after=_now(),
            )
        )

    @staticmethod
    def _pick_message(message_ids, campaign: Campaign) -> int:
        ids = list(message_ids)
        if campaign.randomize_messages:
            return random.choice(ids)
        # Deterministic round-robin is not tracked per-target; choose the first
        # enabled message for predictable behaviour.
        return ids[0]


scheduler = Scheduler()
