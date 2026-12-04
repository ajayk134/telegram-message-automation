import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../api";
import { Badge, Card, Empty, Progress, Spinner, Stat, usePolling } from "../components/ui";
import type { LogEntry, Overview as OverviewData, TimeseriesPoint } from "../types";
import { fmtNumber, fmtRelative } from "../utils";

export default function Overview() {
  const overview = usePolling<OverviewData>(() => api.get("/api/analytics/overview"), 6000);
  const series = usePolling<TimeseriesPoint[]>(() => api.get("/api/analytics/timeseries?period=daily&days=14"), 30000);
  const logs = usePolling<LogEntry[]>(() => api.get("/api/logs?limit=8"), 6000);

  if (!overview.data) {
    return (
      <div className="flex h-64 items-center justify-center text-brand-600">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }
  const o = overview.data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Overview</h1>
        <p className="text-sm text-slate-400">Live campaign and delivery status</p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
        <Stat label="Accounts" value={`${o.connected_accounts}/${o.total_accounts}`} hint="connected" tone="brand" />
        <Stat label="Active campaigns" value={o.active_campaigns} hint={`${o.paused_campaigns} paused`} tone="success" />
        <Stat label="Sent today" value={fmtNumber(o.sent_today)} hint={`${fmtNumber(o.messages_sent)} total`} />
        <Stat label="Pending" value={fmtNumber(o.messages_pending)} hint="in queue" />
        <Stat label="Failed today" value={fmtNumber(o.failed_today)} hint={`${fmtNumber(o.messages_failed)} total`} tone={o.failed_today ? "danger" : "default"} />
        <Stat label="Groups joined" value={`${o.groups_joined}/${o.total_groups}`} hint="members" />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Delivery (last 14 days)</h2>
            <div className="flex gap-4 text-xs text-slate-400">
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-brand-500" /> Sent</span>
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-rose-500" /> Failed</span>
            </div>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series.data || []} margin={{ left: -20, right: 8, top: 4 }}>
                <defs>
                  <linearGradient id="sent" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3366ff" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#3366ff" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="failed" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#f43f5e" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" className="stroke-slate-100 dark:stroke-slate-800" vertical={false} />
                <XAxis dataKey="bucket" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip
                  contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }}
                  labelStyle={{ color: "#64748b" }}
                />
                <Area type="monotone" dataKey="sent" stroke="#3366ff" strokeWidth={2} fill="url(#sent)" />
                <Area type="monotone" dataKey="failed" stroke="#f43f5e" strokeWidth={2} fill="url(#failed)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <h2 className="mb-3 text-sm font-semibold">Schedule</h2>
            <dl className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Last successful send</dt>
                <dd className="font-medium">{o.last_send_at ? fmtRelative(o.last_send_at) : "—"}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Next execution</dt>
                <dd className="font-medium">{o.next_run_at ? fmtRelative(o.next_run_at) : "—"}</dd>
              </div>
              <div>
                <dt className="mb-1 text-slate-400">Delivery success</dt>
                <Progress value={o.messages_sent} max={o.messages_sent + o.messages_failed || 1} />
              </div>
            </dl>
          </Card>

          <Card>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Recent activity</h2>
            </div>
            <div className="space-y-2.5">
              {(logs.data || []).map((l) => (
                <div key={l.id} className="flex items-start gap-2 text-xs">
                  <Badge value={l.level === "error" ? "error" : l.level === "success" ? "connected" : l.level === "warning" ? "paused" : "draft"} />
                  <div className="min-w-0">
                    <p className="truncate text-slate-600 dark:text-slate-300">{l.message}</p>
                    <p className="text-slate-400">{fmtRelative(l.created_at)}</p>
                  </div>
                </div>
              ))}
              {(logs.data || []).length === 0 && <Empty text="No activity yet" />}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
