import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  CheckCircle2,
  Download,
  LogIn,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Trash2,
  UsersRound,
} from "lucide-react";
import { api } from "../api";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  Label,
  Select,
  Switch,
  Textarea,
} from "../components/ui/base";
import { DataTable } from "../components/ui/data-table";
import {
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../components/ui/overlay";
import { EmptyState, MembershipBadge, PageHeader } from "../components/ui/nav";
import { useApp } from "../store";
import { usePolling } from "../lib/hooks";
import type { Account, Group } from "../types";
import { downloadCsv, fmtRelative } from "../utils";

export default function Groups() {
  const { notify } = useApp();
  const [accountId, setAccountId] = useState<number | null>(null);
  const [membership, setMembership] = useState("all");
  const [addMode, setAddMode] = useState<"account" | "multi" | null>(null);
  const [toDelete, setToDelete] = useState<Group | null>(null);
  const [bulkDelete, setBulkDelete] = useState<Group[] | null>(null);
  const [selected, setSelected] = useState<Group[]>([]);

  const accounts = usePolling<Account[]>(() => api.get("/api/accounts"), 15000);
  const activeAccountId = accountId ?? accounts.data?.[0]?.id ?? null;
  const groups = usePolling<Group[]>(
    () => (activeAccountId ? api.get(`/api/accounts/${activeAccountId}/groups`) : Promise.resolve([])),
    7000,
    [activeAccountId],
  );

  const account = (accounts.data ?? []).find((a) => a.id === activeAccountId);
  const data = useMemo(
    () => (groups.data ?? []).filter((g) => membership === "all" || g.membership === membership),
    [groups.data, membership],
  );

  const check = async (g: Group) => {
    await api.post(`/api/groups/${g.id}/check`);
    notify("info", "Membership check queued");
    groups.refresh();
  };
  const join = async (g: Group) => {
    try {
      await api.post(`/api/groups/${g.id}/join`);
      notify("info", "Join queued — Telegram limits respected");
      groups.refresh();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Join failed");
    }
  };
  const toggleAuthorize = async (g: Group, value: boolean) => {
    try {
      await api.patch(`/api/groups/${g.id}`, { join_authorized: value });
      groups.refresh();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Update failed");
    }
  };
  const remove = async (g: Group) => {
    try {
      await api.del(`/api/groups/${g.id}`);
      notify("success", "Group removed");
      setToDelete(null);
      groups.refresh();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Delete failed");
    }
  };
  const bulkCheck = async (rows: Group[]) => {
    await Promise.all(rows.map((g) => api.post(`/api/groups/${g.id}/check`).catch(() => null)));
    notify("info", `Queued checks for ${rows.length} group(s)`);
    groups.refresh();
  };
  const bulkJoin = async (rows: Group[]) => {
    const allowed = rows.filter((g) => g.join_authorized && g.membership !== "member");
    if (!allowed.length) {
      notify("info", "No selected groups are authorized for joining");
      return;
    }
    await Promise.all(allowed.map((g) => api.post(`/api/groups/${g.id}/join`).catch(() => null)));
    notify("info", `Queued joins for ${allowed.length} group(s)`);
    groups.refresh();
  };
  const bulkRemove = async (rows: Group[]) => {
    await Promise.all(rows.map((g) => api.del(`/api/groups/${g.id}`).catch(() => null)));
    notify("success", `Removed ${rows.length} group(s)`);
    setBulkDelete(null);
    groups.refresh();
  };

  const columns = useMemo<ColumnDef<Group, any>[]>(
    () => [
      {
        accessorKey: "title",
        header: "Group",
        cell: ({ row }) => (
          <div className="min-w-0">
            <p className="truncate font-medium">{row.original.title || row.original.username || row.original.link}</p>
            <p className="truncate text-xs text-muted-foreground">{row.original.link}</p>
          </div>
        ),
      },
      {
        accessorKey: "membership",
        header: "Membership",
        cell: ({ row }) => (
          <div className="flex flex-col items-start gap-1">
            <MembershipBadge membership={row.original.membership} />
            {row.original.flood_until && new Date(row.original.flood_until) > new Date() && (
              <span className="text-[11px] text-amber-600 dark:text-amber-400">FloodWait {fmtRelative(row.original.flood_until)}</span>
            )}
          </div>
        ),
      },
      {
        accessorKey: "join_authorized",
        header: "Join allowed",
        cell: ({ row }) => (
          <Switch
            checked={row.original.join_authorized}
            onCheckedChange={(v) => toggleAuthorize(row.original, v)}
            aria-label="Authorize joining"
          />
        ),
      },
      { accessorKey: "sent_count", header: "Sent", cell: ({ row }) => <span className="text-emerald-600 dark:text-emerald-400">{row.original.sent_count}</span> },
      { accessorKey: "failed_count", header: "Failed", cell: ({ row }) => <span className="text-rose-600 dark:text-rose-400">{row.original.failed_count}</span> },
      { accessorKey: "last_sent_at", header: "Last sent", cell: ({ row }) => <span className="text-muted-foreground">{fmtRelative(row.original.last_sent_at)}</span> },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Group actions">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Actions</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => check(row.original)}>
                <RefreshCw className="h-4 w-4" /> Check membership
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => join(row.original)} disabled={!row.original.join_authorized || row.original.membership === "member"}>
                <LogIn className="h-4 w-4" /> Join group
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-rose-600 focus:text-rose-600" onSelect={() => setToDelete(row.original)}>
                <Trash2 className="h-4 w-4" /> Remove
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Groups"
        description="Manage audiences per account, check membership and authorize joins."
        icon={<UsersRound className="h-5 w-5" />}
        actions={
          <>
            <Button variant="outline" onClick={() => setAddMode("multi")} disabled={!accounts.data?.length}>
              <Plus className="h-4 w-4" /> Add to accounts
            </Button>
            <Button onClick={() => setAddMode("account")} disabled={!activeAccountId}>
              <Plus className="h-4 w-4" /> Add groups
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <Select value={activeAccountId ?? ""} onChange={(e) => setAccountId(Number(e.target.value))} className="w-56">
          {(accounts.data ?? []).map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </Select>
        {account && <Badge variant="outline">{groups.data?.length ?? 0} groups</Badge>}
        <Button variant="ghost" size="sm" onClick={() => groups.refresh()}>
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </Button>
      </div>

      {account && (account.status === "error" || (account.flood_until && new Date(account.flood_until) > new Date())) && (
        <Alert variant="warning">
          <AlertTitle>Account restriction</AlertTitle>
          <AlertDescription>
            {account.flood_until && new Date(account.flood_until) > new Date()
              ? `This account is under FloodWait until ${fmtRelative(account.flood_until)}. New checks and joins will resume automatically.`
              : "This account is in an error state. Reconnect it from Telegram Accounts."}
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardContent className="space-y-3 pt-5">
          {!activeAccountId ? (
            <EmptyState icon={<UsersRound className="h-5 w-5" />} title="Add a Telegram account first" description="Groups are scoped to an account." />
          ) : (
            <DataTable
              columns={columns}
              data={data}
              getRowId={(g) => String(g.id)}
              enableSelection
              onSelectionChange={setSelected}
              bulkActions={(rows) => (
                <>
                  <Button variant="outline" size="sm" onClick={() => bulkCheck(rows)}><RefreshCw className="h-3.5 w-3.5" /> Check</Button>
                  <Button variant="outline" size="sm" onClick={() => bulkJoin(rows)}><LogIn className="h-3.5 w-3.5" /> Join</Button>
                  <Button variant="destructive" size="sm" onClick={() => setBulkDelete(rows)}><Trash2 className="h-3.5 w-3.5" /> Remove</Button>
                </>
              )}
              filters={
                <Select value={membership} onChange={(e) => setMembership(e.target.value)} className="w-40">
                  <option value="all">All memberships</option>
                  <option value="member">Member</option>
                  <option value="not_member">Not member</option>
                  <option value="pending">Pending</option>
                  <option value="unknown">Unknown</option>
                </Select>
              }
              toolbar={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => downloadCsv("groups.csv", data as unknown as Record<string, unknown>[])}
                  disabled={!data.length}
                >
                  <Download className="h-4 w-4" /> Export
                </Button>
              }
              searchPlaceholder="Search groups…"
              pageSize={10}
              emptyTitle="No groups yet"
              emptyDescription="Add public links, @usernames or private invite links."
              emptyAction={<Button onClick={() => setAddMode("account")}><Plus className="h-4 w-4" /> Add groups</Button>}
            />
          )}
          {selected.length > 0 && <p className="text-xs text-muted-foreground">{selected.length} group(s) selected</p>}
        </CardContent>
      </Card>

      {addMode && (
        <AddGroupsModal
          open
          mode={addMode}
          accounts={accounts.data ?? []}
          accountId={activeAccountId}
          onClose={() => setAddMode(null)}
          onSaved={() => {
            setAddMode(null);
            groups.refresh();
          }}
          notify={notify}
        />
      )}

      <ConfirmDialog
        open={!!toDelete}
        title="Remove group"
        message={`Remove "${toDelete?.title || toDelete?.link}" from this account?`}
        confirmLabel="Remove"
        onConfirm={() => toDelete && remove(toDelete)}
        onCancel={() => setToDelete(null)}
      />
      <ConfirmDialog
        open={!!bulkDelete}
        title="Remove selected groups"
        message={`Remove ${bulkDelete?.length ?? 0} group(s) from this account?`}
        confirmLabel="Remove all"
        onConfirm={() => bulkDelete && bulkRemove(bulkDelete)}
        onCancel={() => setBulkDelete(null)}
      />
    </div>
  );
}

function AddGroupsModal({
  open,
  mode,
  accounts,
  accountId,
  onClose,
  onSaved,
  notify,
}: {
  open: boolean;
  mode: "account" | "multi";
  accounts: Account[];
  accountId: number | null;
  onClose: () => void;
  onSaved: () => void;
  notify: (k: "success" | "error" | "info", t: string) => void;
}) {
  const [linksText, setLinksText] = useState("");
  const [allAccounts, setAllAccounts] = useState(true);
  const [selected, setSelected] = useState<number[]>([]);
  const [authorized, setAuthorized] = useState(false);
  const [busy, setBusy] = useState(false);

  const links = linksText.split("\n").map((l) => l.trim()).filter(Boolean);
  const toggle = (id: number) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const save = async () => {
    setBusy(true);
    try {
      const account_ids = mode === "account" ? (accountId ? [accountId] : null) : allAccounts ? null : selected;
      const res = await api.post<{ created: number; skipped: number; accounts: number; invalid: string[] }>(
        "/api/groups/bulk",
        { links, account_ids, join_authorized: authorized },
      );
      notify("success", `Added ${res.created} group(s); ${res.skipped} already existed`);
      if (res.invalid?.length) notify("info", `Skipped ${res.invalid.length} invalid link(s)`);
      onSaved();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Could not add groups");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent wide>
        <DialogHeader>
          <DialogTitle>{mode === "account" ? "Add groups to this account" : "Add groups to accounts"}</DialogTitle>
          <DialogDescription>Paste one link per line. Public usernames, t.me links and private invite links are supported.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="links">Group links</Label>
            <Textarea
              id="links"
              className="min-h-32 font-mono text-xs"
              value={linksText}
              onChange={(e) => setLinksText(e.target.value)}
              placeholder={"@group_one\nhttps://t.me/group_two\nhttps://t.me/+AbCdEf123456"}
            />
            <p className="text-xs text-muted-foreground">{links.length} link(s) detected</p>
          </div>

          {mode === "multi" && (
            <div className="space-y-2">
              <Label>Accounts</Label>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant={allAccounts ? "default" : "outline"} onClick={() => setAllAccounts(true)}>
                  All accounts ({accounts.length})
                </Button>
                <Button type="button" size="sm" variant={!allAccounts ? "default" : "outline"} onClick={() => setAllAccounts(false)}>
                  Selected
                </Button>
              </div>
              {!allAccounts && (
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-border p-2">
                  {accounts.map((a) => (
                    <label key={a.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={selected.includes(a.id)} onChange={() => toggle(a.id)} />
                      {a.name}
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          <label className="flex items-start gap-2 rounded-lg border border-border p-3 text-sm">
            <input type="checkbox" className="mt-1" checked={authorized} onChange={(e) => setAuthorized(e.target.checked)} />
            <span>
              <span className="font-medium">Authorize joining</span>
              <span className="block text-xs text-muted-foreground">Allows the account to join where permitted. Never joins automatically.</span>
            </span>
          </label>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={busy || links.length === 0 || (mode === "multi" && !allAccounts && selected.length === 0)}>
            {busy ? "Adding…" : `Add ${links.length || ""} group(s)`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}