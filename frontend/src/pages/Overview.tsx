import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from "recharts";
import { Activity, AlertTriangle, ArrowUpRight, Clock, Eye, EyeOff, Plus, Send, Settings2, SlidersHorizontal, Users, UsersRound, Zap } from "lucide-react";
import { api } from "../api";
import { useApp } from "../store";
import { usePolling } from "../lib/hooks";
import { useLocalState } from "../lib/saved";
import { Alert, AlertDescription, AlertTitle, Button, Card, CardContent, CardHeader, CardTitle, Progress, Switch } from "../components/ui/base";
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/overlay";
import { EmptyState, PageHeader, SectionLabel, Spinner, StatCard, StatusBadge } from "../components/ui/nav";
import type { Account, Campaign, LogEntry, Overview as OverviewData, TimeseriesPoint } from "../types";
import { fmtNextRun, fmtRelative } from "../utils";

const WIDGETS = [
  { id: "performance", label: "Delivery performance" },
  { id: "schedule", label: "Upcoming schedule" },
  { id: "health", label: "Account health" },
  { id: "fleet", label: "Campaign fleet" },
  { id: "activity", label: "Activity stream" },
] as const;
type WidgetId = (typeof WIDGETS)[number]["id"];

export default function Overview() {
  const navigate = useNavigate();
  const { notify } = useApp();
  const overview = usePolling<OverviewData>(() => api.get("/api/analytics/overview"), 8000);
  const series = usePolling<TimeseriesPoint[]>(() => api.get("/api/analytics/timeseries?period=daily&days=14"), 20000);
  const logs = usePolling<LogEntry[]>(() => api.get("/api/logs?limit=8"), 8000);
  const accounts = usePolling<Account[]>(() => api.get("/api/accounts"), 12000);
  const campaigns = usePolling<Campaign[]>(() => api.get("/api/campaigns"), 12000);
  const [hidden, setHidden] = useLocalState<string[]>("overview:hidden", []);
  const show = (id: WidgetId) => !hidden.includes(id);
  const toggle = (id: WidgetId) => setHidden((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const o = overview.data;
  // Fill missing days so the "last 14 days" chart shows a real timeline, not only days with traffic.
  const chartData = useMemo<TimeseriesPoint[]>(() => {
    const points = series.data ?? [];
    if (points.length === 0) return [];
    const byDay = new Map(points.map((p) => [String(p.bucket).slice(0, 10), p]));
    const now = new Date();
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    return Array.from({ length: 14 }, (_, i) => {
      const key = new Date(today - (13 - i) * 86_400_000).toISOString().slice(0, 10);
      return byDay.get(key) ?? { bucket: key, sent: 0, failed: 0 };
    });
  }, [series.data]);
  const upcoming = useMemo(
    () => (campaigns.data ?? []).filter((c) => c.status === "running" && c.next_run_at).sort((a, b) => new Date(a.next_run_at!).getTime() - new Date(b.next_run_at!).getTime()).slice(0, 5),
    [campaigns.data],
  );
  const restricted = (accounts.data ?? []).filter((a) => a.flood_until && new Date(a.flood_until) > new Date());
  const errored = (accounts.data ?? []).filter((a) => a.status === "error");

  if (!o) {
    return <div className="flex h-72 items-center justify-center text-primary"><Spinner className="h-6 w-6" /></div>;
  }

  const successRate = o.messages_sent + o.messages_failed > 0 ? Math.round((o.messages_sent / (o.messages_sent + o.messages_failed)) * 100) : 100;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Command deck"
        title="Overview"
        description="Live delivery health, schedule and account posture across your workspace."
        icon={<Activity className="h-5 w-5" />}
        actions={
          <>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline"><SlidersHorizontal className="h-4 w-4" /> Customize</Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-64">
                <SectionLabel>Visible widgets</SectionLabel>
                <div className="mt-3 space-y-2.5">
                  {WIDGETS.map((w) => (
                    <label key={w.id} className="flex items-center justify-between gap-3 text-[13px]">
                      <span className="flex items-center gap-2 text-muted-foreground">{show(w.id) ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}{w.label}</span>
                      <Switch checked={show(w.id)} onCheckedChange={() => toggle(w.id)} />
                    </label>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
            <Button onClick={() => navigate("/campaigns/new")}><Plus className="h-4 w-4" /> New campaign</Button>
          </>
        }
      />

      {(errored.length > 0 || restricted.length > 0) && (
        <Alert variant="warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 text-warning" />
          <div>
            <AlertTitle>{restricted.length ? "Telegram rate limits active" : "Account attention required"}</AlertTitle>
            <AlertDescription>
              {restricted.length
                ? `${restricted.length} account(s) are under FloodWait. Deliveries resume automatically when the restriction expires.`
                : `${errored.length} account(s) need reconnection. Open Accounts to review.`}
            </AlertDescription>
          </div>
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        <StatCard label="Accounts" value={`${o.connected_accounts}/${o.total_accounts}`} hint="connected" icon={<Users className="h-4 w-4" />} tone="primary" />
        <StatCard label="Active" value={o.active_campaigns} hint={`${o.paused_campaigns} paused`} icon={<Send className="h-4 w-4" />} tone="success" animate />
        <StatCard label="Sent today" value={o.sent_today} hint={`${o.messages_sent.toLocaleString()} total`} icon={<Zap className="h-4 w-4" />} animate />
        <StatCard label="Pending" value={o.messages_pending} hint="in queue" icon={<Clock className="h-4 w-4" />} animate />
        <StatCard label="Failed today" value={o.failed_today} hint={`${o.messages_failed} total`} icon={<AlertTriangle className="h-4 w-4" />} tone={o.failed_today ? "danger" : "default"} animate />
        <StatCard label="Audience" value={`${o.groups_joined}/${o.total_groups}`} hint="member groups" icon={<UsersRound className="h-4 w-4" />} />
      </div>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-3">
        {show("performance") && (
          <Card className="xl:col-span-2">
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <CardTitle>Delivery performance</CardTitle>
                <p className="mt-0.5 text-xs text-muted-foreground">Sent vs failed · last 14 days</p>
              </div>
              <div className="flex gap-4 text-[11px] text-muted-foreground">
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-primary" /> Sent</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-destructive" /> Failed</span>
              </div>
            </CardHeader>
            <CardContent>
              <div className="h-64">
                {chartData.length === 0 ? (
                  <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-border">
                    <EmptyState icon={<Activity className="h-5 w-5" />} title="No delivery data yet" description="Metrics appear once campaigns start sending." />
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData} margin={{ left: -20, right: 6, top: 6 }}>
                      <defs>
                        <linearGradient id="ovSent" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="var(--color-primary)" stopOpacity={0.32} />
                          <stop offset="95%" stopColor="var(--color-primary)" stopOpacity={0} />
                        </linearGradient>
                        <linearGradient id="ovFailed" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="var(--color-destructive)" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="var(--color-destructive)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
                      <XAxis dataKey="bucket" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={24} stroke="var(--color-muted-foreground)" tickFormatter={(v: string) => String(v).slice(5).replace("-", "/")} />
                      <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} stroke="var(--color-muted-foreground)" />
                      <RTooltip contentStyle={{ borderRadius: 12, border: "1px solid var(--color-border)", background: "var(--color-card)", color: "var(--color-card-foreground)", fontSize: 12 }} />
                      <Area type="monotone" dataKey="sent" stroke="var(--color-primary)" strokeWidth={2} fill="url(#ovSent)" />
                      <Area type="monotone" dataKey="failed" stroke="var(--color-destructive)" strokeWidth={2} fill="url(#ovFailed)" />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        <div className="min-w-0 space-y-5">
          {show("schedule") && (
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle>Up next</CardTitle>
                <Button variant="ghost" size="sm" onClick={() => navigate("/automation")}>Timeline <ArrowUpRight className="h-3.5 w-3.5" /></Button>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="text-muted-foreground">Success rate</span>
                  <span className="font-medium tabular">{successRate}%</span>
                </div>
                <Progress value={successRate} tone="success" />
                <div className="space-y-1 pt-1">
                  {upcoming.length === 0 && <p className="py-3 text-center text-xs text-muted-foreground">Nothing scheduled.</p>}
                  {upcoming.map((c) => (
                    <button key={c.id} onClick={() => navigate("/campaigns")} className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-muted">
                      <span className="truncate">{c.name}</span>
                      <span className="shrink-0 text-[11px] text-muted-foreground">{fmtNextRun(c.next_run_at)}</span>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {show("health") && (
            <Card>
              <CardHeader><CardTitle>Account health</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {(accounts.data ?? []).slice(0, 4).map((a) => (
                  <div key={a.id} className="flex items-center justify-between gap-2 rounded-lg border border-border/60 px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium">{a.name}</p>
                      <p className="mono truncate text-[11px] text-muted-foreground">{a.phone_masked}</p>
                    </div>
                    <StatusBadge status={a.status} />
                  </div>
                ))}
                {(accounts.data ?? []).length === 0 && <EmptyState title="No accounts" description="Connect a Telegram account." action={<Button size="sm" onClick={() => navigate("/accounts")}>Add account</Button>} />}
              </CardContent>
            </Card>
          )}
        </div>

        {show("fleet") && (
          <Card className="xl:col-span-2">
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Campaign fleet</CardTitle>
              <Button variant="ghost" size="sm" onClick={() => navigate("/campaigns")}>All campaigns <ArrowUpRight className="h-3.5 w-3.5" /></Button>
            </CardHeader>
            <CardContent>
              {(campaigns.data ?? []).length === 0 ? (
                <EmptyState icon={<Send className="h-5 w-5" />} title="No campaigns" description="Create your first campaign." action={<Button size="sm" onClick={() => navigate("/campaigns/new")}><Plus className="h-3.5 w-3.5" /> New campaign</Button>} />
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {(campaigns.data ?? []).slice(0, 6).map((c) => {
                    const total = c.sent_count + c.failed_count;
                    const rate = total ? Math.round((c.sent_count / total) * 100) : 100;
                    return (
                      <button key={c.id} onClick={() => navigate("/campaigns")} className="rounded-xl border border-border p-3 text-left transition-colors hover:bg-muted/50">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-[13px] font-medium">{c.name}</p>
                          <StatusBadge status={c.status} />
                        </div>
                        <p className="mono mt-1 text-[10px] uppercase tracking-wide text-muted-foreground">{c.account_name}</p>
                        <div className="mt-2.5 flex items-center justify-between text-[11px] text-muted-foreground"><span>{c.sent_count} sent · {c.failed_count} failed</span><span>{rate}%</span></div>
                        <Progress className="mt-1.5" value={rate} tone={rate >= 90 ? "success" : rate >= 60 ? "accent" : "destructive"} />
                      </button>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {show("activity") && (
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Activity</CardTitle>
              <Button variant="ghost" size="sm" onClick={() => navigate("/logs")}>View all <ArrowUpRight className="h-3.5 w-3.5" /></Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {(logs.data ?? []).length === 0 && <p className="py-4 text-center text-xs text-muted-foreground">No activity yet.</p>}
              {(logs.data ?? []).map((l) => (
                <div key={l.id} className="flex items-start gap-2.5 text-[12px]">
                  <span className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${l.level === "error" ? "bg-destructive" : l.level === "success" ? "bg-success" : l.level === "warning" ? "bg-warning" : "bg-info"}`} />
                  <div className="min-w-0">
                    <p className="truncate text-foreground">{l.message}</p>
                    <p className="text-[11px] text-muted-foreground">{fmtRelative(l.created_at)}</p>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
