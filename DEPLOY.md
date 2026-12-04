# DEPLOY.md — Oracle VM production deployment

Target: Oracle Linux 9 VM, native systemd service + nginx + Let's Encrypt.
Production URL: `https://telegram-message-automation.duckdns.org`

## 1. Host prerequisites

| Component | Purpose |
|-----------|---------|
| PostgreSQL 16 | application database |
| Python 3.9+ | backend runtime |
| Node 20+ | frontend build |
| nginx | TLS termination + static hosting |
| certbot | Let's Encrypt certificates |
| Doppler CLI | runtime secret injection |

## 2. PostgreSQL

```bash
sudo -u postgres psql <<'SQL'
CREATE ROLE tgcampaign LOGIN PASSWORD '<DB_PASSWORD>';
CREATE DATABASE tgcampaign OWNER tgcampaign;
SQL
```

## 3. Doppler secrets

Project `telegram-campaign`, config `prd`:

```
APP_ENV=production
APP_BASE_URL=https://telegram-message-automation.duckdns.org
DATABASE_URL=postgresql+asyncpg://tgcampaign:<DB_PASSWORD>@127.0.0.1:5432/tgcampaign
SECRET_KEY=<random 48 bytes hex>          # also derives the at-rest encryption key
ADMIN_USERNAME=admin
ADMIN_PASSWORD=<strong password>
SESSION_TTL_HOURS=168
COOKIE_SECURE=true
JOIN_INTERVAL_SECONDS=900                 # min spacing between joins per account
ACTIVITY_RETENTION_DAYS=30                # seed for activity-log retention (admin-editable in Settings; 0 = keep forever)
SESSIONS_DIR=/var/lib/telegram-campaign/sessions
DEFAULT_TIMEZONE=UTC
DEFAULT_TELEGRAM_API_ID=<optional default>
DEFAULT_TELEGRAM_API_HASH=<optional default>
```

Create a **service token** scoped to this config and store it root-only:

```bash
sudo mkdir -p /etc/telegram-campaign
sudo sh -c 'printf "DOPPLER_TOKEN=%s\n" "<service-token>" > /etc/telegram-campaign/doppler.env'
sudo chmod 600 /etc/telegram-campaign/doppler.env
```

## 4. Deploy

```bash
sudo bash scripts/deploy.sh
```

The script builds the frontend, syncs to `/opt/telegram-campaign`, installs the
systemd unit, reloads nginx and waits for `/api/health`.

## 5. TLS certificate

ACME HTTP-01 is served through nginx webroot `/var/www/certbot`:

```bash
sudo certbot certonly --webroot -w /var/www/certbot \
  -d telegram-message-automation.duckdns.org --non-interactive --agree-tos
```

`certbot-renew.timer` renews automatically; nginx needs no reload hook because it
reads the live symlink paths in the vhost.

## 6. Operations

```bash
systemctl status tgcampaign        # service health
journalctl -u tgcampaign -f        # logs (secrets are redacted)
systemctl restart tgcampaign       # restart
```

- Sessions: `/var/lib/telegram-campaign/sessions` (owned by `tgcampaign`, mode 0700).
- Persistence: configurations, campaigns, schedules, jobs and analytics live in
  PostgreSQL; the scheduler recreates in-flight work after a restart.
- FloodWait: restrictions are persisted and jobs are rescheduled, never bypassed.
