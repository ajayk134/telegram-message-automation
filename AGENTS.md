# AGENTS.md

Concise guidance for coding agents working in this repository.

## What this is

Self-hosted, single-admin Telegram campaign manager.
`backend/` = FastAPI + SQLAlchemy(async) + Telethon. `frontend/` = React/Vite/TS/Tailwind.
`deploy/` = systemd + nginx. `scripts/deploy.sh` = idempotent production deploy.

## Golden rules

1. **Never** log, return, or commit: API hashes, OTP codes, 2FA passwords, session
   files, `DATABASE_URL`, tokens, `.env`, databases. Use the existing redaction
   filter and `serializers.account_out` for account data.
2. **Never bypass Telegram limits.** On `FloodWaitError` set `flood_until` and
   reschedule; do not retry early or loop.
3. **Never auto-join** groups. Joining requires `join_authorized` on the group.
4. Duplicate sends are prevented by the partial unique index `uq_active_send_job`;
   keep job creation inside a nested transaction and tolerate `IntegrityError`.
5. Secrets come from Doppler only (env vars via `app/config.py`). No hardcoding.

## Where things live

- Config / env vars: `backend/app/config.py`
- DB models & indexes: `backend/app/models.py`
- Scheduler: `backend/app/services/scheduler.py`
- Telethon manager + per-account worker: `backend/app/telegram/manager.py`
- Auth/session/CSRF: `backend/app/security.py`, `backend/app/routers/auth.py`
- API routers: `backend/app/routers/`
- Frontend API client + types: `frontend/src/api.ts`, `frontend/src/types.ts`

## Definition of done

- `cd backend && SESSIONS_DIR=/tmp/tgc-sessions .venv/bin/python -m pytest -q` passes.
- `cd frontend && npm run build` succeeds (TypeScript strict, no errors).
- No secrets or generated artifacts staged in git.
- Platform-specific rules: see `.github/instructions/`. Agent routing: `.github/copilot-instructions.md`.
