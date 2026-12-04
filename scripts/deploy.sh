#!/usr/bin/env bash
# Idempotent production deploy for the Telegram Campaign Manager on Oracle Linux.
#
# Prerequisites (one-time, see DEPLOY.md):
#   * PostgreSQL role/database created
#   * Doppler project `telegram-campaign` (config `prd`) populated
#   * /etc/telegram-campaign/doppler.env containing DOPPLER_TOKEN=...  (chmod 600)
#   * system user `tgcampaign`
#
# Usage:  sudo bash scripts/deploy.sh
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="/opt/telegram-campaign"
DATA_DIR="/var/lib/telegram-campaign"
SERVICE_USER="tgcampaign"

echo "==> Building frontend"
cd "${REPO_DIR}/frontend"
npm ci --no-audit --no-fund
npm run build

echo "==> Syncing application to ${APP_DIR}"
id "${SERVICE_USER}" >/dev/null 2>&1 || useradd --system --home-dir "${APP_DIR}" --shell /sbin/nologin "${SERVICE_USER}"
mkdir -p "${APP_DIR}" "${DATA_DIR}/sessions"
if command -v rsync >/dev/null; then
  rsync -a --delete \
    --exclude 'backend/.venv' --exclude 'frontend/node_modules' --exclude '.git' \
    "${REPO_DIR}/" "${APP_DIR}/"
else
  rm -rf "${APP_DIR}/backend" "${APP_DIR}/frontend"
  cp -a "${REPO_DIR}/backend" "${REPO_DIR}/frontend" "${APP_DIR}/"
  rm -rf "${APP_DIR}/backend/.venv" "${APP_DIR}/frontend/node_modules"
fi

echo "==> Ensuring Python virtualenv"
if [ ! -x "${APP_DIR}/backend/.venv/bin/python" ]; then
  python3 -m venv "${APP_DIR}/backend/.venv"
fi
"${APP_DIR}/backend/.venv/bin/pip" install --upgrade pip -q
"${APP_DIR}/backend/.venv/bin/pip" install -r "${APP_DIR}/backend/requirements.txt" -q

echo "==> Applying permissions"
chown -R root:"${SERVICE_USER}" "${APP_DIR}"
chmod -R go-w "${APP_DIR}"
chown -R "${SERVICE_USER}:${SERVICE_USER}" "${DATA_DIR}"
chmod 750 "${DATA_DIR}" && chmod 700 "${DATA_DIR}/sessions"

echo "==> Installing systemd unit"
install -m 644 "${REPO_DIR}/deploy/tgcampaign.service" /etc/systemd/system/tgcampaign.service
systemctl daemon-reload
systemctl enable tgcampaign.service
systemctl restart tgcampaign.service

echo "==> Installing nginx vhost"
install -m 644 "${REPO_DIR}/deploy/nginx-telegram-campaign.conf" /etc/nginx/conf.d/telegram-campaign.conf
nginx -t
systemctl reload nginx

echo "==> Waiting for health"
for i in $(seq 1 20); do
  if curl -fsS http://127.0.0.1:8765/api/health >/dev/null 2>&1; then
    echo "Deploy OK: $(curl -fsS http://127.0.0.1:8765/api/health)"
    exit 0
  fi
  sleep 2
done
echo "Health check failed" >&2
systemctl status tgcampaign.service --no-pager || true
exit 1
