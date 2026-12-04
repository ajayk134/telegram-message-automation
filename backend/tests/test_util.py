"""Unit tests for link parsing."""
from app.telegram.util import parse_link


def test_parse_username_at():
    p = parse_link("@my_channel")
    assert p.kind == "username"
    assert p.value == "my_channel"


def test_parse_username_url():
    p = parse_link("https://t.me/some_group")
    assert p.kind == "username"
    assert p.value == "some_group"


def test_parse_invite():
    p = parse_link("https://t.me/+AbCdEf123456")
    assert p.kind == "invite"
    assert p.value == "AbCdEf123456"


def test_parse_joinchat():
    p = parse_link("https://t.me/joinchat/AbCdEf123456")
    assert p.kind == "invite"


def test_parse_invalid():
    assert parse_link("not a link").kind == "invalid"
