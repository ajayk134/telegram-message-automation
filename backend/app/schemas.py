"""Pydantic request/response schemas (input validation + safe serialization)."""
from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any, List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
PHONE_RE = re.compile(r"^\+?[0-9]{6,16}$")


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# --------------------------------------------------------------------------- auth
class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=256)


class AdminOut(ORMModel):
    id: int
    username: str


class MeResponse(BaseModel):
    admin: AdminOut
    csrf_token: str


# --------------------------------------------------------------------------- accounts
def _validate_time(value: str) -> str:
    if not TIME_RE.match(value or ""):
        raise ValueError("Time must be HH:MM (24h)")
    return value


def _ensure_aware(value: Optional[datetime]) -> Optional[datetime]:
    """Attach UTC to naive datetimes so scheduler comparisons never mix tz."""
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


class AccountCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone: str
    api_id: Optional[int] = Field(default=None, ge=1, le=2_147_483_647)
    api_hash: Optional[str] = Field(default=None, min_length=8, max_length=128)
    enabled: bool = True

    @field_validator("phone")
    @classmethod
    def _phone(cls, v: str) -> str:
        v = (v or "").strip().replace(" ", "").replace("-", "")
        if not PHONE_RE.match(v):
            raise ValueError("Invalid phone number")
        return v

    @field_validator("api_hash")
    @classmethod
    def _hash(cls, v):
        if v is not None and not re.fullmatch(r"[A-Za-z0-9]{8,128}", v):
            raise ValueError("Invalid API hash format")
        return v


class AccountUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    enabled: Optional[bool] = None


class AccountOut(BaseModel):
    id: int
    name: str
    phone_masked: str
    api_id: int
    status: str
    connected: bool
    enabled: bool
    tg_username: Optional[str] = None
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    last_error: Optional[str] = None
    last_connected_at: Optional[datetime] = None
    flood_until: Optional[datetime] = None
    created_at: datetime


class CodeRequest(BaseModel):
    pass


class SendCodeRequest(BaseModel):
    force_sms: bool = False


class CodeVerifyRequest(BaseModel):
    code: str = Field(min_length=3, max_length=12)


class PasswordVerifyRequest(BaseModel):
    password: str = Field(min_length=1, max_length=256)


# --------------------------------------------------------------------------- messages
class MessageCreate(BaseModel):
    text: str = Field(min_length=1, max_length=4096)
    weight: int = Field(default=1, ge=1, le=100)
    enabled: bool = True


class MessageUpdate(BaseModel):
    text: Optional[str] = Field(default=None, min_length=1, max_length=4096)
    weight: Optional[int] = Field(default=None, ge=1, le=100)
    enabled: Optional[bool] = None


class MessageOut(ORMModel):
    id: int
    account_id: int
    text: str
    weight: int
    enabled: bool
    created_at: datetime


# --------------------------------------------------------------------------- groups
class GroupCreate(BaseModel):
    link: str = Field(min_length=3, max_length=512)
    join_authorized: bool = False

    @field_validator("link")
    @classmethod
    def _link(cls, v: str) -> str:
        v = (v or "").strip()
        if not (v.startswith("@") or "t.me/" in v or v.startswith("+") or v.startswith("https://")):
            raise ValueError("Provide a public link, @username, or private invite link")
        return v


class BulkGroupCreate(BaseModel):
    """Add one or more group links to all accounts, or to a selected subset."""

    link: Optional[str] = Field(default=None, max_length=512)
    links: List[str] = Field(default_factory=list)
    account_ids: Optional[List[int]] = None
    join_authorized: bool = False

    @field_validator("links")
    @classmethod
    def _links(cls, v: List[str]) -> List[str]:
        # Keep every non-empty entry; the endpoint reports unusable links as
        # "skipped" so a single bad line never rejects the whole paste.
        return [x.strip() for x in v if (x or "").strip()]

    @field_validator("link")
    @classmethod
    def _link(cls, v):
        if v is not None:
            v = v.strip()
            if not (v.startswith("@") or "t.me/" in v or v.startswith("+") or v.startswith("https://")):
                raise ValueError("Provide a public link, @username, or private invite link")
        return v


