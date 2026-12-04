import React, { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from "recharts";
import type { ColumnDef } from "@tanstack/react-table";
import { BarChart3, Download, Percent, Send, TriangleAlert } from "lucide-react";
import { api } from "../api";
import { usePolling } from "../lib/hooks";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "../components/ui/base";
import { DataTable } from "../components/ui/data-table";
import { EmptyState, MembershipBadge, PageHeader, Spinner, StatCard, StatusBadge, Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/nav";
import type { AccountAnalytics, CampaignComparison, GroupAnalytics, Overview, TimeseriesPoint } from "../types";
import { downloadCsv, fmtRelative } from "../utils";

const PERIODS = [
  { key: "daily", label: "30 days", days: 30 },
  { key: "weekly", label: "Quarter", days: 120 },
  { key: "monthly", label: "Year", days: 365 },
];

export default function Analytics() {
  const [period, setPeriod] = useState(PERIODS[0]);
  const [activeBucket, setActiveBucket] = useState<number | null>(null);
  const overview = usePolling<Overview>(() => api.get("/api/analytics/overview"), 15000);
  const series = usePolling<TimeseriesPoint[]>(() => api.get(`/api/analytics/timeseries?period=${period.key}&days=${period.days}`), 30000, [period.key]);
  const accounts = usePolling<AccountAnalytics[]>(() => api.get("/api/analytics/accounts"), 15000);
  const groups = usePolling<GroupAnalytics[]>(() => api.get("/api/analytics/groups"), 15000);
  const campaigns = usePolling<CampaignComparison[]>(() => api.get("/api/analytics/campaigns"), 15000);
  const bucket = activeBucket !== null ? (series.data?.[activeBucket] ?? null) : null;

  const accountCols = useMemo<ColumnDef<AccountAnalytics, any>[]>(() => [
    { accessorKey: "name", header: "Account", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    { accessorKey: "sent", header: "Sent", cell: ({ row }) => <span className="tabular text-success">{row.original.sent}</span> },
    { accessorKey: "failed", header: "Failed", cell: ({ row }) => <span className="tabular text-destructive">{row.original.failed}</span> },
    { accessorKey: "pending", header: "Pending", cell: ({ row }) => <span className="tabular text-muted-foreground">{row.original.pending}</span> },
  ], []);
  const groupCols = useMemo<ColumnDef<GroupAnalytics, any>[]>(() => [
    { accessorKey: "title", header: "Group", cell: ({ row }) => <span className="font-medium">{row.original.title || row.original.link}</span> },
    { accessorKey: "account_name", header: "Account", cell: ({ row }) => <span className="text-muted-foreground">{row.original.account_name ?? "—"}</span> },
    { accessorKey: "membership", header: "Membership", cell: ({ row }) => <MembershipBadge membership={row.original.membership} /> },
    { accessorKey: "sent", header: "Sent", cell: ({ row }) => <span className="tabular text-success">{row.original.sent}</span> },
    { accessorKey: "failed", header: "Failed", cell: ({ row }) => <span className="tabular text-destructive">{row.original.failed}</span> },
  ], []);
  const campaignCols = useMemo<ColumnDef<CampaignComparison, any>[]>(() => [
    { accessorKey: "name", header: "Campaign", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: "account_name", header: "Account" },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    { accessorKey: "sent", header: "Sent", cell: ({ row }) => <span className="tabular">{row.original.sent}</span> },
    { accessorKey: "failed", header: "Failed", cell: ({ row }) => <span className="tabular text-destructive">{row.original.failed}</span> },
    { accessorKey: "success_rate", header: "Success", cell: ({ row }) => row.original.sent + row.original.failed === 0 ? <span className="text-muted-foreground">—</span> : <Badge variant={row.original.success_rate >= 90 ? "success" : row.original.success_rate >= 60 ? "warning" : "destructive"}>{row.original.success_rate}%</Badge> },
    { accessorKey: "last_run_at", header: "Last run", cell: ({ row }) => <span className="text-muted-foreground">{fmtRelative(row.original.last_run_at)}</span> },
  ], []);

  if (!overview.data) return <div className="flex h-72 items-center justify-center text-primary"><Spinner className="h-6 w-6" /></div>;
  const o = overview.data;
  const successRate = o.messages_sent + o.messages_failed > 0 ? Math.round((o.messages_sent / (o.messages_sent + o.messages_failed)) * 100) : 100;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Performance intelligence"
        title="Analytics"
        description="Delivery performance, campaign comparisons and audience quality across the workspace."
        icon={<BarChart3 className="h-5 w-5" />}
        actions={
          <div className="flex rounded-[10px] border border-border bg-muted/50 p-0.5">
            {PERIODS.map((p) => (
              <button key={p.key} onClick={() => setPeriod(p)} className={`rounded-md px-3 py-1.5 text-[13px] font-medium transition ${period.key === p.key ? "bg-card text-foreground shadow-panel" : "text-muted-foreground hover:text-foreground"}`}>{p.label}</button>
            ))}
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Total sent" value={o.messages_sent} icon={<Send className="h-4 w-4" />} tone="primary" animate />
        <StatCard label="Total failed" value={o.messages_failed} icon={<TriangleAlert className="h-4 w-4" />} tone="danger" animate />
        <StatCard label="Pending" value={o.messages_pending} icon={<BarChart3 className="h-4 w-4" />} animate />
        <StatCard label="Success rate" value={`${successRate}%`} icon={<Percent className="h-4 w-4" />} tone="success" />
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle>Delivery over time</CardTitle>
          <Button variant="outline" size="sm" onClick={() => downloadCsv(`delivery-${period.key}.csv`, (series.data ?? []) as unknown as Record<string, unknown>[])}><Download className="h-3.5 w-3.5" /> Export</Button>
        </CardHeader>
        <CardContent>
          <div className="h-80">
            {(series.data ?? []).length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-border"><EmptyState icon={<BarChart3 className="h-5 w-5" />} title="No delivery data yet" description="Run a campaign to populate delivery analytics." /></div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={series.data || []} margin={{ left: -20, right: 6, top: 4 }} onClick={(state: any) => setActiveBucket(typeof state?.activeTooltipIndex === "number" ? state.activeTooltipIndex : null)} className="cursor-pointer">
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
                  <XAxis dataKey="bucket" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} stroke="var(--color-muted-foreground)" />
                  <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} stroke="var(--color-muted-foreground)" />
                  <RTooltip contentStyle={{ borderRadius: 12, border: "1px solid var(--color-border)", background: "var(--color-card)", color: "var(--color-card-foreground)", fontSize: 12 }} />
                  <Bar dataKey="sent" fill="var(--color-primary)" radius={[4, 4, 0, 0]} maxBarSize={44} name="Sent" />
                  <Bar dataKey="failed" fill="var(--color-destructive)" radius={[4, 4, 0, 0]} maxBarSize={44} name="Failed" />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
          {(series.data ?? []).length > 0 && (
            <div className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
              <span className="mono shrink-0 text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Drill into</span>
              {(series.data ?? []).map((p, i) => (
                <button
                  key={p.bucket}
                  onClick={() => setActiveBucket(i)}
                  aria-label={`Drill into ${p.bucket}`}
                  className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] transition-colors ${activeBucket === i ? "border-primary/40 bg-primary-soft text-primary" : "border-border text-muted-foreground hover:bg-muted hover:text-foreground"}`}
                >
                  {p.bucket}
                </button>
              ))}
            </div>
          )}
          {bucket && (
            <div className="mt-4 flex flex-wrap items-center gap-4 rounded-xl border border-primary/25 bg-primary-soft px-4 py-3">
              <div>
                <p className="mono text-[10px] uppercase tracking-[0.14em] text-primary/80">Drill-down</p>
                <p className="font-display text-sm font-semibold">{bucket.bucket}</p>
              </div>
              <div className="flex gap-5 text-[12px]">
                <span>Delivered <b className="tabular text-success">{bucket.sent}</b></span>
                <span>Failed <b className="tabular text-destructive">{bucket.failed}</b></span>
                <span>Success <b className="tabular">{bucket.sent + bucket.failed ? Math.round((bucket.sent / (bucket.sent + bucket.failed)) * 100) : 100}%</b></span>
              </div>
              <Button variant="ghost" size="sm" className="ml-auto" onClick={() => downloadCsv(`deliveries-${bucket.bucket}.csv`, [bucket as unknown as Record<string, unknown>])}>Export bucket</Button>
              <button className="text-[11px] text-muted-foreground underline-offset-2 hover:underline" onClick={() => setActiveBucket(null)}>Clear</button>
            </div>
          )}
        </CardContent>
      </Card>

      <Tabs defaultValue="campaigns">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="campaigns">Campaigns</TabsTrigger>
            <TabsTrigger value="accounts">Accounts</TabsTrigger>
            <TabsTrigger value="groups">Groups</TabsTrigger>
          </TabsList>
          <p className="text-[11px] text-muted-foreground">Compare and drill into any segment</p>
        </div>
        <TabsContent value="campaigns">
          <DataTable columns={campaignCols} data={campaigns.data ?? []} searchPlaceholder="Search campaigns…" pageSize={8} emptyTitle="No campaign data yet" emptyDescription="Create and run a campaign to see comparisons." />
        </TabsContent>
        <TabsContent value="accounts">
          <DataTable columns={accountCols} data={accounts.data ?? []} searchPlaceholder="Search accounts…" pageSize={8} emptyTitle="No accounts" />
        </TabsContent>
        <TabsContent value="groups">
          <DataTable columns={groupCols} data={groups.data ?? []} searchPlaceholder="Search groups…" pageSize={8} emptyTitle="No groups" />
        </TabsContent>
      </Tabs>
    </div>
  );
}