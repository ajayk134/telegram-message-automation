# Copilot instructions

Single-admin, self-hosted Telegram campaign manager. FastAPI + Telethon backend,
React/Vite/Tailwind frontend, PostgreSQL, deployed via systemd + nginx.

## Routing

- Backend / API / scheduler / Telegram workers → `.github/instructions/backend.instructions.md`
- UI / React / Tailwind / charts → `.github/instructions/frontend.instructions.md`
- Auth, secrets, validation, logging → `.github/instructions/security.instructions.md`
- Deployment, Doppler, nginx, systemd → `.github/instructions/deployment.instructions.md`
- Repository-wide agent rules → `AGENTS.md`

## Always

- Keep Python 3.9 compatible: use `Optional[X]`, never `X | None`, in SQLAlchemy
  model annotations (SQLAlchemy cannot de-stringify PEP 604 unions on 3.9).
- Run backend tests and the frontend build before finishing.
- Prefer small, targeted changes; match surrounding style.
- Never commit secrets, `.env`, `*.session`, databases, `node_modules`, or `dist`.

## Never

- Log or return API hashes, OTPs, 2FA passwords or session contents.
- Bypass or retry early against Telegram FloodWait.
- Auto-join groups without explicit `join_authorized`.
