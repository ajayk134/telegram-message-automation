import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight, CalendarClock, CalendarDays, ChevronLeft, ChevronRight, Clock, LogIn, Pause, Play,
  Plus, RefreshCw, Timer, UsersRound, Wrench,
} from "lucide-react";
import { api } from "../api";
import { useApp } from "../store";
import { usePolling } from "../lib/hooks";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Select } from "../components/ui/base";
import { EmptyState, PageHeader, SectionLabel, Spinner, StatCard, StatusBadge } from "../components/ui/nav";
import type { Account, Campaign, Group } from "../types";
import { fmtNextRun, fmtRelative } from "../utils";

function joinToast(res: { queued?: boolean; message?: string; run_after?: string }): string {
  if (res.queued === false) return res.message || "Join already queued";
  if (res.run_after) {
    return new Date(res.run_after).getTime() > Date.now()
      ? `Queued · joining in ${fmtRelative(res.run_after)}`
      : "Queued · joining shortly";
  }
  return res.message || "Join queued";
}

function startOfWeek(d: Date) {
  const copy = new Date(d);
  copy.setHours(0, 0, 0, 0);
  const day = (copy.getDay() + 6) % 7;
  copy.setDate(copy.getDate() - day);
  return copy;
}
const addDays = (d: Date, n: number) => { const c = new Date(d); c.setDate(c.getDate() + n); return c; };
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const dayKey = (d: Date) => d.toISOString().slice(0, 10);

