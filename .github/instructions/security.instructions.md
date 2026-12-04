# Security instructions

Single-admin system; treat every secret as production-critical.

## Secrets

- Source of truth is **Doppler** (`telegram-campaign` / `prd`); read via
  `app/config.py`. Never hardcode or commit secrets.
- `SECRET_KEY` also derives the Fernet key used to encrypt API hashes
  (`app/crypto.py`). Rotating it invalidates stored API hashes.
- Git-ignored: `.env`, `*.session`, `*.session-journal`, `node_modules`, `dist`,
  databases, tokens.

## Never expose or log

- Telegram API hashes, OTP codes, 2FA passwords, session contents.
- Account API hashes: use `serializers.account_out` (masked phone only).
- `logging_conf.RedactionFilter` is a safety net, not a licence to log secrets.
- Log Telegram exceptions as their type name, not their payload.

## Auth

- bcrypt hashing (`security.hash_password`); server-side sessions keyed by a
  hashed token; HttpOnly + Secure + SameSite=Lax cookie.
- Every mutating request requires `X-CSRF-Token` matching the session
  (`require_csrf`). Login is rate-limited and edge-limited in nginx.
- No public registration or multi-user permissions.

## Telegram etiquette

- Respect `FloodWaitError` exactly (persist `flood_until`, reschedule, no early retry).
- Joining groups requires explicit `join_authorized`; never auto-join.
- Validate group links before use; handle private invite links without logging them.

## API hygiene

- Pydantic validation on all inputs; constrain numeric ranges.
- Generic error bodies for unexpected exceptions (no stack traces to clients).
- Security headers set in `main.py` and nginx.
