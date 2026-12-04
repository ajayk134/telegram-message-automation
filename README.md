# Telegram Campaign Manager

Self-hosted, single-admin dashboard for managing Telegram messaging campaigns
across multiple accounts. Built on Telethon (async MTProto) with a FastAPI
backend and a React + Tailwind admin UI.

- **Frontend:** React 19 + Vite + TypeScript + Tailwind CSS v4 + Radix UI + TanStack Table + Recharts
- **Backend:** FastAPI + SQLAlchemy 2 (async) + asyncpg + Telethon
- **Database:** PostgreSQL 16
- **Scheduler:** persistent DB-backed scheduler (survives restarts)
- **Workers:** one isolated asyncio worker per Telegram account
- **Secrets:** Doppler (injected at runtime via systemd)

## Features

- Single-admin authentication (bcrypt + server-side sessions + CSRF).
- Multiple Telegram accounts, each with independent configuration and worker.
- OTP + 2FA login flow; per-account Telethon `.session` files on persistent storage.
- Campaigns: multiple messages, multiple groups, frequency, scheduling, operating
  hours, daily limits, random selection/order, start/pause/resume/stop.
- Campaign automation: defer the first send to a scheduled date/time, cap sends
  per group (finite campaigns auto-complete once every group reaches the cap),
  plus global pause/resume/stop across all campaigns and bulk table actions.
- Bulk operations: add many group links at once to one or many accounts, and
  create a global campaign for all/selected accounts (materialised per account).
- Campaign workspace: filters, per-campaign detail (messages, groups, deliveries,
  activity, quota progress), duplication, and batch-level start/pause/stop.
- Deliveries monitor: live queue and delivery report per job, categorised errors
  (rate limit / membership / auth / network), single and bulk retry with
  duplicate-send protection, CSV export and 5s live refresh.
- Campaign templates, draft autosave, account health & FloodWait warnings,
  one-click reconnect-all, CSV export, and a keyboard command palette.
- Message composer supports multi-line text and Markdown formatting
  (`**bold**`, `__italic__`, `~~strike~~`, `` `code` ``); messages are delivered
  with Telegram formatting and line breaks intact.
- Group management: membership checks, authorized joining, private invite handling,
  and full FloodWait respect (never bypassed). Joins are queued idempotently and
  automatically paced (default `JOIN_INTERVAL_SECONDS=900`, i.e. one per 15 min
  per account) so bulk joins never burst.
- Duplicate-send prevention via a partial unique index on active jobs.
- Analytics dashboard with daily/weekly/monthly charts, per-account and per-group stats.
- Activity logs and error history.

## Repository layout

```
backend/            FastAPI app, models, scheduler, Telegram workers, tests
frontend/           React admin dashboard (Vite build -> frontend/dist)
deploy/             systemd unit + nginx vhost templates
scripts/deploy.sh   idempotent production deploy
```

## Local development

```bash
# backend
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt -r requirements-dev.txt
doppler run --project telegram-campaign --config prd -- \
  .venv/bin/uvicorn app.main:app --reload --port 8765

# frontend
cd frontend
npm install
npm run dev        # proxies /api to 127.0.0.1:8765
```

## Tests

```bash
cd backend && SESSIONS_DIR=/tmp/tgc-sessions .venv/bin/python -m pytest -q
```

## Production

See [DEPLOY.md](DEPLOY.md). Deployment is native systemd + nginx with HTTPS.

## Security notes

- API hashes are encrypted at rest; OTPs, 2FA passwords and session contents are
  never logged or returned to the UI.
- All mutating API requests require a per-session CSRF token.
- Secrets live in Doppler only; `.env`, `*.session`, databases and build output
  are git-ignored.
