import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, Download, Percent, Send, TriangleAlert } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { api } from "../api";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "../components/ui/base";
import { DataTable } from "../components/ui/data-table";
import { EmptyState, MembershipBadge, PageHeader, Spinner, StatCard, StatusBadge } from "../components/ui/nav";
import { usePolling } from "../lib/hooks";
import type { AccountAnalytics, CampaignComparison, GroupAnalytics, Overview, TimeseriesPoint } from "../types";
import { downloadCsv, fmtDate, fmtRelative } from "../utils";

const PERIODS = [
  { key: "daily", label: "Daily", days: 30 },
  { key: "weekly", label: "Weekly", days: 120 },
  { key: "monthly", label: "Monthly", days: 365 },
];

export default function Analytics() {
  const [period, setPeriod] = useState(PERIODS[0]);
  const overview = usePolling<Overview>(() => api.get("/api/analytics/overview"), 15000);
  const series = usePolling<TimeseriesPoint[]>(
    () => api.get(`/api/analytics/timeseries?period=${period.key}&days=${period.days}`),
    30000,
    [period.key],
  );
  const accounts = usePolling<AccountAnalytics[]>(() => api.get("/api/analytics/accounts"), 15000);
  const groups = usePolling<GroupAnalytics[]>(() => api.get("/api/analytics/groups"), 15000);
  const campaigns = usePolling<CampaignComparison[]>(() => api.get("/api/analytics/campaigns"), 15000);

  const accountCols = useMemo<ColumnDef<AccountAnalytics, any>[]>(
    () => [
      { accessorKey: "name", header: "Account", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
      { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
      { accessorKey: "sent", header: "Sent", cell: ({ row }) => <span className="text-emerald-600 dark:text-emerald-400">{row.original.sent}</span> },
      { accessorKey: "failed", header: "Failed", cell: ({ row }) => <span className="text-rose-600 dark:text-rose-400">{row.original.failed}</span> },
      { accessorKey: "pending", header: "Pending", cell: ({ row }) => <span className="text-muted-foreground">{row.original.pending}</span> },
    ],
    [],
  );

  const groupCols = useMemo<ColumnDef<GroupAnalytics, any>[]>(
    () => [
      { accessorKey: "title", header: "Group", cell: ({ row }) => <span className="font-medium">{row.original.title || row.original.link}</span> },
      { accessorKey: "account_name", header: "Account", cell: ({ row }) => <span className="text-muted-foreground">{row.original.account_name ?? "—"}</span> },
      { accessorKey: "membership", header: "Membership", cell: ({ row }) => <MembershipBadge membership={row.original.membership} /> },
      { accessorKey: "sent", header: "Sent", cell: ({ row }) => <span className="text-emerald-600 dark:text-emerald-400">{row.original.sent}</span> },
      { accessorKey: "failed", header: "Failed", cell: ({ row }) => <span className="text-rose-600 dark:text-rose-400">{row.original.failed}</span> },
    ],
    [],
  );

  const campaignCols = useMemo<ColumnDef<CampaignComparison, any>[]>(
    () => [
      { accessorKey: "name", header: "Campaign", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
      { accessorKey: "account_name", header: "Account" },
      { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
      { accessorKey: "sent", header: "Sent" },
      { accessorKey: "failed", header: "Failed" },
      {
        accessorKey: "success_rate",
        header: "Success",
        cell: ({ row }) =>
          row.original.sent + row.original.failed === 0 ? (
            <span className="text-muted-foreground">—</span>
          ) : (
            <Badge variant={row.original.success_rate >= 90 ? "success" : row.original.success_rate >= 60 ? "warning" : "destructive"}>
              {row.original.success_rate}%
            </Badge>
          ),
      },
      { accessorKey: "last_run_at", header: "Last run", cell: ({ row }) => <span className="text-muted-foreground">{fmtRelative(row.original.last_run_at)}</span> },
    ],
    [],
  );

  if (!overview.data) {
    return <div className="flex h-72 items-center justify-center text-primary"><Spinner className="h-6 w-6" /></div>;
  }
  const o = overview.data;
  const successRate = o.messages_sent + o.messages_failed > 0
    ? Math.round((o.messages_sent / (o.messages_sent + o.messages_failed)) * 100)
    : 100;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics"
        description="Delivery performance, campaign comparisons and audience quality."
        icon={<BarChart3 className="h-5 w-5" />}
        actions={
          <div className="flex rounded-lg border border-border p-0.5">
            {PERIODS.map((p) => (
              <button
                key={p.key}
                onClick={() => setPeriod(p)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  period.key === p.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent"
                }`}
              >
                {p.label}
              </button>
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
          <Button
            variant="outline"
            size="sm"
            onClick={() => downloadCsv(`delivery-${period.key}.csv`, (series.data ?? []) as unknown as Record<string, unknown>[])}
          >
            <Download className="h-4 w-4" /> Export
          </Button>
        </CardHeader>
        <CardContent>
          <div className="h-80">
            {(series.data ?? []).length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-border">
                <EmptyState icon={<BarChart3 className="h-5 w-5" />} title="No delivery data yet" description="Run a campaign to populate delivery analytics." />
              </div>
            ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={series.data || []} margin={{ left: -18, right: 8, top: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
                <XAxis dataKey="bucket" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} stroke="var(--color-muted-foreground)" />
                <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} stroke="var(--color-muted-foreground)" />
                <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid var(--color-border)", background: "var(--color-card)", color: "var(--color-card-foreground)", fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="sent" fill="var(--color-primary)" radius={[4, 4, 0, 0]} name="Sent" />
                <Bar dataKey="failed" fill="#f43f5e" radius={[4, 4, 0, 0]} name="Failed" />
              </BarChart>
            </ResponsiveContainer>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <CardTitle>Campaign comparison</CardTitle>
            <p className="text-xs text-muted-foreground">Compare performance across every campaign</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => downloadCsv("campaigns.csv", (campaigns.data ?? []) as unknown as Record<string, unknown>[])}
          >
            <Download className="h-4 w-4" /> Export
          </Button>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={campaignCols}
            data={campaigns.data ?? []}
            searchPlaceholder="Search campaigns…"
            pageSize={8}
            emptyTitle="No campaign data yet"
            emptyDescription="Create and run a campaign to see comparisons."
          />
        </CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Per-account performance</CardTitle></CardHeader>
          <CardContent>
            <DataTable columns={accountCols} data={accounts.data ?? []} searchPlaceholder="Search accounts…" pageSize={6} emptyTitle="No accounts" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Per-group delivery</CardTitle></CardHeader>
          <CardContent>
            <DataTable columns={groupCols} data={groups.data ?? []} searchPlaceholder="Search groups…" pageSize={6} emptyTitle="No groups" />
          </CardContent>
        </Card>
      </div>

      <p className="text-right text-xs text-muted-foreground">Last refreshed {fmtDate(new Date().toISOString())}</p>
    </div>
  );
}