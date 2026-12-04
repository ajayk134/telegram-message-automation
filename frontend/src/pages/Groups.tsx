import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { CheckCircle2, CircleDashed, Download, LogIn, MoreHorizontal, Plus, RefreshCw, Trash2, UsersRound } from "lucide-react";
import { api } from "../api";
import { useApp } from "../store";
import { usePolling } from "../lib/hooks";
import { Badge, Button, Input, Label, Select, Switch, Textarea } from "../components/ui/base";
import { DataTable } from "../components/ui/data-table";
import { ConfirmDialog, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../components/ui/overlay";
import { EmptyState, MembershipBadge, PageHeader, StatCard } from "../components/ui/nav";
import type { Account, Group } from "../types";
import { downloadCsv, fmtRelative } from "../utils";

function joinToast(res: { queued?: boolean; message?: string; run_after?: string }): string {
  if (res.queued === false) return res.message || "Join already queued";
  if (res.run_after) {
    return new Date(res.run_after).getTime() > Date.now()
      ? `Queued · joining in ${fmtRelative(res.run_after)}`
      : "Queued · joining shortly";
  }
  return res.message || "Join queued";
}

export default function Groups() {
  const { notify } = useApp();
  const accounts = usePolling<Account[]>(() => api.get("/api/accounts"), 30000);
  const [accountId, setAccountId] = useState<number | "all">("all");
  const groups = usePolling<Group[]>(
    async () => {
      if (accountId !== "all") return api.get<Group[]>(`/api/accounts/${accountId}/groups`);
      const accs = await api.get<Account[]>("/api/accounts");
      const all = await Promise.all(accs.map((a) => api.get<Group[]>(`/api/accounts/${a.id}/groups`).catch(() => [] as Group[])));
      return all.flat();
    },
    15000,
    [accountId],
  );
  const [addOpen, setAddOpen] = useState(false);
  const [linksText, setLinksText] = useState("");
  const [authorized, setAuthorized] = useState(true);
  const [membershipFilter, setMembershipFilter] = useState("all");
  const [selected, setSelected] = useState<Group[]>([]);
  const [toDelete, setToDelete] = useState<Group[] | null>(null);
  const [selKey, setSelKey] = useState(0);

  const accountName = (id: number) => accounts.data?.find((a) => a.id === id)?.name ?? "—";
  const rows = useMemo(() => {
    const list = groups.data ?? [];
    return membershipFilter === "all" ? list : list.filter((g) => g.membership === membershipFilter);
  }, [groups.data, membershipFilter]);

  const stats = useMemo(() => {
    const list = groups.data ?? [];
    return {
      total: list.length,
      member: list.filter((g) => g.membership === "member").length,
      pending: list.filter((g) => g.membership === "pending" || g.membership === "not_member").length,
      reach: list.reduce((n, g) => n + g.sent_count, 0),
    };
  }, [groups.data]);

  const addGroups = async () => {
    const links = linksText.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!links.length) return;
    try {
      const res = await api.post<{ created: number; skipped: number; invalid?: string[] }>("/api/groups/bulk", {
        links,
        account_ids: accountId === "all" ? null : [accountId],
        join_authorized: authorized,
      });
      const parts = [`${res.created} added`];
      if (res.skipped) parts.push(`${res.skipped} already existed`);
      if (res.invalid?.length) parts.push(`${res.invalid.length} invalid`);
      notify(res.invalid?.length ? "error" : "success", parts.join(" · "));
      setAddOpen(false);
      setLinksText("");
      groups.refresh();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Could not add groups");
    }
  };

  const toggleJoinAllowed = async (g: Group, value: boolean) => {
    try {
      await api.patch(`/api/groups/${g.id}`, { join_authorized: value });
      groups.refresh();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Update failed");
    }
  };

  const join = async (g: Group) => {
    try {
      const res = await api.post<{ message: string; run_after?: string }>(`/api/groups/${g.id}/join`);
      notify("info", joinToast(res));
      groups.refresh();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Join failed");
    }
  };

  const check = async (g: Group) => {
    try {
      await api.post(`/api/groups/${g.id}/check`);
      notify("info", "Membership check queued");
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Check failed");
    }
  };

  const bulkJoin = async (sel: Group[]) => {
    const allowed = sel.filter((g) => g.join_authorized && g.membership !== "member");
    if (!allowed.length) return notify("info", "No selected groups are authorized to join");
    await Promise.all(allowed.map((g) => api.post(`/api/groups/${g.id}/join`).catch(() => null)));
    notify("info", `Queued ${allowed.length} paced join(s)`);
    setSelected([]);
    setSelKey((k) => k + 1);
    groups.refresh();
  };

  const removeMany = async (sel: Group[]) => {
    await Promise.all(sel.map((g) => api.del(`/api/groups/${g.id}`).catch(() => null)));
    notify("success", `Removed ${sel.length} group(s)`);
    setSelected([]);
    setSelKey((k) => k + 1);
    setToDelete(null);
    groups.refresh();
  };

  const columns: ColumnDef<Group, any>[] = [
    { accessorKey: "title", header: "Group", cell: ({ row }) => (
      <div className="min-w-0">
        <p className="truncate font-medium">{row.original.title || row.original.username || row.original.link}</p>
        <p className="mono truncate text-[11px] text-muted-foreground">{row.original.link}</p>
      </div>
    ) },
    { accessorKey: "account_id", header: "Account", cell: ({ row }) => <span className="text-[13px] text-muted-foreground">{accountName(row.original.account_id)}</span> },
    { accessorKey: "membership", header: "Membership", cell: ({ row }) => <MembershipBadge membership={row.original.membership} /> },
    { accessorKey: "join_authorized", header: "Join allowed", cell: ({ row }) => (
      <Switch checked={row.original.join_authorized} onCheckedChange={(v) => toggleJoinAllowed(row.original, v)} aria-label="Authorize joining" />
    ) },
    { accessorKey: "sent_count", header: "Sent", cell: ({ row }) => <span className="tabular text-success">{row.original.sent_count}</span> },
    { accessorKey: "failed_count", header: "Failed", cell: ({ row }) => <span className="tabular text-destructive">{row.original.failed_count}</span> },
    { accessorKey: "last_checked_at", header: "Checked", cell: ({ row }) => <span className="text-[12px] text-muted-foreground">{fmtRelative(row.original.last_checked_at)}</span> },
    { id: "actions", header: "", enableSorting: false, cell: ({ row }) => (
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="Group actions"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem disabled={!row.original.join_authorized || row.original.membership === "member"} onSelect={() => join(row.original)}><LogIn className="h-4 w-4" /> Join group</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => check(row.original)}><RefreshCw className="h-4 w-4" /> Re-check membership</DropdownMenuItem>
          <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setToDelete([row.original])}><Trash2 className="h-4 w-4" /> Remove</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ) },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Audience"
        title="Groups & channels"
        description="Manage where your accounts can post. Joins are queued idempotently and paced to respect Telegram limits."
        icon={<UsersRound className="h-5 w-5" />}
        actions={
          <>
            <Button variant="outline" onClick={() => downloadCsv("audience.csv", rows as unknown as Record<string, unknown>[])} disabled={!rows.length}><Download className="h-4 w-4" /> Export</Button>
            <Button onClick={() => setAddOpen(true)}><Plus className="h-4 w-4" /> Add groups</Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Audience" value={stats.total} icon={<UsersRound className="h-4 w-4" />} tone="primary" animate />
        <StatCard label="Members" value={stats.member} icon={<CheckCircle2 className="h-4 w-4" />} tone="success" animate />
        <StatCard label="Awaiting join" value={stats.pending} icon={<CircleDashed className="h-4 w-4" />} tone="warning" animate />
        <StatCard label="Messages sent" value={stats.reach} hint="across targets" animate />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select value={String(accountId)} onChange={(e) => setAccountId(e.target.value === "all" ? "all" : Number(e.target.value))} className="w-52">
          <option value="all">All accounts</option>
          {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </Select>
        <Select value={membershipFilter} onChange={(e) => setMembershipFilter(e.target.value)} className="w-40">
          <option value="all">All membership</option>
          <option value="member">Member</option>
          <option value="not_member">Not member</option>
          <option value="pending">Pending</option>
          <option value="unknown">Unknown</option>
        </Select>
      </div>

      <DataTable
        columns={columns}
        data={rows}
        searchPlaceholder="Search groups…"
        pageSize={12}
        getRowId={(g) => String(g.id)}
        enableSelection
        onSelectionChange={setSelected}
        resetSelectionKey={selKey}
        bulkActions={(sel) => (
          <>
            <Button size="sm" variant="outline" onClick={() => bulkJoin(sel)}><LogIn className="h-3.5 w-3.5" /> Join</Button>
            <Button size="sm" variant="destructive" onClick={() => setToDelete(sel)}><Trash2 className="h-3.5 w-3.5" /> Remove</Button>
          </>
        )}
        emptyTitle="No groups yet"
        emptyDescription="Add group or channel links to build your audience."
        emptyAction={<Button size="sm" onClick={() => setAddOpen(true)}><Plus className="h-3.5 w-3.5" /> Add groups</Button>}
      />

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add groups</DialogTitle>
            <DialogDescription>Paste public @usernames or t.me links, one per line.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="group-links">Group links</Label>
              <Textarea id="group-links" className="min-h-32 mono text-xs" value={linksText} onChange={(e) => setLinksText(e.target.value)} placeholder={"@group_one\nhttps://t.me/group_two"} />
            </div>
            <label className="flex items-center justify-between rounded-xl border border-border p-3 text-[13px]">
              <span><span className="font-medium">Authorize joining</span><span className="mt-0.5 block text-xs text-muted-foreground">Permits the account to join. Joins are never automatic and are paced.</span></span>
              <Switch checked={authorized} onCheckedChange={setAuthorized} />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button onClick={addGroups} disabled={!linksText.trim()}>Add to {accountId === "all" ? "all accounts" : accountName(Number(accountId))}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!toDelete}
        title="Remove groups"
        message={`Remove ${toDelete?.length ?? 0} group(s) from your audience? This does not leave the Telegram group.`}
        confirmLabel="Remove"
        onConfirm={() => toDelete && removeMany(toDelete)}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
}
