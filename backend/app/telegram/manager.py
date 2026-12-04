"""Telegram client manager: isolated async workers per account, login, send loop.

Design notes
------------
* One ``AccountWorker`` asyncio task per connected Telegram account.
* All requests for a given account are serialised through a per-account lock so
  the Telethon client is never used concurrently.
* Send jobs and deferred operations live in PostgreSQL, so work survives
  restarts and duplicate sends are prevented by a partial unique index.
* FloodWait is always respected: a job is rescheduled for ``now + wait`` and the
  worker will not touch that account/group before the restriction expires.
"""
from __future__ import annotations

import asyncio
import logging
import os
import random
import shutil
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import select
from telethon import TelegramClient, functions, types
from telethon.errors import (
    ApiIdInvalidError,
    AuthKeyError,
    AuthKeyUnregisteredError,
    FloodWaitError,
    InviteHashExpiredError,
    InviteRequestSentError,
    PasswordHashInvalidError,
    PhoneCodeEmptyError,
    PhoneCodeExpiredError,
    PhoneCodeInvalidError,
    PhoneNumberInvalidError,
    SendCodeUnavailableError,
    SessionPasswordNeededError,
    UserAlreadyParticipantError,
    UserNotParticipantError,
)

from .. import activity
from ..config import settings
from ..crypto import decrypt
from ..db import SessionLocal
from ..models import (
    Campaign,
    CampaignTarget,
    GroupTarget,
    Message,
    PendingOperation,
    SendJob,
    TelegramAccount,
    utcnow,
)
from .util import parse_link

logger = logging.getLogger("tgc.telegram")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def mask_phone(phone: str) -> str:
    if not phone:
        return ""
    if len(phone) <= 4:
        return "*" * len(phone)
    return "*" * (len(phone) - 4) + phone[-4:]


def _sent_code_channel(sent) -> str:
    """Best-effort description of where Telegram delivered the login code."""
    name = type(getattr(sent, "type", None)).__name__.lower()
    if "app" in name:
        return "app"
    if "sms" in name:
        return "sms"
    if "call" in name or "flash" in name or "missed" in name:
        return "call"
    if "email" in name:
        return "email"
    return "unknown"


def _channel_phrase(channel: str) -> str:
    return {
        "app": "to your Telegram app",
        "sms": "via SMS",
        "call": "via phone call",
        "email": "via email",
    }.get(channel, "to your Telegram account")


def _chmod600(path: str) -> None:
    try:
        if os.path.exists(path):
            os.chmod(path, 0o600)
    except OSError:
        pass


