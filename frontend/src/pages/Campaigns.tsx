import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Bookmark,
  Download,
  LayoutGrid,
  List,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Search,
  Send,
  Sparkles,
  Square,
  Table2,
} from "lucide-react";
import { api } from "../api";
import {
  Badge,
  Button,
  Card,
  CardContent,
  Input,
  Progress,
  Select,
} from "../components/ui/base";
import { DataTable } from "../components/ui/data-table";
import {
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../components/ui/overlay";
import { EmptyState, PageHeader, Spinner, StatCard, StatusBadge } from "../components/ui/nav";
import { CampaignDetailSheet } from "../components/campaigns/CampaignDetail";
import { CampaignEditor } from "../components/campaigns/CampaignEditor";
import { GlobalCampaignModal } from "../components/campaigns/GlobalCampaignModal";
import { TemplatesSheet } from "../components/campaigns/TemplatesSheet";
import { useApp } from "../store";
import { usePolling } from "../lib/hooks";
import type { Account, Campaign } from "../types";
import { categorizeError, downloadCsv, fmtNextRun, fmtRelative } from "../utils";

interface Batch {
  batch_id: string;
  name: string;
  total: number;
  running: number;
  paused: number;
  stopped: number;
  draft: number;
}

type View = "cards" | "table" | "board";

export default function Campaigns() {
  const { notify } = useApp();
  const [view, setView] = useState<View>("cards");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [accountFilter, setAccountFilter] = useState("all");
  const [sortBy, setSortBy] = useState("recent");

  const [editor, setEditor] = useState<Campaign | "new" | null>(null);
  const [globalOpen, setGlobalOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [detail, setDetail] = useState<Campaign | null>(null);
  const [toDelete, setToDelete] = useState<Campaign | null>(null);
  const [selected, setSelected] = useState<Campaign[]>([]);
  const [bulkToDelete, setBulkToDelete] = useState<Campaign[] | null>(null);

  const accounts = usePolling<Account[]>(() => api.get("/api/accounts"), 15000);
  const campaigns = usePolling<Campaign[]>(() => api.get("/api/campaigns"), 7000);
  const batches = usePolling<Batch[]>(() => api.get("/api/campaigns/batches"), 10000);

  const refreshAll = () => {
    campaigns.refresh();
    batches.refresh();
  };

  const action = async (c: Campaign, verb: string) => {
    try {
      await api.post(`/api/campaigns/${c.id}/${verb}`);
      notify("success", `Campaign ${verb === "stop" ? "stopped" : verb === "pause" ? "paused" : verb + "d"}`);
      refreshAll();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Action failed");
    }
  };

  const batchAction = async (batchId: string, verb: string) => {
    try {
      const res = await api.post<{ updated: number }>(`/api/campaigns/batch/${batchId}/${verb}`);
      notify("success", `${res.updated} campaign(s) ${verb === "stop" ? "stopped" : verb + "d"}`);
      refreshAll();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Batch action failed");
    }
  };

  const controlAll = async (verb: string) => {
    try {
      const res = await api.post<{ updated: number }>(`/api/campaigns/control/${verb}`);
      notify("success", `${verb === "resume" ? "Resume" : verb[0].toUpperCase() + verb.slice(1)} all: ${res.updated} campaign(s)`);
      refreshAll();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Global control failed");
    }
  };

  const bulkVerb = async (rows: Campaign[], verb: string) => {
    try {
      await Promise.all(rows.map((c) => api.post(`/api/campaigns/${c.id}/${verb}`).catch(() => null)));
      notify("success", `${verb === "stop" ? "Stopped" : verb[0].toUpperCase() + verb.slice(1) + "d"} ${rows.length} campaign(s)`);
      setSelected([]);
      refreshAll();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Bulk action failed");
    }
  };

  const bulkDelete = async (rows: Campaign[]) => {
    await Promise.all(rows.map((c) => api.del(`/api/campaigns/${c.id}`).catch(() => null)));
    notify("success", `Deleted ${rows.length} campaign(s)`);
    setSelected([]);
    refreshAll();
  };

  const duplicate = async (c: Campaign) => {
    try {
      await api.post(`/api/campaigns/${c.id}/duplicate`);
      notify("success", "Campaign duplicated as draft");
      refreshAll();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Duplicate failed");
    }
  };

  const remove = async (c: Campaign) => {
    try {
      await api.del(`/api/campaigns/${c.id}`);
      notify("success", "Campaign deleted");
      setToDelete(null);
      refreshAll();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Delete failed");
    }
  };

  const all = campaigns.data ?? [];
  const filtered = useMemo(() => {
    const list = all.filter((c) => {
      const hay = `${c.name} ${c.account_name}`.toLowerCase();
      if (search && !hay.includes(search.toLowerCase())) return false;
      if (statusFilter !== "all" && c.status !== statusFilter) return false;
      if (accountFilter !== "all" && c.account_id !== Number(accountFilter)) return false;
      return true;
    });
    const sorted = [...list];
    if (sortBy === "name") sorted.sort((a, b) => a.name.localeCompare(b.name));
    else if (sortBy === "sent") sorted.sort((a, b) => b.sent_count - a.sent_count);
    else sorted.sort((a, b) => b.id - a.id);
    return sorted;
  }, [all, search, statusFilter, accountFilter, sortBy]);

  const running = all.filter((c) => c.status === "running").length;
  const paused = all.filter((c) => c.status === "paused").length;
  const drafts = all.filter((c) => c.status === "draft" || c.status === "stopped").length;
  const totalSent = all.reduce((s, c) => s + c.sent_count, 0);
  const totalFailed = all.reduce((s, c) => s + c.failed_count, 0);

  const columns = useMemo<ColumnDef<Campaign, any>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Campaign",
        cell: ({ row }) => (
          <div className="min-w-0">
            <p className="truncate font-medium">{row.original.name}</p>
            <p className="truncate text-xs text-muted-foreground">{row.original.account_name}{row.original.batch_id ? " · global" : ""}</p>
          </div>
        ),
      },
      { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
      { accessorKey: "sent_count", header: "Sent", cell: ({ row }) => <span className="text-emerald-600 dark:text-emerald-400">{row.original.sent_count}</span> },
      { accessorKey: "failed_count", header: "Failed", cell: ({ row }) => <span className="text-rose-600 dark:text-rose-400">{row.original.failed_count}</span> },
      { accessorKey: "sent_today", header: "Today", cell: ({ row }) => <span>{row.original.sent_today}/{row.original.daily_limit}</span> },
      { accessorKey: "next_run_at", header: "Next run", cell: ({ row }) => <span className="text-muted-foreground">{fmtNextRun(row.original.next_run_at)}</span> },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Campaign actions"><MoreHorizontal className="h-4 w-4" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setDetail(row.original)}>Details</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setEditor(row.original)}>Edit</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => duplicate(row.original)}>Duplicate</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-rose-600 focus:text-rose-600" onSelect={() => setToDelete(row.original)}>Delete</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  if (!campaigns.data) {
    return <div className="flex h-72 items-center justify-center text-primary"><Spinner className="h-6 w-6" /></div>;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campaigns"
        description="Create, schedule and monitor campaigns across every account."
        icon={<Send className="h-5 w-5" />}
        actions={
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">
                  <Pause className="h-4 w-4" /> Batch controls
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Apply to every campaign</DropdownMenuLabel>
                <DropdownMenuItem onSelect={() => controlAll("resume")}>
                  <Play className="h-4 w-4" /> Resume all
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => controlAll("pause")}>
                  <Pause className="h-4 w-4" /> Pause all
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-rose-600 focus:text-rose-600" onSelect={() => controlAll("stop")}>
                  <Square className="h-4 w-4" /> Stop all
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="outline" onClick={() => setTemplatesOpen(true)}><Bookmark className="h-4 w-4" /> Templates</Button>
            <Button variant="outline" onClick={() => setGlobalOpen(true)} disabled={!accounts.data?.length}><Sparkles className="h-4 w-4" /> Global</Button>
            <Button onClick={() => setEditor("new")} disabled={!accounts.data?.length}><Plus className="h-4 w-4" /> New campaign</Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Active" value={running} tone="success" icon={<Play className="h-4 w-4" />} animate />
        <StatCard label="Paused" value={paused} tone="warning" icon={<Pause className="h-4 w-4" />} animate />
        <StatCard label="Draft / stopped" value={drafts} icon={<Square className="h-4 w-4" />} animate />
        <StatCard label="Total sent" value={totalSent} tone="primary" animate />
        <StatCard label="Total failed" value={totalFailed} tone={totalFailed ? "danger" : "default"} animate />
      </div>

      {(batches.data ?? []).length > 0 && (
        <Card>
          <CardContent className="space-y-2 pt-5">
            <div className="mb-1 flex items-center justify-between">
              <p className="text-sm font-semibold">Global campaigns</p>
              <span className="text-xs text-muted-foreground">Control every account in a batch</span>
            </div>
            {(batches.data ?? []).map((b) => (
              <div key={b.batch_id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 p-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium">{b.name}</p>
                  <p className="text-xs text-muted-foreground">{b.total} accounts · {b.running} running · {b.paused} paused · {b.draft} draft</p>
                </div>
                <div className="flex gap-1.5">
                  <Button size="sm" variant="outline" onClick={() => batchAction(b.batch_id, "start")}>Start all</Button>
                  <Button size="sm" variant="outline" onClick={() => batchAction(b.batch_id, "pause")}>Pause all</Button>
                  <Button size="sm" variant="outline" onClick={() => batchAction(b.batch_id, "stop")}>Stop all</Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="space-y-4 pt-5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search campaigns…" className="pl-9" />
            </div>
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-36">
              <option value="all">All statuses</option>
              <option value="running">Running</option>
              <option value="paused">Paused</option>
              <option value="draft">Draft</option>
              <option value="stopped">Stopped</option>
            </Select>
            <Select value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)} className="w-44">
              <option value="all">All accounts</option>
              {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
            <Select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="w-36">
              <option value="recent">Newest</option>
              <option value="name">Name</option>
              <option value="sent">Most sent</option>
            </Select>
            <div className="ml-auto flex items-center gap-1 rounded-lg border border-border p-0.5">
              {[
                { key: "cards" as const, icon: LayoutGrid, label: "Cards" },
                { key: "table" as const, icon: Table2, label: "Table" },
                { key: "board" as const, icon: List, label: "Board" },
              ].map((v) => (
                <button
                  key={v.key}
                  onClick={() => setView(v.key)}
                  title={v.label}
                  className={`rounded-md p-1.5 ${view === v.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent"}`}
                >
                  <v.icon className="h-4 w-4" />
                </button>
              ))}
            </div>
            <Button variant="outline" size="sm" onClick={() => downloadCsv("campaigns.csv", filtered as unknown as Record<string, unknown>[])} disabled={!filtered.length}>
              <Download className="h-4 w-4" /> Export
            </Button>
          </div>

          {all.length === 0 ? (
            <EmptyState
              icon={<Send className="h-5 w-5" />}
              title="No campaigns yet"
              description="Create a campaign, or use a global campaign to target all accounts at once."
              action={<Button onClick={() => setEditor("new")}><Plus className="h-4 w-4" /> New campaign</Button>}
            />
          ) : filtered.length === 0 ? (
            <EmptyState icon={<Search className="h-5 w-5" />} title="No campaigns match your filters" description="Adjust the search or status filter." />
          ) : view === "table" ? (
            <DataTable
              columns={columns}
              data={filtered}
              searchPlaceholder="Search campaigns…"
              hideSearch
              pageSize={10}
              getRowId={(c) => String(c.id)}
              enableSelection
              onSelectionChange={setSelected}
              bulkActions={(rows) => (
                <>
                  <Button size="sm" variant="outline" onClick={() => bulkVerb(rows, "resume")}>
                    <Play className="h-3.5 w-3.5" /> Resume
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => bulkVerb(rows, "pause")}>
                    <Pause className="h-3.5 w-3.5" /> Pause
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => bulkVerb(rows, "stop")}>
                    <Square className="h-3.5 w-3.5" /> Stop
                  </Button>
                  <Button size="sm" variant="destructive" onClick={() => setBulkToDelete(rows)}>
                    Delete
                  </Button>
                </>
              )}
              emptyTitle="No campaigns"
            />
          ) : view === "board" ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {(["draft", "running", "paused", "stopped"] as const).map((status) => (
                <div key={status} className="space-y-2">
                  <div className="flex items-center justify-between px-1">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{status}</p>
                    <Badge variant="muted">{filtered.filter((c) => c.status === status).length}</Badge>
                  </div>
                  <div className="min-h-24 space-y-2 rounded-xl border border-dashed border-border p-2">
                    {filtered.filter((c) => c.status === status).map((c) => (
                      <button key={c.id} onClick={() => setDetail(c)} className="w-full rounded-lg border border-border bg-card p-3 text-left shadow-xs transition hover:border-primary/40 hover:shadow-sm">
                        <p className="truncate text-sm font-medium">{c.name}</p>
                        <p className="truncate text-xs text-muted-foreground">{c.account_name}</p>
                        <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                          <span>{c.sent_today}/{c.daily_limit} today</span>
                          <span>{c.sent_count} sent</span>
                        </div>
                        <Progress className="mt-1.5 h-1" value={c.daily_limit ? (c.sent_today / c.daily_limit) * 100 : 0} />
                      </button>
                    ))}
                    {filtered.filter((c) => c.status === status).length === 0 && <p className="py-4 text-center text-xs text-muted-foreground">Empty</p>}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
              {filtered.map((c) => (
                <CampaignCard
                  key={c.id}
                  campaign={c}
                  onAction={action}
                  onOpen={() => setDetail(c)}
                  onEdit={() => setEditor(c)}
                  onDuplicate={() => duplicate(c)}
                  onDelete={() => setToDelete(c)}
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {editor && (
        <CampaignEditor
          accounts={accounts.data ?? []}
          campaign={editor === "new" ? null : editor}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            refreshAll();
          }}
          notify={notify}
        />
      )}
      {globalOpen && (
        <GlobalCampaignModal
          accounts={accounts.data ?? []}
          onClose={() => setGlobalOpen(false)}
          onSaved={() => {
            setGlobalOpen(false);
            refreshAll();
          }}
          notify={notify}
        />
      )}
      {templatesOpen && (
        <TemplatesSheet
          open={templatesOpen}
          onOpenChange={setTemplatesOpen}
          accounts={accounts.data ?? []}
          onUsed={refreshAll}
          notify={notify}
        />
      )}
      {detail && (
        <CampaignDetailSheet
          campaign={detail}
          onClose={() => setDetail(null)}
          onChanged={refreshAll}
          onEdit={(c) => { setDetail(null); setEditor(c); }}
          onDelete={(c) => { setDetail(null); setToDelete(c); }}
          notify={notify}
        />
      )}
      <ConfirmDialog
        open={!!toDelete}
        title="Delete campaign"
        message={`Delete "${toDelete?.name}"? Scheduled jobs for it will be cancelled.`}
        confirmLabel="Delete"
        onConfirm={() => toDelete && remove(toDelete)}
        onCancel={() => setToDelete(null)}
      />
      <ConfirmDialog
        open={!!bulkToDelete}
        title="Delete selected campaigns"
        message={`Delete ${bulkToDelete?.length ?? 0} campaign(s)? Scheduled jobs will be cancelled.`}
        confirmLabel="Delete all"
        onConfirm={() => bulkToDelete && bulkDelete(bulkToDelete).then(() => setBulkToDelete(null))}
        onCancel={() => setBulkToDelete(null)}
      />
    </div>
  );
}

function CampaignCard({
  campaign: c,
  onAction,
  onOpen,
  onEdit,
  onDuplicate,
  onDelete,
}: {
  campaign: Campaign;
  onAction: (c: Campaign, verb: string) => void;
  onOpen: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const error = categorizeError(c.last_error);
  return (
    <Card className="flex flex-col p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <button onClick={onOpen} className="truncate text-left font-semibold hover:underline">{c.name}</button>
            {c.batch_id && <Badge variant="default">Global</Badge>}
          </div>
          <p className="truncate text-xs text-muted-foreground">{c.account_name}</p>
        </div>
        <StatusBadge status={c.status} />
      </div>

      <div className="mt-3">
        <div className="mb-1 flex justify-between text-xs text-muted-foreground">
          <span>{c.sent_today} / {c.daily_limit} sent today</span>
          <span>{fmtNextRun(c.next_run_at)}</span>
        </div>
        <Progress value={c.daily_limit ? (c.sent_today / c.daily_limit) * 100 : 0} />
      </div>

      <div className="mt-3 grid grid-cols-4 gap-1.5 text-center text-xs">
        <div className="flex flex-col items-center rounded-lg bg-muted/50 py-1.5"><p className="font-semibold">{c.sent_count}</p><p className="text-muted-foreground">sent</p></div>
        <div className="flex flex-col items-center rounded-lg bg-muted/50 py-1.5"><p className="font-semibold">{c.failed_count}</p><p className="text-muted-foreground">failed</p></div>
        <div className="flex flex-col items-center rounded-lg bg-muted/50 py-1.5"><p className="font-semibold">{c.message_count}</p><p className="text-muted-foreground">msgs</p></div>
        <div className="flex flex-col items-center rounded-lg bg-muted/50 py-1.5"><p className="font-semibold">{c.group_count}</p><p className="text-muted-foreground">groups</p></div>
      </div>

      <p className="mt-2 text-[11px] text-muted-foreground">{c.min_interval_seconds}–{c.max_interval_seconds}s · {c.operating_hours_start}–{c.operating_hours_end} · {c.timezone}</p>
      {(c.scheduled_start_at || c.max_sends_per_target > 0) && (
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {c.scheduled_start_at && <Badge variant="info">Starts {fmtNextRun(c.scheduled_start_at)}</Badge>}
          {c.max_sends_per_target > 0 && (
            <Badge variant="muted">{c.sent_count}/{c.max_sends_per_target * c.group_count} of quota</Badge>
          )}
          {c.completed_at && <Badge variant="success">Completed</Badge>}
        </div>
      )}
      {c.last_error && (
        <p className="mt-1 truncate text-xs text-amber-600 dark:text-amber-400" title={c.last_error}>{error.label}: {c.last_error}</p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {c.status !== "running" ? (
          <Button size="sm" onClick={() => onAction(c, c.status === "paused" ? "resume" : "start")}>
            <Play className="h-3.5 w-3.5" /> {c.status === "paused" ? "Resume" : "Start"}
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={() => onAction(c, "pause")}><Pause className="h-3.5 w-3.5" /> Pause</Button>
        )}
        <Button size="sm" variant="ghost" onClick={onOpen}>Details</Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="ghost" className="ml-auto" aria-label="More actions"><MoreHorizontal className="h-4 w-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Manage</DropdownMenuLabel>
            <DropdownMenuItem onSelect={onEdit}>Edit</DropdownMenuItem>
            <DropdownMenuItem onSelect={onDuplicate}>Duplicate</DropdownMenuItem>
            {c.status === "running" && <DropdownMenuItem onSelect={() => onAction(c, "stop")}>Stop</DropdownMenuItem>}
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-rose-600 focus:text-rose-600" onSelect={onDelete}>Delete</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </Card>
  );
}