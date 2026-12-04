import { useMemo, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Download,
  Gauge,
  Loader2,
  RefreshCw,
  RotateCcw,
  Send,
  TriangleAlert,
  Zap,
} from "lucide-react";
import { api } from "../api";
import {
  Badge,
  Button,
  Card,
  CardContent,
  Input,
  Select,
} from "../components/ui/base";
import { EmptyState, PageHeader, Spinner, StatCard } from "../components/ui/nav";
import { useApp } from "../store";
import { usePolling } from "../lib/hooks";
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
  return (
    <Badge variant={meta.variant} className="gap-1.5">
      {status === "sending" ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : (
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            status === "sent"
              ? "bg-emerald-500"
              : status === "failed"
                ? "bg-rose-500"
                : status === "pending"
                  ? "bg-sky-500"
                  : "bg-amber-500"
          }`}
        />
      )}
      {meta.label}
    </Badge>
  );
}

export default function Deliveries() {
  const { notify } = useApp();
  const [status, setStatus] = useState("all");
  const [accountId, setAccountId] = useState("all");
  const [campaignId, setCampaignId] = useState("all");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);

  const accounts = usePolling<Account[]>(() => api.get("/api/accounts"), 30000);
  const campaigns = usePolling<Campaign[]>(() => api.get("/api/campaigns"), 30000);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (status !== "all") params.set("status", status);
    if (accountId !== "all") params.set("account_id", accountId);
    if (campaignId !== "all") params.set("campaign_id", campaignId);
    params.set("limit", "300");
    return params.toString();
  }, [status, accountId, campaignId]);

  const stats = usePolling<DeliveryStats>(() => api.get("/api/deliveries/stats"), 5000);
  const deliveries = usePolling<Delivery[]>(() => api.get(`/api/deliveries?${query}`), 5000, [query]);

  const filtered = useMemo(() => {
    const rows = deliveries.data ?? [];
    if (!search.trim()) return rows;
    const needle = search.toLowerCase();
    return rows.filter((d) =>
      `${d.campaign_name} ${d.account_name} ${d.group_title ?? ""} ${d.group_link} ${d.message_preview} ${d.error ?? ""}`
        .toLowerCase()
        .includes(needle),
    );
  }, [deliveries.data, search]);

  const retryOne = async (d: Delivery) => {
    try {
      await api.post(`/api/deliveries/${d.id}/retry`);
      notify("success", "Delivery requeued");
      deliveries.refresh();
      stats.refresh();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Retry failed");
    }
  };

  const retryAll = async () => {
    setBusy(true);
    try {
      const params = new URLSearchParams();
      if (accountId !== "all") params.set("account_id", accountId);
      if (campaignId !== "all") params.set("campaign_id", campaignId);
      const res = await api.post<{ retried: number }>(`/api/deliveries/retry-failed?${params.toString()}`);
      notify(res.retried ? "success" : "info", res.retried ? `Requeued ${res.retried} failed delivery(ies)` : "No failed deliveries");
      deliveries.refresh();
      stats.refresh();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Retry failed");
    } finally {
      setBusy(false);
    }
  };

  const s = stats.data;
  const active = s ? s.pending + s.sending : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Deliveries"
        description="Live queue and delivery report for every message job. Retry failures without touching the schedule."
        icon={<Gauge className="h-5 w-5" />}
        actions={
          <>
            <Button variant="outline" onClick={() => deliveries.refresh()}>
              <RefreshCw className="h-4 w-4" /> Refresh
            </Button>
            <Button
              variant="outline"
              onClick={() => downloadCsv("deliveries.csv", filtered as unknown as Record<string, unknown>[])}
              disabled={!filtered.length}
            >
              <Download className="h-4 w-4" /> Export
            </Button>
            <Button onClick={retryAll} disabled={busy || !s?.failed}>
              <RotateCcw className="h-4 w-4" /> Retry failed{s?.failed ? ` (${s.failed})` : ""}
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Sent" value={s?.sent ?? 0} tone="success" icon={<CheckCircle2 className="h-4 w-4" />} animate />
        <StatCard label="Failed" value={s?.failed ?? 0} tone={s?.failed ? "danger" : "default"} icon={<TriangleAlert className="h-4 w-4" />} animate />
        <StatCard label="In queue" value={active} icon={<Clock className="h-4 w-4" />} animate hint={`${s?.sending ?? 0} sending`} />
        <StatCard label="Success rate" value={`${s?.success_rate ?? 100}%`} tone="primary" icon={<Gauge className="h-4 w-4" />} />
        <StatCard
          label="Last hour"
          value={s?.sent_last_hour ?? 0}
          icon={<Zap className="h-4 w-4" />}
          hint={`${s?.failed_last_hour ?? 0} failed`}
          animate
        />
      </div>

      <Card>
        <CardContent className="space-y-4 pt-5">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search group, campaign, message…"
              className="min-w-[200px] flex-1 sm:max-w-xs"
            />
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-36">
              <option value="all">All statuses</option>
              <option value="active">In queue</option>
              <option value="sent">Sent</option>
              <option value="failed">Failed</option>
              <option value="skipped">Skipped</option>
            </Select>
            <Select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="w-44">
              <option value="all">All accounts</option>
              {(accounts.data ?? []).map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </Select>
            <Select value={campaignId} onChange={(e) => setCampaignId(e.target.value)} className="w-48">
              <option value="all">All campaigns</option>
              {(campaigns.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
            <span className="ml-auto text-xs text-muted-foreground">{filtered.length} shown</span>
          </div>

          {deliveries.loading && !deliveries.data ? (
            <div className="flex h-56 items-center justify-center text-primary">
              <Spinner className="h-6 w-6" />
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<Send className="h-5 w-5" />}
              title="No deliveries yet"
              description="Once a campaign runs, every queued and sent message appears here."
            />
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
                <div className="min-w-[820px]">
                <div className="grid grid-cols-[110px_1fr_150px_120px_120px_120px] gap-3 border-b border-border bg-muted/50 px-4 py-2.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  <span>Status</span>
                  <span>Target &amp; message</span>
                  <span>Campaign</span>
                  <span>Account</span>
                  <span>When</span>
                  <span className="text-right">Action</span>
                </div>
                <div className="max-h-[62vh] overflow-y-auto scrollbar-thin">
                  {filtered.map((d) => {
                    const cat = categorizeError(d.error);
                    return (
                      <div
                        key={d.id}
                        className="grid grid-cols-[110px_1fr_150px_120px_120px_120px] items-center gap-3 border-b border-border px-4 py-2.5 text-sm last:border-0 hover:bg-muted/40"
                      >
                        <DeliveryStatus status={d.status} />
                        <div className="min-w-0">
                          <p className="truncate font-medium">{d.group_title || d.group_link || "—"}</p>
                          <p className="truncate text-xs text-muted-foreground">{d.message_preview || "—"}</p>
                          {d.error && (
                            <p className="mt-0.5 truncate text-xs text-rose-600 dark:text-rose-400" title={d.error}>
                              {cat.label}: {d.error}
                            </p>
                          )}
                        </div>
                        <span className="truncate text-xs text-muted-foreground" title={d.campaign_name}>{d.campaign_name}</span>
                        <span className="truncate text-xs text-muted-foreground">{d.account_name}</span>
                        <div className="text-xs text-muted-foreground">
                          <p>{d.sent_at ? fmtRelative(d.sent_at) : fmtRelative(d.scheduled_at)}</p>
                          {d.attempts > 0 && <p className="text-[11px]">attempt {d.attempts}</p>}
                        </div>
                        <div className="flex justify-end">
                          {d.status === "failed" ? (
                            <Button size="sm" variant="outline" onClick={() => retryOne(d)}>
                              <RotateCcw className="h-3.5 w-3.5" /> Retry
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                </div>
              </div>

              {/* Mobile cards */}
              <div className="space-y-2 md:hidden">
                {filtered.map((d) => {
                  const cat = categorizeError(d.error);
                  return (
                    <div key={d.id} className="rounded-xl border border-border p-3">
                      <div className="flex items-center justify-between gap-2">
                        <DeliveryStatus status={d.status} />
                        <span className="text-xs text-muted-foreground">
                          {d.sent_at ? fmtRelative(d.sent_at) : fmtRelative(d.scheduled_at)}
                        </span>
                      </div>
                      <p className="mt-2 truncate text-sm font-medium">{d.group_title || d.group_link || "—"}</p>
                      <p className="truncate text-xs text-muted-foreground">{d.campaign_name} · {d.account_name}</p>
                      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{d.message_preview}</p>
                      {d.error && (
                        <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{cat.label}: {d.error}</p>
                      )}
                      {d.status === "failed" && (
                        <Button size="sm" variant="outline" className="mt-2" onClick={() => retryOne(d)}>
                          <RotateCcw className="h-3.5 w-3.5" /> Retry
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
