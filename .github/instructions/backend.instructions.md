# Backend instructions

FastAPI + SQLAlchemy 2 (async) + asyncpg + Telethon. Entry point `backend/app/main.py`.

## Conventions

- Python 3.9: use `Optional[...]`/`List[...]` from `typing` in ORM `Mapped[...]`
  annotations. `Mapped[str | None]` breaks SQLAlchemy on 3.9.
- Routers live in `backend/app/routers/`; add them to `main.py`.
- All mutating endpoints depend on `require_csrf`. Read endpoints also take
  `require_csrf` for consistent session handling.
- Validate input with Pydantic schemas in `backend/app/schemas.py`; constrain
  numbers with `Field(ge=..., le=...)` and normalise links/phones/time with validators.
- Serialize models through explicit dicts/`ORMModel`; never expose `api_hash_enc`.

## Database

- Models in `backend/app/models.py`; tables auto-created by `init_db()`.
- Per-account isolation: `telegram_accounts` owns `messages`, `group_targets`,
  `campaigns`. Campaign↔group delivery state lives in `campaign_targets`.
- `SendJob` is the persistent queue; the partial unique index `uq_active_send_job`
  prevents duplicate active sends. Create jobs inside `async with db.begin_nested()`
  and `continue` on `IntegrityError`.

## Scheduler & workers

- `backend/app/services/scheduler.py` ticks every `SCHEDULER_TICK_SECONDS`, honours
  operating hours (per-campaign timezone) and daily limits, and enqueues jobs.
- `backend/app/telegram/manager.py` runs one `AccountWorker` per connected account.
  All Telethon calls for an account go through `manager.lock(account_id)`.
- FloodWait: set `flood_until` and reschedule; never retry before expiry.
- Record user-visible events with `app.activity.record(...)`.

## Testing

```bash
cd backend && SESSIONS_DIR=/tmp/tgc-sessions .venv/bin/python -m pytest -q
```