class TelegramManager:
    """Owns Telethon clients, per-account locks and worker tasks."""

    def __init__(self) -> None:
        self._clients: dict[int, TelegramClient] = {}
        self._workers: dict[int, "AccountWorker"] = {}
        self._locks: dict[int, asyncio.Lock] = {}
        self._login_locks: dict[int, asyncio.Lock] = {}
        self._login_clients: dict[int, TelegramClient] = {}
        os.makedirs(settings.sessions_dir, exist_ok=True)

    # ------------------------------------------------------------------ basics
    def lock(self, account_id: int) -> asyncio.Lock:
        if account_id not in self._locks:
            self._locks[account_id] = asyncio.Lock()
        return self._locks[account_id]

    def login_lock(self, account_id: int) -> asyncio.Lock:
        """Separate lock for the transient login client (never re-entered by the
        main account lock, which `_finalize_login` acquires)."""
        if account_id not in self._login_locks:
            self._login_locks[account_id] = asyncio.Lock()
        return self._login_locks[account_id]

    def is_connected(self, account_id: int) -> bool:
        client = self._clients.get(account_id)
        return bool(client and client.is_connected())

    def get_client(self, account_id: int) -> Optional[TelegramClient]:
        return self._clients.get(account_id)

    def _session_base(self, account: TelegramAccount) -> str:
        return account.session_path

    def _build_client(self, account: TelegramAccount) -> TelegramClient:
        api_hash = decrypt(account.api_hash_enc)
        return TelegramClient(
            self._session_base(account),
            account.api_id,
            api_hash,
            device_model="TGCampaign",
            system_version="1.0",
            app_version="1.0",
            connection_retries=3,
            retry_delay=2,
            auto_reconnect=True,
            request_retries=3,
        )

    # -------------------------------------------------------------- lifecycle
    async def start_all(self) -> None:
        """Reconnect accounts that still have a valid persistent session."""
        async with SessionLocal() as db:
            rows = (await db.execute(select(TelegramAccount))).scalars().all()
            account_ids = {a.id for a in rows}

        # Remove leftover login session files that belong to deleted accounts.
        try:
            for name in os.listdir(settings.sessions_dir):
                if name.startswith("login_") and name.endswith(".session"):
                    try:
                        file_account_id = int(name[len("login_"):-len(".session")])
                    except ValueError:
                        continue
                    if file_account_id not in account_ids:
                        try:
                            os.remove(os.path.join(settings.sessions_dir, name))
                        except OSError:
                            pass
        except OSError:
            pass

        for account in rows:
            if account.status not in ("connected", "disconnected", "code_sent", "need_password"):
                continue
            if not os.path.exists(self._session_base(account) + ".session"):
                continue
            try:
                # A valid session wins over a stale mid-login state (e.g. a user
                # pressed "resend" on an account that was already authorised).
                ok, _msg = await self.connect_account(account.id)
                if ok:
                    await self.start_worker(account.id)
            except Exception:  # pragma: no cover - defensive
                logger.exception("failed to restore account %s", account.id)

    async def shutdown(self) -> None:
        for worker in list(self._workers.values()):
            await worker.stop()
        self._workers.clear()
        for account_id, client in list(self._clients.items()):
            try:
                await client.disconnect()
            except Exception:  # pragma: no cover
                pass
        self._clients.clear()
        for client in list(self._login_clients.values()):
            try:
                await client.disconnect()
            except Exception:  # pragma: no cover
                pass
        self._login_clients.clear()

    async def connect_account(self, account_id: int) -> tuple[bool, str]:
        async with SessionLocal() as db:
            account = await db.get(TelegramAccount, account_id)
            if not account:
                return False, "Account not found"
            try:
                async with self.lock(account_id):
                    client = self._clients.get(account_id) or self._build_client(account)
                    if not client.is_connected():
                        await client.connect()
                    if not await client.is_user_authorized():
                        if account.status not in ("new", "code_sent", "need_password"):
                            account.status = "disconnected"
                        account.last_error = "Login not completed"
                        await db.commit()
                        return False, "This account has not finished login. Use Login / OTP to complete it."
                    me = await client.get_me()
                    account.tg_user_id = me.id
                    account.tg_username = me.username
                    account.first_name = me.first_name
                    account.last_name = me.last_name
                    account.status = "connected"
                    account.last_error = None
                    account.last_connected_at = _now()
                    await db.commit()
                    self._clients[account_id] = client
                    return True, "Connected"
            except Exception as exc:
                account.status = "error"
                account.last_error = f"{type(exc).__name__}"
                await db.commit()
                await activity.record(
                    "account_connect_failed",
                    f"Failed to connect account: {type(exc).__name__}",
                    level="error",
                    account_id=account_id,
                )
                return False, "Connection failed"

    async def disconnect_account(self, account_id: int) -> None:
        await self.stop_worker(account_id)
        client = self._clients.pop(account_id, None)
        if client:
            async with self.lock(account_id):
                try:
                    await client.disconnect()
                except Exception:  # pragma: no cover
                    pass
        async with SessionLocal() as db:
            account = await db.get(TelegramAccount, account_id)
            if account and account.status not in ("new", "code_sent", "need_password"):
                account.status = "disconnected"
                await db.commit()

    async def start_worker(self, account_id: int) -> None:
        worker = self._workers.get(account_id)
        if worker and worker.alive:
            return
        worker = AccountWorker(self, account_id)
        self._workers[account_id] = worker
        worker.start()

    async def stop_worker(self, account_id: int) -> None:
        worker = self._workers.pop(account_id, None)
        if worker:
            await worker.stop()

    # ------------------------------------------------------------------ login
    def _login_session_base(self, account_id: int) -> str:
        return os.path.join(settings.sessions_dir, f"login_{account_id}")

    def _new_login_client(self, account: TelegramAccount) -> TelegramClient:
        return TelegramClient(
            self._login_session_base(account.id),
            account.api_id,
            decrypt(account.api_hash_enc),
            device_model="TGCampaign",
            system_version="1.0",
            app_version="1.0",
            connection_retries=2,
            request_retries=2,
        )

    async def _login_client(self, account: TelegramAccount) -> TelegramClient:
        client = self._login_clients.get(account.id)
        if client is None:
            client = self._new_login_client(account)
            self._login_clients[account.id] = client
        if not client.is_connected():
            await client.connect()
            _chmod600(self._login_session_base(account.id) + ".session")
        return client

    async def _drop_login_client(self, account_id: int) -> None:
        client = self._login_clients.pop(account_id, None)
        if client:
            try:
                await client.disconnect()
            except Exception:  # pragma: no cover - defensive
                pass

    async def send_code(
        self, account_id: int, force_sms: bool = False
    ) -> tuple[bool, str, int, str]:
        """Request an OTP. Returns (ok, message, retry_after_seconds, channel).

        If the account already has a valid persistent session it is reconnected
        instead of starting an unnecessary login flow (Telegram will not reliably
        issue a new code for an account that is already authorised).
        """
        async with SessionLocal() as db:
            account = await db.get(TelegramAccount, account_id)
            if not account:
                return False, "Account not found", 0, ""
            session_file = account.session_path + ".session"

        if os.path.exists(session_file):
            ok, _ = await self.connect_account(account_id)
            if ok:
                await self.start_worker(account_id)
                # Discard any stale, half-finished login session and its code hash.
                await self._drop_login_client(account_id)
                login_base = self._login_session_base(account_id)
                for ext in (".session", ".session-journal"):
                    try:
                        if os.path.exists(login_base + ext):
                            os.remove(login_base + ext)
                    except OSError:
                        pass
                async with SessionLocal() as db:
                    fresh = await db.get(TelegramAccount, account_id)
                    if fresh:
                        fresh.login_phone_code_hash = None
                        await db.commit()
                await activity.record(
                    "login_already_connected",
                    "Login code not needed: existing session is still valid",
                    account_id=account_id,
                )
                return True, "This account is already logged in.", 0, ""

        async with SessionLocal() as db:
            account = await db.get(TelegramAccount, account_id)
            if not account:
                return False, "Account not found", 0, ""
            async with self.login_lock(account_id):
                try:
                    client = await self._login_client(account)
                    if await client.is_user_authorized():
                        await self._finalize_login(db, account, client)
                        return True, "Already authorised", 0, ""
                    sent = await client.send_code_request(account.phone, force_sms=force_sms)
                    channel = _sent_code_channel(sent)
                    account.login_phone_code_hash = sent.phone_code_hash
                    account.status = "code_sent"
                    account.last_error = None
                    await db.commit()
                    await activity.record(
                        "login_code_sent",
                        f"OTP requested ({channel or 'unknown'})",
                        account_id=account_id,
                    )
                    return True, f"Login code sent {_channel_phrase(channel)}", 0, channel
                except SendCodeUnavailableError:
                    if account.login_phone_code_hash:
                        account.status = "code_sent"
                    account.last_error = "Telegram could not deliver a login code"
                    await db.commit()
                    await activity.record(
                        "login_code_unavailable",
                        "Telegram could not deliver a login code",
                        level="warning",
                        account_id=account_id,
                    )
                    return (
                        False,
                        "Telegram could not deliver a code right now. Wait a few minutes, then try "
                        "'Send via SMS'. If this keeps happening, use your own API ID/hash from my.telegram.org.",
                        120,
                        "",
                    )
                except FloodWaitError as exc:
                    # Telegram is throttling resends. Keep any previously issued code usable.
                    wait = int(getattr(exc, "seconds", 60))
                    if account.login_phone_code_hash:
                        account.status = "code_sent"
                    account.last_error = None
                    await db.commit()
                    await activity.record(
                        "login_code_flood",
                        f"OTP resend rate-limited by Telegram ({wait}s)",
                        level="warning",
                        account_id=account_id,
                    )
                    return (
                        False,
                        f"Telegram asked to wait {wait}s before a new code. Enter the code you already received.",
                        wait,
                        "",
                    )
                except PhoneNumberInvalidError:
                    account.status = "error"
                    account.last_error = "Telegram rejected the phone number"
                    await db.commit()
                    return False, "Telegram rejected that phone number. Check the format (e.g. +14155550123).", 0, ""
                except ApiIdInvalidError:
                    account.status = "error"
                    account.last_error = "Telegram rejected the API ID/hash"
                    await db.commit()
                    return False, "Telegram rejected the API ID/hash for this account.", 0, ""
                except Exception as exc:
                    account.last_error = f"OTP request failed ({type(exc).__name__})"
                    if not account.login_phone_code_hash:
                        account.status = "error"
                    await db.commit()
                    await activity.record(
                        "login_code_failed",
                        f"OTP request failed: {type(exc).__name__}",
                        level="error",
                        account_id=account_id,
                    )
                    return False, "Could not send the code. Check the phone number and API credentials.", 0, ""

    async def verify_code(self, account_id: int, code: str) -> tuple[bool, str, bool]:
        """Verify the OTP. Returns (ok, message, password_required)."""
        code = (code or "").strip().replace(" ", "").replace("-", "")
        async with SessionLocal() as db:
            account = await db.get(TelegramAccount, account_id)
            if not account:
                return False, "Account not found", False
            if not account.login_phone_code_hash:
                return False, "Request a login code first.", False
            if not code:
                return False, "Enter the login code.", False
            async with self.login_lock(account_id):
                try:
                    client = await self._login_client(account)
                    try:
                        await client.sign_in(
                            account.phone, code, phone_code_hash=account.login_phone_code_hash
                        )
                    except SessionPasswordNeededError:
                        account.status = "need_password"
                        await db.commit()
                        await activity.record(
                            "login_2fa_required", "Two-factor password required",
                            account_id=account_id,
                        )
                        return False, "Two-factor password required", True
                    except PhoneCodeInvalidError:
                        return False, "That code is not valid. Check it and try again.", False
                    except PhoneCodeEmptyError:
                        return False, "Enter the login code.", False
                    except PhoneCodeExpiredError:
                        account.login_phone_code_hash = None
                        account.status = "new"
                        await db.commit()
                        await self._drop_login_client(account_id)
                        return False, "The code expired. Request a new one.", False

                    if await client.is_user_authorized():
                        await self._finalize_login(db, account, client)
                        return True, "Connected", False
                    return False, "Sign-in did not complete. Please try again.", False
                except FloodWaitError as exc:
                    wait = int(getattr(exc, "seconds", 60))
                    return False, f"Telegram asked to wait {wait}s before trying again.", False
                except (AuthKeyError, AuthKeyUnregisteredError):
                    account.login_phone_code_hash = None
                    account.status = "new"
                    await db.commit()
                    await self._drop_login_client(account_id)
                    return False, "The login session expired. Request a new code.", False
                except Exception as exc:
                    await activity.record(
                        "login_verify_failed", f"Code verification failed: {type(exc).__name__}",
                        level="error", account_id=account_id,
                    )
                    return False, "Verification failed. Please request a new code and try again.", False

    async def verify_password(self, account_id: int, password: str) -> tuple[bool, str]:
        """Complete a 2FA sign-in. Returns (ok, message)."""
        async with SessionLocal() as db:
            account = await db.get(TelegramAccount, account_id)
            if not account:
                return False, "Account not found"
            if not password:
                return False, "Enter your two-factor password."
            async with self.login_lock(account_id):
                try:
                    client = await self._login_client(account)
                    try:
                        await client.sign_in(password=password)
                    except PasswordHashInvalidError:
                        return False, "Incorrect two-factor password."
                    if await client.is_user_authorized():
                        await self._finalize_login(db, account, client)
                        return True, "Connected"
                    return False, "Two-factor sign-in did not complete. Please try again."
                except FloodWaitError as exc:
                    wait = int(getattr(exc, "seconds", 60))
                    return False, f"Telegram asked to wait {wait}s before trying again."
                except (AuthKeyError, AuthKeyUnregisteredError):
                    account.login_phone_code_hash = None
                    account.status = "new"
                    await db.commit()
                    await self._drop_login_client(account_id)
                    return False, "The login session expired. Request a new code."
                except Exception as exc:
                    await activity.record(
                        "login_2fa_failed", f"2FA failed: {type(exc).__name__}",
                        level="error", account_id=account_id,
                    )
                    return False, "Two-factor sign-in failed. Please try again."

    async def _finalize_login(self, db, account: TelegramAccount, client: TelegramClient) -> None:
        """Persist the Telethon session to the account's permanent path."""
        me = await client.get_me()
        await client.disconnect()
        self._login_clients.pop(account.id, None)

        src_base = self._login_session_base(account.id)
        dest = account.session_path + ".session"
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        if os.path.exists(src_base + ".session"):
            shutil.move(src_base + ".session", dest)
        if os.path.exists(src_base + ".session-journal"):
            shutil.move(src_base + ".session-journal", dest + "-journal")
        for path in (dest, dest + "-journal"):
            if os.path.exists(path):
                try:
                    os.chmod(path, 0o600)
                except OSError:
                    pass
        account.tg_user_id = me.id
        account.tg_username = me.username
        account.first_name = me.first_name
        account.last_name = me.last_name
        account.login_phone_code_hash = None
        account.status = "connected"
        account.last_error = None
        account.last_connected_at = _now()
        await db.commit()
        await activity.record("account_connected", "Telegram account connected", level="success", account_id=account.id)
        # Fresh session on disk: connect the live client and start its worker.
        await self.connect_account(account.id)
        await self.start_worker(account.id)

    # ------------------------------------------------------------ window utils
    @staticmethod
    def in_operating_hours(start: str, end: str, tz_name: str) -> bool:
        from zoneinfo import ZoneInfo

        try:
            tz = ZoneInfo(tz_name or "UTC")
        except Exception:
            tz = timezone.utc
        now_local = _now().astimezone(tz)
        minutes = now_local.hour * 60 + now_local.minute
        try:
            sh, sm = (int(x) for x in start.split(":"))
            eh, em = (int(x) for x in end.split(":"))
        except Exception:
            return True
        start_m, end_m = sh * 60 + sm, eh * 60 + em
        if start_m == end_m:
            return True
        if start_m < end_m:
            return start_m <= minutes < end_m
        return minutes >= start_m or minutes < end_m


