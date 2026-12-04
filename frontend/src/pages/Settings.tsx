import { useMemo } from "react";
import { Check, KeyRound, Monitor, Moon, Server, Settings2, ShieldCheck, Sun, UserRound, Users } from "lucide-react";
import { api } from "../api";
import { useApp } from "../store";
import { usePolling } from "../lib/hooks";
import { Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Separator } from "../components/ui/base";
import { PageHeader, SectionLabel, Spinner } from "../components/ui/nav";
import type { Account } from "../types";
import { fmtDate } from "../utils";

interface SettingsData { default_timezone: string; app_env: string; app_base_url: string; scheduler_tick_seconds: number }
interface StatusData { server_time: string; accounts_connected: number; campaigns_running: number; jobs_pending: number }

export default function Settings() {
  const { admin, theme, setTheme, logout } = useApp();
  const settings = usePolling<SettingsData>(() => api.get("/api/settings"), 60000);
  const status = usePolling<StatusData>(() => api.get("/api/status"), 15000);
  const accounts = usePolling<Account[]>(() => api.get("/api/accounts"), 30000);

  const health = useMemo(() => {
    const list = accounts.data ?? [];
    return {
      total: list.length,
      connected: list.filter((a) => a.status === "connected").length,
      restricted: list.filter((a) => a.flood_until && new Date(a.flood_until) > new Date()).length,
      errored: list.filter((a) => a.status === "error").length,
    };
  }, [accounts.data]);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Instance" title="Settings" description="Appearance, runtime configuration and security posture." icon={<Settings2 className="h-5 w-5" />} actions={<Button variant="outline" onClick={logout}>Sign out</Button>} />

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Appearance</CardTitle><CardDescription>Theme applies instantly and is remembered on this device.</CardDescription></CardHeader>
          <CardContent className="grid grid-cols-2 gap-3">
            {[{ key: "light" as const, label: "Light", icon: Sun, hint: "Paper & teal" }, { key: "dark" as const, label: "Dark", icon: Moon, hint: "Ink & signal" }].map((opt) => (
              <button key={opt.key} onClick={() => setTheme(opt.key)} className={`relative overflow-hidden rounded-xl border p-4 text-left transition ${theme === opt.key ? "border-primary bg-primary-soft" : "border-border hover:bg-muted/50"}`}>
                <div className={`mb-3 h-12 rounded-lg border ${opt.key === "dark" ? "border-white/10 bg-[#0f1c1c]" : "border-black/5 bg-[#f4faf9]"}`}>
                  <div className={`m-2 h-2 w-10 rounded-full ${opt.key === "dark" ? "bg-brand-400" : "bg-brand-600"}`} />
                  <div className={`mx-2 h-1.5 w-14 rounded-full ${opt.key === "dark" ? "bg-white/20" : "bg-black/10"}`} />
                </div>
                <div className="flex items-center gap-2"><opt.icon className="h-4 w-4" /><span className="text-[13px] font-medium">{opt.label}</span>{theme === opt.key && <Check className="ml-auto h-4 w-4 text-primary" />}</div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{opt.hint}</p>
              </button>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Session</CardTitle><CardDescription>Single-administrator instance.</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-soft font-display text-sm font-semibold uppercase text-primary">{(admin?.username ?? "A").slice(0, 2)}</div>
              <div><p className="text-[13px] font-medium">{admin?.username}</p><p className="text-[11px] text-muted-foreground">Administrator · no public registration</p></div>
            </div>
            <Separator />
            <div className="flex items-center justify-between text-[13px]"><span className="text-muted-foreground">Server time</span><span className="font-medium">{status.data ? fmtDate(status.data.server_time) : "—"}</span></div>
            <div className="flex items-center justify-between text-[13px]"><span className="text-muted-foreground">Environment</span><Badge variant="success">{settings.data?.app_env ?? "—"}</Badge></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Runtime</CardTitle><CardDescription>Injected from Doppler at startup.</CardDescription></CardHeader>
          <CardContent>
            {!settings.data ? <div className="flex h-20 items-center justify-center text-primary"><Spinner /></div> : (
              <dl className="space-y-3 text-[13px]">
                <div className="flex justify-between gap-4"><dt className="shrink-0 text-muted-foreground">Base URL</dt><dd className="min-w-0 break-all text-right font-medium">{settings.data.app_base_url}</dd></div>
                <div className="flex justify-between"><dt className="text-muted-foreground">Default timezone</dt><dd className="font-medium">{settings.data.default_timezone}</dd></div>
                <div className="flex justify-between"><dt className="text-muted-foreground">Scheduler tick</dt><dd className="font-medium tabular">{settings.data.scheduler_tick_seconds}s</dd></div>
                <div className="flex justify-between"><dt className="text-muted-foreground">Pending jobs</dt><dd className="font-medium tabular">{status.data?.jobs_pending ?? 0}</dd></div>
                <div className="flex justify-between"><dt className="text-muted-foreground">Running campaigns</dt><dd className="font-medium tabular">{status.data?.campaigns_running ?? 0}</dd></div>
              </dl>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Users className="h-4 w-4" /> Telegram integration</CardTitle><CardDescription>Account and session health.</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-muted/60 p-3"><p className="font-display text-lg font-semibold tabular">{health.total}</p><p className="text-[11px] text-muted-foreground">accounts</p></div>
              <div className="rounded-lg bg-muted/60 p-3"><p className="font-display text-lg font-semibold tabular text-success">{health.connected}</p><p className="text-[11px] text-muted-foreground">connected</p></div>
              <div className="rounded-lg bg-muted/60 p-3"><p className="font-display text-lg font-semibold tabular text-warning">{health.restricted}</p><p className="text-[11px] text-muted-foreground">restricted</p></div>
            </div>
            {health.errored > 0 && <Alert variant="destructive"><AlertTitle>Account errors</AlertTitle><AlertDescription>{health.errored} account(s) need reconnection.</AlertDescription></Alert>}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="h-4 w-4" /> Security & data</CardTitle><CardDescription>How this instance protects credentials and Telegram sessions.</CardDescription></CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            {[
              { icon: KeyRound, title: "Secrets in Doppler", text: "Credentials are injected at runtime — never stored in the app or UI." },
              { icon: ShieldCheck, title: "Encrypted at rest", text: "Telegram API hashes are encrypted; OTP codes and 2FA passwords are never stored." },
              { icon: Monitor, title: "Session files", text: "Telethon sessions live on persistent storage with 0600 permissions." },
              { icon: Server, title: "Rate-limit safe", text: "FloodWait restrictions are respected and jobs resume automatically." },
            ].map((item) => (
              <div key={item.title} className="flex gap-3 rounded-xl border border-border p-3">
                <item.icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div><p className="text-[13px] font-medium">{item.title}</p><p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">{item.text}</p></div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="flex items-center justify-between rounded-xl border border-border bg-card px-4 py-3">
        <div className="flex items-center gap-2 text-[13px] text-muted-foreground"><UserRound className="h-4 w-4" /> Signed in as <span className="font-medium text-foreground">{admin?.username}</span></div>
        <Button variant="outline" onClick={logout}>Sign out</Button>
      </div>
    </div>
  );
}