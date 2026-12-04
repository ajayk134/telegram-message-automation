"""Application configuration loaded from environment (Doppler in production)."""
from __future__ import annotations

import os
from functools import lru_cache
from typing import List

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", case_sensitive=False)

    app_env: str = Field("development", alias="APP_ENV")
    app_base_url: str = Field("http://localhost:5173", alias="APP_BASE_URL")
    log_level: str = Field("INFO", alias="LOG_LEVEL")

    database_url: str = Field("postgresql+asyncpg://tgcampaign:tgcampaign@127.0.0.1:5432/tgcampaign", alias="DATABASE_URL")

    secret_key: str = Field("dev-insecure-secret-change-me", alias="SECRET_KEY")
    admin_username: str = Field("admin", alias="ADMIN_USERNAME")
    admin_password: str = Field("admin", alias="ADMIN_PASSWORD")
    session_ttl_hours: int = Field(168, alias="SESSION_TTL_HOURS")
    cookie_secure: bool = Field(True, alias="COOKIE_SECURE")
    cookie_name: str = Field("tgc_session", alias="COOKIE_NAME")

    sessions_dir: str = Field("/var/lib/telegram-campaign/sessions", alias="SESSIONS_DIR")
    default_timezone: str = Field("UTC", alias="DEFAULT_TIMEZONE")
    default_telegram_api_id: int | None = Field(None, alias="DEFAULT_TELEGRAM_API_ID")
    default_telegram_api_hash: str | None = Field(None, alias="DEFAULT_TELEGRAM_API_HASH")

    scheduler_tick_seconds: int = Field(3, alias="SCHEDULER_TICK_SECONDS")
    # Default activity-log retention (days). 0 keeps logs forever. Admins can
    # override this from Settings; this value seeds the initial policy.
    activity_retention_days: int = Field(30, alias="ACTIVITY_RETENTION_DAYS")
    # Minimum spacing between join operations per account (Telegram safety).
    join_interval_seconds: int = Field(900, alias="JOIN_INTERVAL_SECONDS")
    cors_origins: List[str] = Field(default_factory=list, alias="CORS_ORIGINS")

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split_origins(cls, v):
        if isinstance(v, str):
            return [o.strip() for o in v.split(",") if o.strip()]
        return v

    @property
    def is_production(self) -> bool:
        return self.app_env.lower() in ("production", "prod")


@lru_cache
def get_settings() -> Settings:
    return Settings()


def bootstrap_env_aliases() -> None:
    """Support a few common alternate variable names without hardcoding secrets."""
    if not os.environ.get("DATABASE_URL") and os.environ.get("TG_DATABASE_URL"):
        os.environ["DATABASE_URL"] = os.environ["TG_DATABASE_URL"]


settings = get_settings()
