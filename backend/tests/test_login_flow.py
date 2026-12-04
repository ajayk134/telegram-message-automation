"""End-to-end tests for the Telegram OTP / 2FA login state machine.

A fake Telethon client simulates Telegram (code dispatch, invalid code, 2FA
challenge) while the real manager code, real encrypted API-hash storage and a
real PostgreSQL database are exercised. This covers: OTP request, phone-code
hash persistence, invalid/expired code handling, 2FA escalation, password
verification, status transitions and creation of the persistent session file.

Skipped automatically when the test database is not configured/reachable.
"""
from __future__ import annotations

import os
from types import SimpleNamespace

import pytest
from sqlalchemy import text

os.environ.setdefault("SESSIONS_DIR", "/tmp/tgc-test-sessions")

pytestmark = pytest.mark.skipif(
    not os.environ.get("TG_TEST_DATABASE"),
    reason="set TG_TEST_DATABASE=1 with DATABASE_URL pointing at a test database",
)


class _FakeSent:
    def __init__(self, phone_code_hash: str) -> None:
        self.phone_code_hash = phone_code_hash
        self.type = _FakeCodeTypeApp()


class _FakeCodeTypeApp:
    """Named so ``_sent_code_channel`` classifies this as an app delivery."""


class FakeTelegramClient:
    """Minimal async stand-in for telethon.TelegramClient used during login."""

    def __init__(self, session_base: str) -> None:
        self.session_base = session_base
        self.connected = False
        self._authorized = False
        self.calls: list[str] = []
        self.last_force_sms = False

    def is_connected(self) -> bool:
        return self.connected

    async def connect(self) -> None:
        self.connected = True
        with open(self.session_base + ".session", "wb") as fh:
            fh.write(b"fake-session")

    async def disconnect(self) -> None:
        self.connected = False

    async def is_user_authorized(self) -> bool:
        return self._authorized

    async def send_code_request(self, phone: str, force_sms: bool = False) -> _FakeSent:
        self.calls.append("send_code")
        self.last_force_sms = force_sms
        return _FakeSent("PHONE_CODE_HASH_TEST")

    async def sign_in(self, phone=None, code=None, phone_code_hash=None, password=None, **kwargs):
        from telethon.errors import PasswordHashInvalidError, PhoneCodeInvalidError, SessionPasswordNeededError

        if password is not None:
            self.calls.append("sign_in_password")
            if password != "correct-pw":
                raise PasswordHashInvalidError(request=None)
            self._authorized = True
            return
        self.calls.append(f"sign_in_code:{code}")
        if code == "55555":
            self._authorized = True
            return
        if code == "22222":
            raise SessionPasswordNeededError(request=None)
        raise PhoneCodeInvalidError(request=None)

    async def get_me(self):
        return SimpleNamespace(id=4242, username="tester", first_name="Test", last_name="User")


@pytest.fixture(autouse=True)
async def _dispose_engine_between_tests():
    yield
    from app.db import engine

    await engine.dispose()


@pytest.fixture(autouse=True)
def _fake_telegram(monkeypatch):
    from app.telegram import manager as mgr

    def _new_login_client(account):
        return FakeTelegramClient(mgr.manager._login_session_base(account.id))

    async def _connect_account(account_id):
        return True, "Connected"

    async def _start_worker(account_id):
        return None

    monkeypatch.setattr(mgr.manager, "_new_login_client", _new_login_client)
    monkeypatch.setattr(mgr.manager, "connect_account", _connect_account)
    monkeypatch.setattr(mgr.manager, "start_worker", _start_worker)


async def _make_account(session_path: str) -> int:
    from app.crypto import encrypt
    from app.db import SessionLocal, init_db
    from app.models import TelegramAccount

    await init_db()
    async with SessionLocal() as db:
        account = TelegramAccount(
            name="Flow Test",
            phone="+15550001234",
            api_id=12345,
            api_hash_enc=encrypt("0123456789abcdef0123456789abcdef"),
            session_path=session_path,
            status="new",
        )
        db.add(account)
        await db.commit()
        await db.refresh(account)
        return account.id


async def _status(account_id: int) -> tuple[str, str | None]:
    from app.db import SessionLocal
    from app.models import TelegramAccount

    async with SessionLocal() as db:
        account = await db.get(TelegramAccount, account_id)
        return account.status, account.login_phone_code_hash


async def test_full_login_flow_with_2fa(tmp_path):
    from app.telegram.manager import manager

    session_path = str(tmp_path / "account_flow")
    account_id = await _make_account(session_path)

    # 1. Request OTP -> code_sent + phone-code hash persisted.
    ok, message, retry, channel = await manager.send_code(account_id)
    assert ok is True and retry == 0
    assert channel == "app"
    status, code_hash = await _status(account_id)
    assert status == "code_sent"
    assert code_hash == "PHONE_CODE_HASH_TEST"

    # 2. Wrong OTP -> rejected, hash retained, still able to retry.
    ok, message, password_required = await manager.verify_code(account_id, "00000")
    assert ok is False and password_required is False
    assert (await _status(account_id))[0] == "code_sent"

    # 3. Valid OTP on a 2FA account -> escalate to password step.
    ok, message, password_required = await manager.verify_code(account_id, "22222")
    assert ok is False and password_required is True
    assert (await _status(account_id))[0] == "need_password"

    # 4. Wrong 2FA password -> rejected.
    ok, message = await manager.verify_password(account_id, "wrong-pw")
    assert ok is False
    assert (await _status(account_id))[0] == "need_password"

    # 5. Correct 2FA password -> connected + persistent session file created.
    ok, message = await manager.verify_password(account_id, "correct-pw")
    assert ok is True
    status, code_hash = await _status(account_id)
    assert status == "connected"
    assert code_hash is None
    session_file = session_path + ".session"
    assert os.path.exists(session_file)
    assert (os.stat(session_file).st_mode & 0o777) == 0o600


async def test_login_without_2fa(tmp_path):
    from app.telegram.manager import manager

    session_path = str(tmp_path / "account_no2fa")
    account_id = await _make_account(session_path)

    ok, _, _, _ = await manager.send_code(account_id)
    assert ok
    ok, message, password_required = await manager.verify_code(account_id, "55555")
    assert ok is True and password_required is False
    assert (await _status(account_id))[0] == "connected"
    assert os.path.exists(session_path + ".session")


async def test_send_code_reconnects_when_session_valid(tmp_path):
    """A valid persistent session must not trigger a pointless new OTP."""
    from app.telegram.manager import manager

    session_path = str(tmp_path / "account_valid")
    account_id = await _make_account(session_path)
    with open(session_path + ".session", "wb") as fh:
        fh.write(b"existing-valid-session")

    ok, message, retry, channel = await manager.send_code(account_id)
    assert ok is True
    assert "already logged in" in message.lower()


async def test_verify_without_requesting_code(tmp_path):
    from app.telegram.manager import manager

    account_id = await _make_account(str(tmp_path / "account_nohash"))
    ok, message, password_required = await manager.verify_code(account_id, "55555")
    assert ok is False
    assert "Request a login code" in message


async def test_db_is_reachable():
    from app.db import engine

    async with engine.connect() as conn:
        await conn.execute(text("select 1"))
