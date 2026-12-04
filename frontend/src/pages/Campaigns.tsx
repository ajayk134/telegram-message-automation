import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Bookmark, CalendarClock, Copy, Download, LayoutGrid, List, MoreHorizontal, Pause, Play, Plus,
  Send, SlidersHorizontal, Sparkles, Square, Timer, Trash2, TriangleAlert,
} from "lucide-react";
import { api } from "../api";
import { useApp } from "../store";
import { usePolling } from "../lib/hooks";
import { useSavedViews } from "../lib/saved";
import { Badge, Button, Card, CardContent, Input, Progress, Select, Skeleton } from "../components/ui/base";
import { DataTable } from "../components/ui/data-table";
import { ConfirmDialog, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "../components/ui/overlay";
import { EmptyState, PageHeader, StatCard, StatusBadge } from "../components/ui/nav";
import { CampaignDrawer } from "../components/campaigns/CampaignDrawer";
import type { Account, Campaign } from "../types";
import { downloadCsv, fmtNextRun, fmtRelative } from "../utils";

type View = "grid" | "table";

const isRunning = (c: Campaign) => c.status === "running";
const isPaused = (c: Campaign) => c.status === "paused";

export default function Campaigns() {
  const navigate = useNavigate();
  const { notify } = useApp();
  const [view, setView] = useState<View>("grid");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [accountId, setAccountId] = useState("all");
  const [sort, setSort] = useState("recent");
  const [detail, setDetail] = useState<Campaign | null>(null);
  const [toDelete, setToDelete] = useState<Campaign[] | null>(null);
  const [selected, setSelected] = useState<Campaign[]>([]);
  const [busy, setBusy] = useState(false);
  const [selKey, setSelKey] = useState(0);
  const { views, add } = useSavedViews("views:campaigns", [
    { id: "active", name: "Active", query: "", status: "running" },
    { id: "drafts", name: "Drafts", query: "", status: "draft" },
    { id: "needs-attention", name: "Needs attention", query: "", status: "stopped" },
  ]);

  const [overrides, setOverrides] = useState<Record<number, string>>({});
  const accounts = usePolling<Account[]>(() => api.get("/api/accounts"), 30000);
  const campaigns = usePolling<Campaign[]>(() => api.get("/api/campaigns"), 6000);

  // Optimistic status: reflect pause/resume/stop immediately while the API settles.
  const list = useMemo(
    () => (campaigns.data ?? []).map((c) => (overrides[c.id] ? { ...c, status: overrides[c.id] } : c)),
    [campaigns.data, overrides],
  );
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    let out = list.filter((c) => {
      if (status !== "all" && c.status !== status) return false;
      if (accountId !== "all" && c.account_id !== Number(accountId)) return false;
      if (!q) return true;
      return `${c.name} ${c.account_name} ${c.status}`.toLowerCase().includes(q);
    });
    out = [...out].sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "volume") return b.sent_count + b.failed_count - (a.sent_count + a.failed_count);
      if (sort === "next") {
        const av = a.next_run_at ? new Date(a.next_run_at).getTime() : Infinity;
        const bv = b.next_run_at ? new Date(b.next_run_at).getTime() : Infinity;
        return av - bv;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
    return out;
  }, [list, search, status, accountId, sort]);

  const stats = useMemo(() => ({
    total: list.length,
    running: list.filter(isRunning).length,
    paused: list.filter(isPaused).length,
    failed: list.reduce((n, c) => n + c.failed_count, 0),
    sent: list.reduce((n, c) => n + c.sent_count, 0),
  }), [list]);

  const act = async (c: Campaign, verb: "start" | "pause" | "resume" | "stop") => {
    const optimistic = verb === "pause" ? "paused" : verb === "resume" || verb === "start" ? "running" : "stopped";
    setOverrides((o) => ({ ...o, [c.id]: optimistic }));
    try {
      await api.post(`/api/campaigns/${c.id}/${verb}`);
      const past = { start: "started", pause: "paused", resume: "resumed", stop: "stopped" }[verb];
      notify("success", `${c.name} ${past} · ${c.sent_count} delivered, ${c.failed_count} failed so far`);
      await campaigns.refresh();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Action failed");
    } finally {
      setOverrides((o) => {
        const next = { ...o };
        delete next[c.id];
        return next;
      });
    }
  };

  const duplicate = async (c: Campaign) => {
    try {
      await api.post(`/api/campaigns/${c.id}/duplicate`);
      notify("success", "Campaign duplicated as draft");
      campaigns.refresh();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Duplicate failed");
    }
  };

  const bulk = async (verb: "pause" | "resume" | "stop") => {
    if (!selected.length) return;
    setBusy(true);
    try {
      await Promise.all(selected.map((c) => api.post(`/api/campaigns/${c.id}/${verb}`).catch(() => null)));
      notify("success", `${verb[0].toUpperCase() + verb.slice(1)} · ${selected.length} campaign(s)`);
      setSelected([]);
      setSelKey((k) => k + 1);
      campaigns.refresh();
    } finally {
      setBusy(false);
    }
  };

  const remove = async (items: Campaign[]) => {
    try {
      await Promise.all(items.map((c) => api.del(`/api/campaigns/${c.id}`).catch(() => null)));
      notify("success", `Deleted ${items.length} campaign(s)`);
      setToDelete(null);
      setSelected([]);
      setSelKey((k) => k + 1);
      campaigns.refresh();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Delete failed");
    }
  };

  const columns = useMemo<ColumnDef<Campaign, any>[]>(() => [
    {
      accessorKey: "name",
      header: "Campaign",
      cell: ({ row }) => (
        <div className="min-w-0">
          <p className="truncate font-medium">{row.original.name}</p>
          <p className="mono truncate text-[11px] text-muted-foreground">{row.original.account_name}</p>
        </div>
      ),
    },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    {
      accessorKey: "sent_count",
      header: "Delivered",
      cell: ({ row }) => {
        const c = row.original;
        const total = c.sent_count + c.failed_count;
        const rate = total ? Math.round((c.sent_count / total) * 100) : 100;
        return (
          <div className="w-32">
            <div className="flex justify-between text-[11px] text-muted-foreground">
              <span className="tabular text-foreground">{c.sent_count}</span>
              <span className="tabular">{rate}%</span>
            </div>
            <Progress className="mt-1" value={rate} tone={rate >= 90 ? "success" : rate >= 60 ? "accent" : "destructive"} />
          </div>
        );
      },
    },
    { accessorKey: "group_count", header: "Audience", cell: ({ row }) => <span className="tabular text-muted-foreground">{row.original.group_count} groups · {row.original.message_count} msgs</span> },
    { accessorKey: "next_run_at", header: "Next run", cell: ({ row }) => <span className="text-[12px] text-muted-foreground">{fmtNextRun(row.original.next_run_at)}</span> },
    {
      id: "actions",
      header: "",
      enableSorting: false,
      cell: ({ row }) => <RowMenu campaign={row.original} onView={() => setDetail(row.original)} onAct={act} onDuplicate={duplicate} onDelete={() => setToDelete([row.original])} />,
    },
  ], []);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Sequences"
        title="Campaigns"
        description="Design multi-message sequences, target the right audiences and run them on a rate-limit-safe schedule."
        icon={<Send className="h-5 w-5" />}
        actions={<>
          <Button variant="outline" onClick={() => downloadCsv("campaigns.csv", rows as unknown as Record<string, unknown>[])} disabled={!rows.length}>
            <Download className="h-4 w-4" /> Export
          </Button>
          <Button onClick={() => navigate("/campaigns/new")}><Plus className="h-4 w-4" /> New campaign</Button>
        </>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Campaigns" value={stats.total} icon={<Send className="h-4 w-4" />} tone="primary" animate />
        <StatCard label="Running" value={stats.running} icon={<Play className="h-4 w-4" />} tone="success" hint={`${stats.paused} paused`} animate />
        <StatCard label="Messages sent" value={stats.sent} icon={<Sparkles className="h-4 w-4" />} animate />
        <StatCard label="Failures" value={stats.failed} icon={<TriangleAlert className="h-4 w-4" />} tone={stats.failed ? "danger" : "default"} animate />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search campaigns…" className="pl-3" aria-label="Search campaigns" />
        </div>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-36" aria-label="Filter by status">
          <option value="all">All statuses</option>
          <option value="running">Running</option>
          <option value="paused">Paused</option>
          <option value="draft">Draft</option>
          <option value="stopped">Stopped</option>
          <option value="completed">Completed</option>
        </Select>
        <Select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="w-44" aria-label="Filter by account">
          <option value="all">All accounts</option>
          {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value)} className="w-40" aria-label="Sort campaigns">
          <option value="recent">Newest first</option>
          <option value="next">Next to run</option>
          <option value="volume">Most delivered</option>
          <option value="name">Name A–Z</option>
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
          <div className="ml-1 flex rounded-[10px] border border-border bg-muted/50 p-0.5">
            <button onClick={() => setView("grid")} className={`rounded-md p-1.5 ${view === "grid" ? "bg-card text-foreground shadow-panel" : "text-muted-foreground"}`} aria-label="Grid view"><LayoutGrid className="h-3.5 w-3.5" /></button>
            <button onClick={() => setView("table")} className={`rounded-md p-1.5 ${view === "table" ? "bg-card text-foreground shadow-panel" : "text-muted-foreground"}`} aria-label="Table view"><List className="h-3.5 w-3.5" /></button>
          </div>
        </div>
      </div>

      {campaigns.loading && !campaigns.data ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Card key={i}><CardContent className="space-y-3 p-5">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
              <div className="flex gap-2"><Skeleton className="h-5 w-16 rounded-full" /><Skeleton className="h-5 w-20 rounded-full" /></div>
              <Skeleton className="h-2 w-full" />
              <div className="flex justify-between"><Skeleton className="h-3 w-24" /><Skeleton className="h-8 w-20" /></div>
            </CardContent></Card>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<Send className="h-5 w-5" />}
          title={list.length ? "No campaigns match these filters" : "No campaigns yet"}
          description={list.length ? "Try clearing the search or status filter." : "Build a sequence, pick an audience and launch when you are ready."}
          action={<Button onClick={() => navigate("/campaigns/new")}><Plus className="h-4 w-4" /> New campaign</Button>}
        />
      ) : view === "grid" ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((c) => {
            const total = c.sent_count + c.failed_count;
            const rate = total ? Math.round((c.sent_count / total) * 100) : 100;
            return (
              <Card key={c.id} className="group relative overflow-hidden transition-shadow hover:shadow-lift">
                <span className={`absolute inset-x-0 top-0 h-0.5 ${isRunning(c) ? "bg-success" : isPaused(c) ? "bg-warning" : c.status === "stopped" ? "bg-destructive" : "bg-border"}`} />
                <CardContent className="p-5">
                  <div className="flex items-start justify-between gap-2">
                    <button onClick={() => setDetail(c)} className="min-w-0 text-left">
                      <p className="truncate font-display text-[15px] font-semibold group-hover:text-primary">{c.name}</p>
                      <p className="mono mt-0.5 truncate text-[11px] text-muted-foreground">{c.account_name}</p>
                    </button>
                    <RowMenu campaign={c} onView={() => setDetail(c)} onAct={act} onDuplicate={duplicate} onDelete={() => setToDelete([c])} />
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <StatusBadge status={c.status} />
                    <Badge variant="muted">{c.group_count} groups</Badge>
                    <Badge variant="muted">{c.message_count} msgs</Badge>
                    {c.scheduled_start_at && new Date(c.scheduled_start_at) > new Date() && (
                      <Badge variant="info"><CalendarClock className="h-3 w-3" /> {fmtRelative(c.scheduled_start_at)}</Badge>
                    )}
                  </div>

                  <div className="mt-4">
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>{c.sent_count} delivered · {c.failed_count} failed</span>
                      <span className="tabular">{rate}%</span>
                    </div>
                    <Progress className="mt-1.5" value={rate} tone={rate >= 90 ? "success" : rate >= 60 ? "accent" : "destructive"} />
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-border/70 pt-3">
                    <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Timer className="h-3.5 w-3.5" /> {isRunning(c) ? `Next ${fmtNextRun(c.next_run_at)}` : `${c.min_interval_seconds}–${c.max_interval_seconds}s cadence`}
                    </span>
                    <div className="flex gap-1.5">
                      {isRunning(c) ? (
                        <Button size="sm" variant="outline" onClick={() => act(c, "pause")}><Pause className="h-3.5 w-3.5" /> Pause</Button>
                      ) : c.status === "stopped" || c.status === "completed" ? (
                        <Button size="sm" variant="outline" onClick={() => act(c, "start")}><Play className="h-3.5 w-3.5" /> Start</Button>
                      ) : (
                        <Button size="sm" onClick={() => act(c, "resume")}><Play className="h-3.5 w-3.5" /> {isPaused(c) ? "Resume" : "Run"}</Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => setDetail(c)}>Details</Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={rows}
          hideSearch
          pageSize={12}
          getRowId={(c) => String(c.id)}
          enableSelection
          onSelectionChange={setSelected}
          resetSelectionKey={selKey}
          initialSorting={[{ id: "next_run_at", desc: false }]}
          bulkActions={() => (
            <>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => bulk("pause")}><Pause className="h-3.5 w-3.5" /> Pause</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => bulk("resume")}><Play className="h-3.5 w-3.5" /> Resume</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => bulk("stop")}><Square className="h-3.5 w-3.5" /> Stop</Button>
              <Button size="sm" variant="destructive" disabled={busy} onClick={() => setToDelete(selected)}><Trash2 className="h-3.5 w-3.5" /> Delete</Button>
            </>
          )}
          emptyTitle="No campaigns match"
          onRowClick={(c) => setDetail(c)}
        />
      )}

      <CampaignDrawer campaign={detail} onClose={() => setDetail(null)} onChanged={() => campaigns.refresh()} />

      <ConfirmDialog
        open={!!toDelete}
        title="Delete campaigns"
        message={`Delete ${toDelete?.length ?? 0} campaign(s)? Messages and audience groups are kept; delivery history is removed.`}
        confirmLabel="Delete"
        onConfirm={() => toDelete && remove(toDelete)}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
}

function RowMenu({
  campaign,
  onView,
  onAct,
  onDuplicate,
  onDelete,
}: {
  campaign: Campaign;
  onView: () => void;
  onAct: (c: Campaign, verb: "start" | "pause" | "resume" | "stop") => void;
  onDuplicate: (c: Campaign) => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${campaign.name}`} onClick={(e) => e.stopPropagation()}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Campaign</DropdownMenuLabel>
        <DropdownMenuItem onSelect={onView}><SlidersHorizontal className="h-4 w-4" /> Open details</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAct(campaign, "start")}><Play className="h-4 w-4" /> Start</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAct(campaign, "pause")}><Pause className="h-4 w-4" /> Pause</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAct(campaign, "resume")}><Play className="h-4 w-4" /> Resume</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAct(campaign, "stop")}><Square className="h-4 w-4" /> Stop</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => onDuplicate(campaign)}><Copy className="h-4 w-4" /> Duplicate</DropdownMenuItem>
        <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={onDelete}><Trash2 className="h-4 w-4" /> Delete</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}