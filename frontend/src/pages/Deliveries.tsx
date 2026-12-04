import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Bookmark, CheckCircle2, Clock, Download, Gauge, Loader2, RefreshCw, RotateCcw, Send, TriangleAlert, Zap } from "lucide-react";
import { api } from "../api";
import { useApp } from "../store";
import { usePolling } from "../lib/hooks";
import { useSavedViews } from "../lib/saved";
import { Badge, Button, Input, Select, Skeleton } from "../components/ui/base";
import { DataTable } from "../components/ui/data-table";
import { EmptyState, PageHeader, StatCard } from "../components/ui/nav";
import type { Account, Campaign, Delivery, DeliveryStats } from "../types";
import { categorizeError, downloadCsv, fmtRelative } from "../utils";

const STATUS_META: Record<string, { label: string; variant: "success" | "warning" | "destructive" | "info" | "muted" }> = {
  sent: { label: "Sent", variant: "success" },
  failed: { label: "Failed", variant: "destructive" },
  pending: { label: "Queued", variant: "info" },
  sending: { label: "Sending", variant: "warning" },
  skipped: { label: "Skipped", variant: "muted" },
};

function DeliveryStatus({ status }: { status: string }) {
  const meta = STATUS_META[status] ?? { label: status, variant: "muted" as const };
  return <Badge variant={meta.variant} className="gap-1.5">{status === "sending" ? <Loader2 className="h-3 w-3 animate-spin" /> : <span className={`h-1.5 w-1.5 rounded-full ${status === "sent" ? "bg-success" : status === "failed" ? "bg-destructive" : status === "pending" ? "bg-info" : "bg-warning"}`} />}{meta.label}</Badge>;
}

