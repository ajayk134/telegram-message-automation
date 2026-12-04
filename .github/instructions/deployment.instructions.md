# Deployment instructions

Native systemd + nginx + Let's Encrypt on Oracle Linux. Production URL:
`https://telegram-message-automation.duckdns.org`.

## Layout

| Path | Purpose |
|------|---------|
| `/opt/telegram-campaign` | deployed code + venv + `frontend/dist` |
| `/var/lib/telegram-campaign/sessions` | Telethon sessions (owner `tgcampaign`, 0700) |
| `/etc/telegram-campaign/doppler.env` | `DOPPLER_TOKEN=...` (root 600) |
| `/etc/systemd/system/tgcampaign.service` | service unit |
| `/etc/nginx/conf.d/telegram-campaign.conf` | vhost |

## Deploy

```bash
sudo bash scripts/deploy.sh
```

Builds the frontend, rsyncs to `/opt/telegram-campaign` (excludes `.venv`,
`node_modules`, `.git`), installs the unit, reloads nginx, waits for health.

## Rules

- Secrets only in Doppler; the unit injects them with `doppler run` using
  `DOPPLER_TOKEN` from the root-only env file. Never pass tokens on the command line.
- Do not modify unrelated services/vhosts on the VM (`examdump*.conf`, `youpi-pg.conf`).
- App runs as unprivileged `tgcampaign` with `ProtectSystem=full`, `ProtectHome=true`,
  `NoNewPrivileges=true`; only `/var/lib/telegram-campaign` is writable.
- Service and nginx are enabled for boot; `certbot-renew.timer` handles TLS renewal.
- Verify after deploy: `curl -fsS https://<host>/api/health` and
  `journalctl -u tgcampaign -n 50`.

## Frontend serving

nginx serves `frontend/dist`; `/api/` proxies to `127.0.0.1:8765`. Login is
edge rate-limited (`tgc_login`).
