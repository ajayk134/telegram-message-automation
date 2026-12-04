import { api } from "../api";
import { Card, Spinner, Toggle, usePolling } from "../components/ui";
import { useApp } from "../store";

interface SettingsData {
  default_timezone: string;
  app_env: string;
  app_base_url: string;
  scheduler_tick_seconds: number;
}

export default function Settings() {
  const { theme, toggleTheme, admin } = useApp();
  const settings = usePolling<SettingsData>(() => api.get("/api/settings"), 60000);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Settings</h1>
        <p className="text-sm text-slate-400">Instance configuration and preferences</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-4 text-sm font-semibold">Application</h2>
          {!settings.data ? (
            <div className="flex h-24 items-center justify-center text-brand-600"><Spinner /></div>
          ) : (
            <dl className="space-y-3 text-sm">
              <div className="flex justify-between"><dt className="text-slate-400">Environment</dt><dd className="font-medium">{settings.data.app_env}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-400">Base URL</dt><dd className="font-medium">{settings.data.app_base_url}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-400">Default timezone</dt><dd className="font-medium">{settings.data.default_timezone}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-400">Scheduler tick</dt><dd className="font-medium">{settings.data.scheduler_tick_seconds}s</dd></div>
            </dl>
          )}
        </Card>

        <Card>
          <h2 className="mb-4 text-sm font-semibold">Preferences</h2>
          <div className="space-y-4 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Signed in as</span>
              <span className="font-medium">{admin?.username}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Dark theme</span>
              <Toggle checked={theme === "dark"} onChange={toggleTheme} label={theme === "dark" ? "On" : "Off"} />
            </div>
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <h2 className="mb-3 text-sm font-semibold">Security &amp; secrets</h2>
          <ul className="list-inside list-disc space-y-1.5 text-sm text-slate-500 dark:text-slate-400">
            <li>All credentials and deployment secrets are stored in Doppler and injected at runtime.</li>
            <li>Telegram API hashes are encrypted at rest; OTP codes and 2FA passwords are never stored.</li>
            <li>Telethon session files live on persistent storage with restricted permissions (0600).</li>
            <li>FloodWait restrictions are always respected — the app never bypasses Telegram limits.</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
