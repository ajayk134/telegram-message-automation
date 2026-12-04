import { useNavigate } from "react-router-dom";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Clock,
  Send,
  Users,
  UsersRound,
  Zap,
} from "lucide-react";
import { api } from "../api";
import { Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, CardHeader, CardTitle } from "../components/ui/base";
import { EmptyState, PageHeader, Spinner, StatCard, StatusBadge } from "../components/ui/nav";
import { usePolling } from "../lib/hooks";
import type { Account, Campaign, LogEntry, Overview as OverviewData, TimeseriesPoint } from "../types";
import { fmtDate, fmtNextRun, fmtRelative } from "../utils";

export default function Overview() {
  const navigate = useNavigate();
  const overview = usePolling<OverviewData>(() => api.get("/api/analytics/overview"), 6000);
  const series = usePolling<TimeseriesPoint[]>(() => api.get("/api/analytics/timeseries?period=daily&days=14"), 20000);
  const logs = usePolling<LogEntry[]>(() => api.get("/api/logs?limit=7"), 6000);
  const accounts = usePolling<Account[]>(() => api.get("/api/accounts"), 10000);
  const campaigns = usePolling<Campaign[]>(() => api.get("/api/campaigns"), 10000);

  if (!overview.data) {
    return (
      <div className="flex h-72 items-center justify-center text-primary">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }

  const o = overview.data;
  const restricted = (accounts.data ?? []).filter(
    (a) => a.flood_until && new Date(a.flood_until) > new Date(),
  );
  const errored = (accounts.data ?? []).filter((a) => a.status === "error");
  const upcoming = (campaigns.data ?? [])
    .filter((c) => c.status === "running" && c.next_run_at)
    .sort((a, b) => new Date(a.next_run_at!).getTime() - new Date(b.next_run_at!).getTime())
    .slice(0, 4);
  const successRate = o.messages_sent + o.messages_failed > 0
    ? Math.round((o.messages_sent / (o.messages_sent + o.messages_failed)) * 100)
    : 100;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description="Live delivery health, schedule and account status across your workspace."
        icon={<Activity className="h-5 w-5" />}
        actions={
          <>
            <Button variant="outline" onClick={() => navigate("/accounts")}>
              <Users className="h-4 w-4" /> Add account
            </Button>
            <Button onClick={() => navigate("/campaigns")}>
              <Send className="h-4 w-4" /> New campaign
            </Button>
          </>
        }
      />

      {(o.total_accounts === 0 || errored.length > 0 || restricted.length > 0) && (
        <Alert variant={o.total_accounts === 0 ? "info" : restricted.length || errored.length ? "warning" : "info"}>
          <AlertTitle className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" />
            {o.total_accounts === 0
              ? "No Telegram accounts connected"
              : restricted.length
                ? "Telegram rate limits active"
                : "Account attention required"}
          </AlertTitle>
          <AlertDescription>
            {o.total_accounts === 0
              ? "Add a Telegram account and complete OTP login to start scheduling campaigns."
              : restricted.length
                ? `${restricted.length} account(s) are under FloodWait. Jobs will resume automatically when the restriction expires.`
                : `${errored.length} account(s) need reconnection. Open Telegram Accounts to review.`}
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">
        <StatCard label="Accounts" value={`${o.connected_accounts}/${o.total_accounts}`} hint="connected" icon={<Users className="h-4 w-4" />} tone="primary" />
        <StatCard label="Active campaigns" value={o.active_campaigns} hint={`${o.paused_campaigns} paused`} icon={<Send className="h-4 w-4" />} tone="success" animate />
        <StatCard label="Sent today" value={o.sent_today} hint={`${o.messages_sent.toLocaleString()} total`} icon={<Zap className="h-4 w-4" />} animate />
        <StatCard label="Pending" value={o.messages_pending} hint="in queue" icon={<Clock className="h-4 w-4" />} animate />
        <StatCard label="Failed today" value={o.failed_today} hint={`${o.messages_failed} total`} icon={<AlertTriangle className="h-4 w-4" />} tone={o.failed_today ? "danger" : "default"} animate />
        <StatCard label="Groups joined" value={`${o.groups_joined}/${o.total_groups}`} hint="members" icon={<UsersRound className="h-4 w-4" />} />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Delivery performance</CardTitle>
              <p className="text-xs text-muted-foreground">Sent vs failed · last 14 days</p>
            </div>
            <div className="flex gap-4 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-primary" /> Sent</span>
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-rose-500" /> Failed</span>
            </div>
          </CardHeader>
          <CardContent>
            <div className="h-72">
              {(series.data ?? []).length === 0 ? (
                <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-border">
                  <EmptyState icon={<Activity className="h-5 w-5" />} title="No delivery data yet" description="Metrics appear once campaigns start sending." />
                </div>
              ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={series.data || []} margin={{ left: -18, right: 8, top: 6 }}>
                  <defs>
                    <linearGradient id="ovSent" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--color-primary)" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="var(--color-primary)" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="ovFailed" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#f43f5e" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
                  <XAxis dataKey="bucket" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} stroke="var(--color-muted-foreground)" />
                  <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} stroke="var(--color-muted-foreground)" />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 12,
                      border: "1px solid var(--color-border)",
                      background: "var(--color-card)",
                      color: "var(--color-card-foreground)",
                      fontSize: 12,
                    }}
                  />
                  <Area type="monotone" dataKey="sent" stroke="var(--color-primary)" strokeWidth={2} fill="url(#ovSent)" />
                  <Area type="monotone" dataKey="failed" stroke="#f43f5e" strokeWidth={2} fill="url(#ovFailed)" />
                </AreaChart>
              </ResponsiveContainer>
              )}
            </div>
          </CardContent>
        </Card>

        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Schedule</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Last successful send</span>
                <span className="font-medium">{o.last_send_at ? fmtRelative(o.last_send_at) : "—"}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Next execution</span>
                <span className="font-medium">{o.next_run_at ? fmtNextRun(o.next_run_at) : "—"}</span>
              </div>
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">Success rate</span>
                  <span className="font-medium">{successRate}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${successRate}%` }} />
                </div>
              </div>
              {upcoming.length > 0 && (
                <div className="space-y-2 border-t border-border pt-3">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Up next</p>
                  {upcoming.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => navigate("/campaigns")}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-1 py-1 text-left hover:bg-accent"
                    >
                      <span className="truncate text-sm">{c.name}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{fmtNextRun(c.next_run_at)}</span>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Recent activity</CardTitle>
              <Button variant="ghost" size="sm" onClick={() => navigate("/logs")}>
                View all <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {(logs.data ?? []).length === 0 && <EmptyState title="No activity yet" description="Campaign events will appear here." />}
              {(logs.data ?? []).map((l) => (
                <div key={l.id} className="flex items-start gap-2.5 text-xs">
                  <span
                    className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                      l.level === "error" ? "bg-rose-500" : l.level === "success" ? "bg-emerald-500" : l.level === "warning" ? "bg-amber-500" : "bg-sky-500"
                    }`}
                  />
                  <div className="min-w-0">
                    <p className="truncate text-foreground">{l.message}</p>
                    <p className="text-muted-foreground">{fmtRelative(l.created_at)}</p>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}