class BulkCampaignCreate(BaseModel):
    """Create one campaign per account from shared messages and group links."""

    name: str = Field(min_length=1, max_length=160)
    account_ids: Optional[List[int]] = None
    messages: List[str] = Field(default_factory=list)
    group_links: List[str] = Field(default_factory=list)
    min_interval_seconds: int = Field(default=60, ge=5, le=86400)
    max_interval_seconds: int = Field(default=180, ge=5, le=172800)
    daily_limit: int = Field(default=50, ge=1, le=5000)
    operating_hours_start: str = "00:00"
    operating_hours_end: str = "23:59"
    timezone: str = Field(default="UTC", max_length=64)
    randomize_messages: bool = True
    randomize_order: bool = False
    auto_start: bool = False
    scheduled_start_at: Optional[datetime] = None
    max_sends_per_target: int = Field(default=0, ge=0, le=1_000_000)

    @field_validator("messages")
    @classmethod
    def _messages(cls, v: List[str]) -> List[str]:
        cleaned = [m.strip() for m in v if (m or "").strip()]
        if not cleaned:
            raise ValueError("At least one message is required")
        for m in cleaned:
            if len(m) > 4096:
                raise ValueError("Each message must be 4096 characters or fewer")
        return cleaned

    @field_validator("group_links")
    @classmethod
    def _links(cls, v: List[str]) -> List[str]:
        cleaned = [g.strip() for g in v if (g or "").strip()]
        if not cleaned:
            raise ValueError("At least one group link is required")
        return cleaned

    @field_validator("operating_hours_start", "operating_hours_end")
    @classmethod
    def _times(cls, v: str) -> str:
        return _validate_time(v)

    @field_validator("scheduled_start_at")
    @classmethod
    def _sched(cls, v):
        return _ensure_aware(v)


class GroupUpdate(BaseModel):
    join_authorized: Optional[bool] = None


class GroupOut(ORMModel):
    id: int
    account_id: int
    link: str
    kind: str
    tg_id: Optional[int] = None
    title: Optional[str] = None
    username: Optional[str] = None
    membership: str
    join_authorized: bool
    sent_count: int
    failed_count: int
    last_sent_at: Optional[datetime] = None
    last_checked_at: Optional[datetime] = None
    flood_until: Optional[datetime] = None
    last_error: Optional[str] = None


# --------------------------------------------------------------------------- campaigns
class CampaignCreate(BaseModel):
    account_id: int
    name: str = Field(min_length=1, max_length=160)
    message_ids: List[int] = Field(default_factory=list)
    group_ids: List[int] = Field(default_factory=list)
    min_interval_seconds: int = Field(default=60, ge=5, le=86400)
    max_interval_seconds: int = Field(default=180, ge=5, le=172800)
    daily_limit: int = Field(default=50, ge=1, le=5000)
    operating_hours_start: str = "00:00"
    operating_hours_end: str = "23:59"
    timezone: str = Field(default="UTC", max_length=64)
    randomize_messages: bool = True
    randomize_order: bool = False
    scheduled_start_at: Optional[datetime] = None
    max_sends_per_target: int = Field(default=0, ge=0, le=1_000_000)

    @field_validator("operating_hours_start", "operating_hours_end")
    @classmethod
    def _times(cls, v: str) -> str:
        return _validate_time(v)

    @field_validator("scheduled_start_at")
    @classmethod
    def _sched(cls, v):
        return _ensure_aware(v)


class CampaignUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=160)
    message_ids: Optional[List[int]] = None
    group_ids: Optional[List[int]] = None
    min_interval_seconds: Optional[int] = Field(default=None, ge=5, le=86400)
    max_interval_seconds: Optional[int] = Field(default=None, ge=5, le=172800)
    daily_limit: Optional[int] = Field(default=None, ge=1, le=5000)
    operating_hours_start: Optional[str] = None
    operating_hours_end: Optional[str] = None
    timezone: Optional[str] = Field(default=None, max_length=64)
    randomize_messages: Optional[bool] = None
    randomize_order: Optional[bool] = None
    scheduled_start_at: Optional[datetime] = None
    max_sends_per_target: Optional[int] = Field(default=None, ge=0, le=1_000_000)

    @field_validator("operating_hours_start", "operating_hours_end")
    @classmethod
    def _times(cls, v):
        return _validate_time(v) if v is not None else v

    @field_validator("scheduled_start_at")
    @classmethod
    def _sched(cls, v):
        return _ensure_aware(v)


class CampaignTemplateCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    description: Optional[str] = Field(default=None, max_length=500)
    messages: List[str] = Field(default_factory=list)
    group_links: List[str] = Field(default_factory=list)
    min_interval_seconds: int = Field(default=60, ge=5, le=86400)
    max_interval_seconds: int = Field(default=180, ge=5, le=172800)
    daily_limit: int = Field(default=50, ge=1, le=5000)
    operating_hours_start: str = "00:00"
    operating_hours_end: str = "23:59"
    timezone: str = Field(default="UTC", max_length=64)
    randomize_messages: bool = True
    randomize_order: bool = False
    max_sends_per_target: int = Field(default=0, ge=0, le=1_000_000)

    @field_validator("messages")
    @classmethod
    def _messages(cls, v: List[str]) -> List[str]:
        cleaned = [m.strip() for m in v if (m or "").strip()]
        if not cleaned:
            raise ValueError("At least one message is required")
        for m in cleaned:
            if len(m) > 4096:
                raise ValueError("Each message must be 4096 characters or fewer")
        return cleaned

    @field_validator("group_links")
    @classmethod
    def _links(cls, v: List[str]) -> List[str]:
        cleaned = [g.strip() for g in v if (g or "").strip()]
        if not cleaned:
            raise ValueError("At least one group link is required")
        return cleaned

    @field_validator("operating_hours_start", "operating_hours_end")
    @classmethod
    def _times(cls, v: str) -> str:
        return _validate_time(v)


class CampaignTemplateOut(BaseModel):
    id: int
    name: str
    description: Optional[str] = None
    config: dict
    created_at: datetime


class TemplateInstantiateRequest(BaseModel):
    account_ids: Optional[List[int]] = None
    name: Optional[str] = Field(default=None, max_length=160)
    auto_start: bool = False


class CampaignOut(BaseModel):
    id: int
    account_id: int
    account_name: str
    batch_id: Optional[str] = None
    name: str
    status: str
    min_interval_seconds: int
    max_interval_seconds: int
    daily_limit: int
    operating_hours_start: str
    operating_hours_end: str
    timezone: str
    randomize_messages: bool
    randomize_order: bool
    scheduled_start_at: Optional[datetime] = None
    max_sends_per_target: int = 0
    message_count: int
    group_count: int
    message_ids: List[int]
    group_ids: List[int]
    sent_count: int
    failed_count: int
    sent_today: int
    last_run_at: Optional[datetime] = None
    next_run_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    last_error: Optional[str] = None
    created_at: datetime


class CampaignTargetOut(BaseModel):
    group_id: int
    title: Optional[str] = None
    link: str
    membership: str
    enabled: bool
    sent_count: int
    failed_count: int
    last_sent_at: Optional[datetime] = None
    next_run_at: Optional[datetime] = None
    last_error: Optional[str] = None


# --------------------------------------------------------------------------- analytics / logs / settings
class OverviewStats(BaseModel):
    total_accounts: int
    connected_accounts: int
    total_campaigns: int
    active_campaigns: int
    paused_campaigns: int
    messages_sent: int
    messages_failed: int
    messages_pending: int
    sent_today: int
    failed_today: int
    total_groups: int
    groups_joined: int
    last_send_at: Optional[datetime] = None
    next_run_at: Optional[datetime] = None


class TimeseriesPoint(BaseModel):
    bucket: str
    sent: int
    failed: int


class AccountAnalytics(BaseModel):
    account_id: int
    name: str
    status: str
    sent: int
    failed: int
    pending: int


class GroupAnalytics(BaseModel):
    group_id: int
    title: Optional[str] = None
    link: str
    sent: int
    failed: int
    membership: str
    account_name: Optional[str] = None


class LogOut(ORMModel):
    id: int
    created_at: datetime
    level: str
    event: str
    message: str
    account_id: Optional[int] = None
    campaign_id: Optional[int] = None
    group_id: Optional[int] = None
    meta: Optional[dict[str, Any]] = None


class DeliveryOut(BaseModel):
    id: int
    campaign_id: int
    campaign_name: str
    account_id: int
    account_name: str
    group_id: int
    group_title: Optional[str] = None
    group_link: str
    message_preview: str
    status: str
    attempts: int
    error: Optional[str] = None
    scheduled_at: datetime
    sent_at: Optional[datetime] = None
    created_at: datetime


class DeliveryStats(BaseModel):
    sent: int
    failed: int
    pending: int
    sending: int
    total: int
    success_rate: int
    sent_last_hour: int
    failed_last_hour: int


class SettingsOut(BaseModel):
    default_timezone: str
    app_env: str
    app_base_url: str
    scheduler_tick_seconds: int
    activity_retention_days: int
    activity_count: int
    activity_oldest: Optional[datetime] = None


class SettingsUpdate(BaseModel):
    """Admin-editable instance settings."""

    activity_retention_days: Optional[int] = Field(default=None, ge=0, le=3650)


class ActivityPurgeRequest(BaseModel):
    """Optional scope for a manual activity-log clear.

    ``older_than_days=None`` clears everything; otherwise only rows older than
    that many days are removed.
    """

    older_than_days: Optional[int] = Field(default=None, ge=0)


class ActivityPurgeResult(BaseModel):
    deleted: int


class StatusOut(BaseModel):
    server_time: datetime
    accounts_connected: int
    campaigns_running: int
    jobs_pending: int
