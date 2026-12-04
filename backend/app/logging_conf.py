"""Logging setup with a redaction filter that keeps secrets out of logs."""
from __future__ import annotations

import logging
import re
import sys

from .config import settings

# Patterns that must never reach the log stream.
_SECRET_PATTERNS = [
    re.compile(r"(api[_-]?hash['\"\s:=]+)([A-Za-z0-9]{16,})", re.IGNORECASE),
    re.compile(r"(password['\"\s:=]+)(\S+)", re.IGNORECASE),
    re.compile(r"(phone_code_hash['\"\s:=]+)(\S+)", re.IGNORECASE),
    re.compile(r"(code['\"\s:=]+)(\d{3,})", re.IGNORECASE),
    re.compile(r"(session['\"\s:=]+)(\S+\.session)", re.IGNORECASE),
    re.compile(r"(postgresql(?:\+\w+)?://[^:]+:)([^@]+)(@)", re.IGNORECASE),
]

_REDACTED = "***REDACTED***"


class RedactionFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:  # noqa: A003
        try:
            msg = record.getMessage()
        except Exception:  # pragma: no cover - defensive
            return True
        redacted = msg
        for pat in _SECRET_PATTERNS:
            redacted = pat.sub(lambda m: m.group(1) + _REDACTED + (m.group(3) if m.lastindex and m.lastindex >= 3 else ""), redacted)
        if redacted != msg:
            record.msg = redacted
            record.args = ()
        return True


def configure_logging() -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
    handler.addFilter(RedactionFilter())

    root = logging.getLogger()
    root.handlers.clear()
    root.addHandler(handler)
    root.setLevel(settings.log_level.upper())

    # Telethon is very chatty at DEBUG and may include request payloads.
    logging.getLogger("telethon").setLevel(logging.WARNING)
    logging.getLogger("uvicorn.access").setLevel(logging.WARNING)
    logging.getLogger("sqlalchemy.engine").setLevel(logging.WARNING)
