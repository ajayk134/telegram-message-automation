"""Helpers to parse/normalise Telegram group links."""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Optional

_INVITE_RE = re.compile(r"(?:t\.me|telegram\.me)/(?:joinchat/)?\+?([A-Za-z0-9_-]{10,})")
_USERNAME_RE = re.compile(r"(?:t\.me|telegram\.me)/@?([A-Za-z0-9_]{4,})")
_AT_RE = re.compile(r"^@?([A-Za-z0-9_]{4,})$")


@dataclass
class ParsedLink:
    kind: str  # "invite" | "username" | "invalid"
    value: Optional[str] = None


def parse_link(raw: str) -> ParsedLink:
    v = (raw or "").strip()
    if not v:
        return ParsedLink("invalid")

    invite = _INVITE_RE.search(v)
    if invite and ("+" in v or "joinchat" in v):
        return ParsedLink("invite", invite.group(1))

    username = _USERNAME_RE.search(v)
    if username:
        return ParsedLink("username", username.group(1))

    if v.startswith("@"):
        m = _AT_RE.match(v)
        if m:
            return ParsedLink("username", m.group(1))

    # Bare username fallback.
    m = _AT_RE.match(v)
    if m:
        return ParsedLink("username", m.group(1))
    return ParsedLink("invalid")


def display_link(parsed: ParsedLink, raw: str) -> str:
    if parsed.kind == "username":
        return f"@{parsed.value}"
    if parsed.kind == "invite":
        return f"https://t.me/+{parsed.value}"
    return raw