export default function Deliveries() {
  const { notify } = useApp();
  const [status, setStatus] = useState("all");
  const [accountId, setAccountId] = useState("all");
  const [campaignId, setCampaignId] = useState("all");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const { views, add } = useSavedViews("views:operations", [
    { id: "failed", name: "Failed only", query: "", status: "failed" },
    { id: "queued", name: "In queue", query: "", status: "active" },
  ]);

  const accounts = usePolling<Account[]>(() => api.get("/api/accounts"), 30000);
  const campaigns = usePolling<Campaign[]>(() => api.get("/api/campaigns"), 30000);
  const stats = usePolling<DeliveryStats>(() => api.get("/api/deliveries/stats"), 5000);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (status !== "all") p.set("status", status);
    if (accountId !== "all") p.set("account_id", accountId);
    if (campaignId !== "all") p.set("campaign_id", campaignId);
    p.set("limit", "300");
    return p.toString();
  }, [status, accountId, campaignId]);

  const deliveries = usePolling<Delivery[]>(() => api.get(`/api/deliveries?${query}`), 5000, [query]);
  const rows = useMemo(() => {
    const list = deliveries.data ?? [];
    if (!search.trim()) return list;
    const n = search.toLowerCase();
    return list.filter((d) => `${d.campaign_name} ${d.account_name} ${d.group_title ?? ""} ${d.group_link} ${d.message_preview} ${d.error ?? ""}`.toLowerCase().includes(n));
  }, [deliveries.data, search]);

  const s = stats.data;
  const active = s ? s.pending + s.sending : 0;

  const retryOne = async (d: Delivery) => {
    try { await api.post(`/api/deliveries/${d.id}/retry`); notify("success", "Delivery requeued"); deliveries.refresh(); stats.refresh(); }
    catch (e) { notify("error", e instanceof Error ? e.message : "Retry failed"); }
  };
  const retryAll = async () => {
    setBusy(true);
    try {
      const p = new URLSearchParams();
      if (accountId !== "all") p.set("account_id", accountId);
      if (campaignId !== "all") p.set("campaign_id", campaignId);
      const res = await api.post<{ retried: number }>(`/api/deliveries/retry-failed?${p.toString()}`);
      notify(res.retried ? "success" : "info", res.retried ? `Requeued ${res.retried}` : "No failed deliveries");
      deliveries.refresh(); stats.refresh();
    } catch (e) { notify("error", e instanceof Error ? e.message : "Retry failed"); }
    finally { setBusy(false); }
  };

  const columns: ColumnDef<Delivery, any>[] = [
    { accessorKey: "status", header: "Status", cell: ({ row }) => <DeliveryStatus status={row.original.status} /> },
    { accessorKey: "group_title", header: "Target", cell: ({ row }) => (
      <div className="min-w-0">
        <p className="truncate font-medium">{row.original.group_title || row.original.group_link || "—"}</p>
        <p className="truncate text-[11px] text-muted-foreground">{row.original.message_preview || "—"}</p>
        {row.original.error && <p className="truncate text-[11px] text-destructive" title={row.original.error}>{categorizeError(row.original.error).label}: {row.original.error}</p>}
      </div>
    ) },
    { accessorKey: "campaign_name", header: "Campaign", cell: ({ row }) => <span className="text-[12px] text-muted-foreground">{row.original.campaign_name}</span> },
    { accessorKey: "account_name", header: "Account", cell: ({ row }) => <span className="text-[12px] text-muted-foreground">{row.original.account_name}</span> },
    { accessorKey: "scheduled_at", header: "When", cell: ({ row }) => <span className="text-[12px] text-muted-foreground">{row.original.sent_at ? fmtRelative(row.original.sent_at) : fmtRelative(row.original.scheduled_at)}</span> },
    { id: "actions", header: "", enableSorting: false, cell: ({ row }) => row.original.status === "failed" ? (
      <Button size="sm" variant="outline" onClick={() => retryOne(row.original)}><RotateCcw className="h-3.5 w-3.5" /> Retry</Button>
    ) : <span className="text-[11px] text-muted-foreground">—</span> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Live monitoring"
        title="Operations center"
        description="Watch the delivery queue in real time, inspect failures and requeue without disturbing the schedule."
        icon={<Gauge className="h-5 w-5" />}
        actions={<>
          <span className="hidden items-center gap-1.5 rounded-full border border-success/30 bg-success/8 px-2.5 py-1 text-[11px] font-medium text-success sm:flex"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-success" /> Live · 5s</span>
          <Button variant="outline" onClick={() => { deliveries.refresh(); stats.refresh(); }}><RefreshCw className="h-4 w-4" /> Refresh</Button>
          <Button variant="outline" onClick={() => downloadCsv("deliveries.csv", rows as unknown as Record<string, unknown>[])} disabled={!rows.length}><Download className="h-4 w-4" /> Export</Button>
          <Button onClick={retryAll} disabled={busy || !s?.failed}><RotateCcw className="h-4 w-4" /> Retry failed{s?.failed ? ` (${s.failed})` : ""}</Button>
        </>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Sent" value={s?.sent ?? 0} tone="success" icon={<CheckCircle2 className="h-4 w-4" />} animate />
        <StatCard label="Failed" value={s?.failed ?? 0} tone={s?.failed ? "danger" : "default"} icon={<TriangleAlert className="h-4 w-4" />} animate />
        <StatCard label="In queue" value={active} icon={<Clock className="h-4 w-4" />} hint={`${s?.sending ?? 0} sending`} animate />
        <StatCard label="Success rate" value={`${s?.success_rate ?? 100}%`} tone="primary" icon={<Gauge className="h-4 w-4" />} />
        <StatCard label="Last hour" value={s?.sent_last_hour ?? 0} icon={<Zap className="h-4 w-4" />} hint={`${s?.failed_last_hour ?? 0} failed`} animate />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
          <Send className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search target, message, campaign…" className="pl-9" />
        </div>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-36">
          <option value="all">All statuses</option>
          <option value="active">In queue</option>
          <option value="sent">Sent</option>
          <option value="failed">Failed</option>
          <option value="skipped">Skipped</option>
        </Select>
        <Select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="w-44">
          <option value="all">All accounts</option>
          {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </Select>
        <Select value={campaignId} onChange={(e) => setCampaignId(e.target.value)} className="w-48">
          <option value="all">All campaigns</option>
          {(campaigns.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          {views.map((v) => (
            <button
              key={v.id}
              onClick={() => { setStatus(v.status); setSearch(v.query); }}
              className={`rounded-full border px-2.5 py-1 text-[11px] transition-colors ${status === v.status && search === v.query ? "border-primary/40 bg-primary-soft text-primary" : "border-border text-muted-foreground hover:bg-muted hover:text-foreground"}`}
            >
              {v.name}
            </button>
          ))}
          <button
            onClick={() => add({ name: `View ${views.length + 1}`, query: search, status })}
            className="rounded-full border border-dashed border-border px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-muted"
            title="Save current filters"
          >
            <Bookmark className="mr-1 inline h-3 w-3" /> Save view
          </button>
        </div>
      </div>

      {deliveries.loading && !deliveries.data ? (
        <div className="space-y-2 rounded-xl border border-border bg-card p-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 py-1.5">
              <Skeleton className="h-5 w-16 rounded-full" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="hidden h-3 w-24 sm:block" />
              <Skeleton className="hidden h-3 w-20 md:block" />
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState icon={<Send className="h-5 w-5" />} title="No deliveries yet" description="Once a campaign runs, every queued and sent message appears here." />
      ) : (
        <DataTable columns={columns} data={rows} searchPlaceholder="Search deliveries…" hideSearch pageSize={15} dense getRowId={(d) => String(d.id)} emptyTitle="No deliveries" />
      )}
    </div>
  );
}