export default function Automation() {
  const navigate = useNavigate();
  const { notify } = useApp();
  const [weekOffset, setWeekOffset] = useState(0);
  const [accountId, setAccountId] = useState("all");
  const [joining, setJoining] = useState<number | null>(null);

  const campaigns = usePolling<Campaign[]>(() => api.get("/api/campaigns"), 8000);
  const accounts = usePolling<Account[]>(() => api.get("/api/accounts"), 30000);
  const groups = usePolling<Group[]>(async () => {
    const accs = await api.get<Account[]>("/api/accounts");
    const all = await Promise.all(accs.map((a) => api.get<Group[]>(`/api/accounts/${a.id}/groups`).catch(() => [] as Group[])));
    return all.flat();
  }, 20000);

  const list = useMemo(
    () => (campaigns.data ?? []).filter((c) => accountId === "all" || c.account_id === Number(accountId)),
    [campaigns.data, accountId],
  );

  const running = list.filter((c) => c.status === "running");
  const scheduled = list.filter((c) => c.scheduled_start_at && new Date(c.scheduled_start_at) > new Date());
  const joiningGroups = (groups.data ?? []).filter((g) => g.join_authorized && g.membership !== "member" && g.membership !== "joined");

  const weekStart = useMemo(() => addDays(startOfWeek(new Date()), weekOffset * 7), [weekOffset]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);

  const events = useMemo(() => {
    const map = new Map<string, { campaign: Campaign; at: Date; kind: "run" | "start" }[]>();
    for (const c of list) {
      if (c.next_run_at && c.status === "running") {
        const at = new Date(c.next_run_at);
        if (!isNaN(at.getTime())) {
          const k = dayKey(at);
          map.set(k, [...(map.get(k) ?? []), { campaign: c, at, kind: "run" }]);
        }
      }
      if (c.scheduled_start_at && new Date(c.scheduled_start_at) > new Date()) {
        const at = new Date(c.scheduled_start_at);
        const k = dayKey(at);
        map.set(k, [...(map.get(k) ?? []), { campaign: c, at, kind: "start" }]);
      }
    }
    for (const arr of map.values()) arr.sort((a, b) => a.at.getTime() - b.at.getTime());
    return map;
  }, [list]);

  const join = async (g: Group) => {
    setJoining(g.id);
    try {
      const res = await api.post<{ message: string; run_after?: string }>(`/api/groups/${g.id}/join`);
      notify("info", joinToast(res));
      groups.refresh();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Join failed");
    } finally {
      setJoining(null);
    }
  };

  const toggle = async (c: Campaign) => {
    try {
      await api.post(`/api/campaigns/${c.id}/${c.status === "running" ? "pause" : "resume"}`);
      notify("success", `${c.status === "running" ? "Paused" : "Resumed"} · ${c.sent_count} delivered, ${c.failed_count} failed so far`);
      campaigns.refresh();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Action failed");
    }
  };

  const today = new Date();
  const label = `${days[0].toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${days[6].toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Automation"
        title="Schedule & pacing"
        description="See every upcoming run on one calendar. Scheduler ticks, campaign cadence and paced group joins all stay inside Telegram safety limits."
        icon={<Wrench className="h-5 w-5" />}
        actions={<>
          <Select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="w-44" aria-label="Filter by account">
            <option value="all">All accounts</option>
            {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
          <Button variant="outline" onClick={() => { campaigns.refresh(); groups.refresh(); }}><RefreshCw className="h-4 w-4" /> Refresh</Button>
          <Button onClick={() => navigate("/campaigns/new")}><Plus className="h-4 w-4" /> New campaign</Button>
        </>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Running now" value={running.length} icon={<Play className="h-4 w-4" />} tone="success" animate />
        <StatCard label="Scheduled starts" value={scheduled.length} icon={<CalendarClock className="h-4 w-4" />} tone="primary" animate />
        <StatCard label="Awaiting join" value={joiningGroups.length} icon={<UsersRound className="h-4 w-4" />} tone="warning" hint="paced 1 per 15 min" animate />
        <StatCard label="Next tick" value="≤ 30s" hint="scheduler poll" icon={<Timer className="h-4 w-4" />} />
      </div>

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-primary" /> Schedule calendar</CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">{label}</p>
          </div>
          <div className="flex items-center gap-1">
            <Button variant="outline" size="icon-sm" onClick={() => setWeekOffset((w) => w - 1)} aria-label="Previous week"><ChevronLeft className="h-4 w-4" /></Button>
            <Button variant="outline" size="sm" onClick={() => setWeekOffset(0)}>This week</Button>
            <Button variant="outline" size="icon-sm" onClick={() => setWeekOffset((w) => w + 1)} aria-label="Next week"><ChevronRight className="h-4 w-4" /></Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-7">
            {days.map((d) => {
              const isToday = sameDay(d, today);
              const items = events.get(dayKey(d)) ?? [];
              return (
                <div key={d.toISOString()} className={`min-h-[180px] rounded-xl border p-2 ${isToday ? "border-primary/40 bg-primary-soft/40" : "border-border bg-card"}`}>
                  <div className="mb-2 flex items-baseline justify-between px-0.5">
                    <div>
                      <p className="mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground">{d.toLocaleDateString(undefined, { weekday: "short" })}</p>
                      <p className={`font-display text-lg font-semibold tabular ${isToday ? "text-primary" : ""}`}>{d.getDate()}</p>
                    </div>
                    {isToday && <span className="h-1.5 w-1.5 rounded-full bg-primary" />}
                  </div>
                  <div className="space-y-1">
                    {items.length === 0 && <p className="px-0.5 py-3 text-center text-[10px] text-muted-foreground/60">—</p>}
                    {items.slice(0, 5).map((ev) => (
                      <button
                        key={`${ev.campaign.id}-${ev.kind}-${ev.at.toISOString()}`}
                        onClick={() => navigate("/campaigns")}
                        className={`w-full rounded-lg border px-1.5 py-1 text-left text-[10px] leading-tight transition-colors hover:bg-muted ${ev.kind === "start" ? "border-info/30 bg-info/8" : "border-border bg-muted/40"}`}
                        title={`${ev.campaign.name} · ${ev.at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`}
                      >
                        <span className="mono block text-[9px] text-muted-foreground">{ev.at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</span>
                        <span className="line-clamp-2 font-medium">{ev.campaign.name}</span>
                        {ev.kind === "start" && <span className="text-[9px] text-info">scheduled start</span>}
                      </button>
                    ))}
                    {items.length > 5 && <p className="px-1 text-[9px] text-muted-foreground">+{items.length - 5} more</p>}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-primary" /> Scheduler run</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-info" /> Scheduled start</span>
            <span className="ml-auto">Calendar follows the server clock · {today.toLocaleDateString()}</span>
          </div>
        </CardContent>
      </Card>

      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div><CardTitle>Running cadence</CardTitle><p className="mt-0.5 text-xs text-muted-foreground">Pause or resume without losing queue state.</p></div>
            <Button variant="ghost" size="sm" onClick={() => navigate("/campaigns")}>All <ArrowRight className="h-3.5 w-3.5" /></Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {running.length === 0 ? (
              <EmptyState icon={<Pause className="h-5 w-5" />} title="Nothing running" description="Start a campaign to see its cadence here." action={<Button size="sm" onClick={() => navigate("/campaigns")}>Open campaigns</Button>} />
            ) : running.slice(0, 6).map((c) => (
              <div key={c.id} className="flex items-center gap-3 rounded-xl border border-border p-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium">{c.name}</p>
                  <p className="flex items-center gap-1 text-[11px] text-muted-foreground"><Clock className="h-3 w-3" /> every {c.min_interval_seconds}–{c.max_interval_seconds}s · next {fmtNextRun(c.next_run_at)}</p>
                </div>
                <StatusBadge status={c.status} />
                <Button variant="outline" size="icon-sm" onClick={() => toggle(c)} aria-label={`Pause ${c.name}`}><Pause className="h-3.5 w-3.5" /></Button>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div><CardTitle>Join queue</CardTitle><p className="mt-0.5 text-xs text-muted-foreground">Authorized groups not yet joined. One join per 15 minutes.</p></div>
            <Badge variant="warning">{joiningGroups.length} pending</Badge>
          </CardHeader>
          <CardContent className="space-y-2">
            {joiningGroups.length === 0 ? (
              <EmptyState icon={<UsersRound className="h-5 w-5" />} title="Everyone is joined" description="New authorized groups appear here before joining." action={<Button size="sm" onClick={() => navigate("/groups")}>Manage audience</Button>} />
            ) : joiningGroups.slice(0, 6).map((g) => (
              <div key={g.id} className="flex items-center gap-3 rounded-xl border border-border p-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium">{g.title || g.username || g.link}</p>
                  <p className="mono truncate text-[11px] text-muted-foreground">{g.link}</p>
                </div>
                <Badge variant="muted">{g.membership}</Badge>
                <Button size="sm" variant="outline" onClick={() => join(g)} disabled={joining === g.id}>
                  <LogIn className="h-3.5 w-3.5" /> {joining === g.id ? "Queuing…" : "Queue join"}
                </Button>
              </div>
            ))}
            {joiningGroups.length > 6 && (
              <Button variant="ghost" size="sm" className="w-full" onClick={() => navigate("/groups")}>+{joiningGroups.length - 6} more in Audience</Button>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Operating windows</CardTitle></CardHeader>
        <CardContent>
          {list.length === 0 ? (
            <div className="flex h-24 items-center justify-center text-primary"><Spinner /></div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {list.slice(0, 9).map((c) => (
                <div key={c.id} className="rounded-xl border border-border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-[13px] font-medium">{c.name}</p>
                    <StatusBadge status={c.status} />
                  </div>
                  <p className="mono mt-1 text-[11px] text-muted-foreground">{c.operating_hours_start} – {c.operating_hours_end} · {c.timezone}</p>
                  <div className="relative mt-3 h-2 overflow-hidden rounded-full bg-muted">
                    <span className="absolute inset-y-0 rounded-full bg-primary/60" style={{ left: `${(Number(c.operating_hours_start.slice(0, 2)) / 24) * 100}%`, right: `${100 - (Number(c.operating_hours_end.slice(0, 2)) / 24) * 100}%` }} />
                  </div>
                  <p className="mt-1.5 text-[10px] text-muted-foreground">Daily limit {c.daily_limit} · {c.sent_today} sent today</p>
                </div>
              ))}
            </div>
          )}
          <div className="mt-4 flex items-center justify-between rounded-xl border border-border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1.5"><Timer className="h-3.5 w-3.5 text-primary" /> Scheduler polls every 30 seconds and never retries inside a FloodWait window.</span>
            <Button variant="ghost" size="sm" onClick={() => navigate("/logs")}>Event log <ArrowRight className="h-3.5 w-3.5" /></Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}