manager = TelegramManager()


IDLE_SLEEP = 2.0
ERROR_SLEEP = 8.0


class AccountWorker:
    """Executes due send jobs and deferred operations for a single account."""

    def __init__(self, mgr: TelegramManager, account_id: int) -> None:
        self.manager = mgr
        self.account_id = account_id
        self._task: Optional[asyncio.Task] = None
        self._running = False

    @property
    def alive(self) -> bool:
        return bool(self._task and not self._task.done())

    def start(self) -> None:
        self._running = True
        self._task = asyncio.create_task(self.run(), name=f"worker-{self.account_id}")

    async def stop(self) -> None:
        self._running = False
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):
                pass
            self._task = None

    async def run(self) -> None:
        logger.info("worker started for account %s", self.account_id)
        while self._running:
            try:
                client = self.manager.get_client(self.account_id)
                if not client or not client.is_connected():
                    ok, _ = await self.manager.connect_account(self.account_id)
                    if not ok:
                        await asyncio.sleep(ERROR_SLEEP)
                        continue
                if await self._account_flooding():
                    await asyncio.sleep(min(await self._flood_remaining(), 30))
                    continue
                did_work = await self._process_operations()
                did_work = await self._process_jobs() or did_work
                if not did_work:
                    await asyncio.sleep(IDLE_SLEEP)
            except asyncio.CancelledError:
                break
            except Exception:
                logger.exception("worker error for account %s", self.account_id)
                await asyncio.sleep(ERROR_SLEEP)
        logger.info("worker stopped for account %s", self.account_id)

    # ------------------------------------------------------------- flood guard
    async def _account_flooding(self) -> bool:
        async with SessionLocal() as db:
            account = await db.get(TelegramAccount, self.account_id)
            if account and _aware(account.flood_until) and _aware(account.flood_until) > _now():
                return True
        return False

    async def _flood_remaining(self) -> float:
        async with SessionLocal() as db:
            account = await db.get(TelegramAccount, self.account_id)
            if account and _aware(account.flood_until):
                return max(1.0, (_aware(account.flood_until) - _now()).total_seconds())
        return 1.0

    # --------------------------------------------------------- deferred ops
    async def _process_operations(self) -> bool:
        async with SessionLocal() as db:
            op = (
                await db.execute(
                    select(PendingOperation)
                    .where(
                        PendingOperation.account_id == self.account_id,
                        PendingOperation.status == "pending",
                        PendingOperation.run_after <= _now(),
                    )
                    .order_by(PendingOperation.id)
                    .limit(1)
                )
            ).scalar_one_or_none()
            if not op:
                return False
            op.status = "running"
            op.attempts += 1
            await db.commit()
            op_id, op_type, group_id = op.id, op.op_type, op.group_id
            try:
                if op_type == "check_membership" and group_id:
                    await self._check_membership(group_id)
                elif op_type == "join_group" and group_id:
                    await self._join_group(group_id)
                await self._finish_op(op_id, "done", None)
            except FloodWaitError as exc:
                wait = int(getattr(exc, "seconds", 60))
                await self._postpone_op(op_id, wait, f"FloodWait {wait}s")
            except Exception as exc:
                await self._finish_op(op_id, "failed", type(exc).__name__)
            return True

    async def _finish_op(self, op_id: int, status: str, error: Optional[str]) -> None:
        async with SessionLocal() as db:
            op = await db.get(PendingOperation, op_id)
            if op:
                op.status = status
                op.error = error
                await db.commit()

    async def _postpone_op(self, op_id: int, seconds: int, reason: str) -> None:
        async with SessionLocal() as db:
            op = await db.get(PendingOperation, op_id)
            if op:
                op.status = "pending"
                op.run_after = _now() + timedelta(seconds=seconds)
                op.error = reason
                await db.commit()
                if op.group_id:
                    group = await db.get(GroupTarget, op.group_id)
                    if group:
                        group.flood_until = _now() + timedelta(seconds=seconds)
                account = await db.get(TelegramAccount, self.account_id)
                if account:
                    account.flood_until = _now() + timedelta(seconds=seconds)
                await db.commit()

    # -------------------------------------------------------------- send jobs
    async def _process_jobs(self) -> bool:
        async with SessionLocal() as db:
            job = (
                await db.execute(
                    select(SendJob)
                    .where(
                        SendJob.account_id == self.account_id,
                        SendJob.status == "pending",
                        SendJob.scheduled_at <= _now(),
                    )
                    .order_by(SendJob.scheduled_at)
                    .limit(1)
                )
            ).scalar_one_or_none()
            if not job:
                return False
            job.status = "sending"
            job.attempts += 1
            await db.commit()
            job_id = job.id
        try:
            await self._execute_send(job_id)
        except FloodWaitError as exc:
            await self._reschedule_job(job_id, int(getattr(exc, "seconds", 60)))
        except Exception as exc:
            await self._fail_job(job_id, f"{type(exc).__name__}")
        return True

    async def _execute_send(self, job_id: int) -> None:
        async with SessionLocal() as db:
            job = await db.get(SendJob, job_id)
            if not job:
                return
            group = await db.get(GroupTarget, job.group_id)
            message = await db.get(Message, job.message_id)
            campaign = await db.get(Campaign, job.campaign_id)
            target = (
                await db.execute(
                    select(CampaignTarget).where(
                        CampaignTarget.campaign_id == job.campaign_id,
                        CampaignTarget.group_id == job.group_id,
                    )
                )
            ).scalar_one_or_none()

            if not group or not message or not campaign:
                job.status = "failed"
                job.error = "Missing related record"
                await db.commit()
                return

            client = self.manager.get_client(self.account_id)
            if not client or not client.is_connected():
                job.status = "pending"
                job.scheduled_at = _now() + timedelta(seconds=15)
                await db.commit()
                return

            if group.membership != "member":
                await self._fail_job(job_id, "Not a member of this group", enqueue_check=group.id)
                return

            entity = await self._resolve_entity(client, group)
            async with self.manager.lock(self.account_id):
                sent = await client.send_message(entity, message.text, parse_mode="md")

            job.status = "sent"
            job.sent_at = _now()
            job.error = None
            job.tg_message_id = getattr(sent, "id", None)
            now = _now()
            campaign.sent_count += 1
            campaign.last_run_at = now
            group.sent_count += 1
            group.last_sent_at = now
            if target:
                target.sent_count += 1
                target.last_sent_at = now
                target.last_error = None
                if campaign.max_sends_per_target and target.sent_count >= campaign.max_sends_per_target:
                    # Group finished its quota for this campaign.
                    target.enabled = False
                    target.next_run_at = None
                    interval = None
                else:
                    interval = random.randint(
                        max(5, campaign.min_interval_seconds),
                        max(campaign.min_interval_seconds, campaign.max_interval_seconds),
                    )
                    target.next_run_at = now + timedelta(seconds=interval)
            campaign.next_run_at = target.next_run_at if target and target.next_run_at else campaign.next_run_at
            await db.commit()
            await activity.record(
                "message_sent",
                f"Message delivered to {group.title or group.link}",
                level="success",
                account_id=self.account_id,
                campaign_id=campaign.id,
                group_id=group.id,
            )

    async def _fail_job(self, job_id: int, error: str, enqueue_check: Optional[int] = None) -> None:
        async with SessionLocal() as db:
            job = await db.get(SendJob, job_id)
            if not job:
                return
            job.status = "failed"
            job.error = error
            job.sent_at = None
            campaign = await db.get(Campaign, job.campaign_id)
            group = await db.get(GroupTarget, job.group_id)
            target = (
                await db.execute(
                    select(CampaignTarget).where(
                        CampaignTarget.campaign_id == job.campaign_id,
                        CampaignTarget.group_id == job.group_id,
                    )
                )
            ).scalar_one_or_none()
            if campaign:
                campaign.failed_count += 1
                campaign.last_error = error
            if group:
                group.failed_count += 1
                group.last_error = error
            if target:
                target.failed_count += 1
                target.last_error = error
                interval = random.randint(
                    max(5, campaign.min_interval_seconds) if campaign else 60,
                    max(campaign.max_interval_seconds, campaign.min_interval_seconds) if campaign else 180,
                )
                target.next_run_at = _now() + timedelta(seconds=interval)
            await db.commit()
            if enqueue_check:
                db.add(PendingOperation(account_id=self.account_id, group_id=enqueue_check, op_type="check_membership"))
                await db.commit()
            await activity.record(
                "message_failed",
                f"Delivery failed: {error}",
                level="error",
                account_id=self.account_id,
                campaign_id=job.campaign_id,
                group_id=job.group_id,
            )

    async def _reschedule_job(self, job_id: int, seconds: int) -> None:
        seconds = max(5, seconds)
        async with SessionLocal() as db:
            job = await db.get(SendJob, job_id)
            if not job:
                return
            job.status = "pending"
            job.scheduled_at = _now() + timedelta(seconds=seconds)
            job.error = f"FloodWait {seconds}s (respected)"
            group = await db.get(GroupTarget, job.group_id)
            if group:
                group.flood_until = _now() + timedelta(seconds=seconds)
            account = await db.get(TelegramAccount, self.account_id)
            if account:
                account.flood_until = _now() + timedelta(seconds=seconds)
            await db.commit()
            await activity.record(
                "flood_wait",
                f"Telegram flood limit: waiting {seconds}s before retrying",
                level="warning",
                account_id=self.account_id,
                campaign_id=job.campaign_id,
                group_id=job.group_id,
            )

    # ---------------------------------------------------------- group helpers
    async def _resolve_entity(self, client: TelegramClient, group: GroupTarget):
        if group.username:
            return await client.get_entity(group.username)
        if group.tg_id is not None:
            try:
                return await client.get_entity(group.tg_id)
            except Exception:
                pass
        return await client.get_entity(group.link)

    async def _check_membership(self, group_id: int) -> None:
        async with SessionLocal() as db:
            group = await db.get(GroupTarget, group_id)
            if not group:
                return
            client = self.manager.get_client(self.account_id)
            if not client or not client.is_connected():
                raise RuntimeError("client not connected")
            parsed = parse_link(group.link)
            async with self.manager.lock(self.account_id):
                if parsed.kind == "username":
                    entity = await client.get_entity(parsed.value)
                    group.kind = _entity_kind(entity)
                    group.tg_id = entity.id
                    group.access_hash = getattr(entity, "access_hash", group.access_hash)
                    group.title = getattr(entity, "title", group.title)
                    group.username = getattr(entity, "username", parsed.value)
                    try:
                        await client(functions.channels.GetParticipantRequest(entity, "me"))
                        group.membership = "member"
                    except UserNotParticipantError:
                        group.membership = "not_member"
                else:
                    info = await client(functions.messages.CheckChatInviteRequest(parsed.value))
                    if isinstance(info, types.ChatInviteAlready):
                        chat = info.chat
                        group.kind = _entity_kind(chat)
                        group.tg_id = chat.id
                        group.access_hash = getattr(chat, "access_hash", None)
                        group.title = getattr(chat, "title", group.title)
                        group.username = getattr(chat, "username", None)
                        group.membership = "member"
                    else:
                        group.title = getattr(info, "title", group.title)
                        group.membership = "not_member"
            group.last_checked_at = _now()
            group.last_error = None
            await db.commit()
            await activity.record(
                "membership_checked",
                f"Membership: {group.membership} for {group.title or group.link}",
                account_id=self.account_id,
                group_id=group.id,
            )

    async def _join_group(self, group_id: int) -> None:
        async with SessionLocal() as db:
            group = await db.get(GroupTarget, group_id)
            if not group:
                return
            if not group.join_authorized:
                raise PermissionError("join not authorised")
            client = self.manager.get_client(self.account_id)
            if not client or not client.is_connected():
                raise RuntimeError("client not connected")
            parsed = parse_link(group.link)
            async with self.manager.lock(self.account_id):
                if parsed.kind == "invite":
                    try:
                        await client(functions.messages.ImportChatInviteRequest(parsed.value))
                    except UserAlreadyParticipantError:
                        pass
                    except InviteRequestSentError:
                        group.membership = "pending"
                        group.join_requested_at = _now()
                        await db.commit()
                        await activity.record(
                            "group_join_requested",
                            "Join request submitted for approval",
                            account_id=self.account_id,
                            group_id=group.id,
                        )
                        return
                else:
                    entity = await client.get_entity(parsed.value if parsed.value else group.link)
                    try:
                        await client(functions.channels.JoinChannelRequest(entity))
                    except UserAlreadyParticipantError:
                        pass
            group.join_requested_at = _now()
            await db.commit()
        # Re-check to confirm membership and capture entity metadata.
        try:
            await self._check_membership(group_id)
        except InviteRequestSentError:
            async with SessionLocal() as db:
                group = await db.get(GroupTarget, group_id)
                if group:
                    group.membership = "pending"
                    await db.commit()
        await activity.record("group_join", "Join requested/confirmed", account_id=self.account_id, group_id=group_id)


def _entity_kind(entity) -> str:
    if isinstance(entity, types.Channel):
        return "supergroup" if getattr(entity, "megagroup", False) else "channel"
    if isinstance(entity, types.Chat):
        return "group"
    return "unknown"


