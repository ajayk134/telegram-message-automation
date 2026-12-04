import { useEffect, useState } from "react";
import { api } from "../api";
import { Button, Card, ConfirmDialog, Empty, Field, MembershipBadge, Modal, Spinner, Toggle } from "../components/ui";
import { useApp } from "../store";
import type { Account, Group } from "../types";
import { fmtRelative } from "../utils";

export default function Groups() {
  const { notify } = useApp();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState<number | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [toDelete, setToDelete] = useState<Group | null>(null);

  useEffect(() => {
    api.get<Account[]>("/api/accounts").then((a) => {
      setAccounts(a);
      if (a.length && accountId === null) setAccountId(a[0].id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = async () => {
    if (accountId === null) return;
    try {
      setGroups(await api.get<Group[]>(`/api/accounts/${accountId}/groups`));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    load();
    const id = setInterval(load, 7000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId]);

  const check = async (g: Group) => {
    await api.post(`/api/groups/${g.id}/check`);
    notify("info", "Membership check queued");
  };
  const join = async (g: Group) => {
    try {
      await api.post(`/api/groups/${g.id}/join`);
      notify("info", "Join queued — Telegram limits are respected");
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Join failed");
    }
  };
  const authorize = async (g: Group, value: boolean) => {
    await api.patch(`/api/groups/${g.id}`, { join_authorized: value });
    load();
  };
  const remove = async (g: Group) => {
    await api.del(`/api/groups/${g.id}`);
    notify("success", "Group removed");
    setToDelete(null);
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Groups</h1>
          <p className="text-sm text-slate-400">Membership and delivery status per account</p>
        </div>
        <div className="flex items-center gap-2">
          <select className="input max-w-xs" value={accountId ?? ""} onChange={(e) => setAccountId(Number(e.target.value))}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
          <Button onClick={() => setAddOpen(true)} disabled={accountId === null}>+ Add group</Button>
          <Button variant="ghost" onClick={() => setBulkOpen(true)} disabled={accounts.length === 0}>
            Add to accounts
          </Button>
        </div>
      </div>

      {accountId === null ? (
        <Card><Empty text="Add a Telegram account first." /></Card>
      ) : loading ? (
        <div className="flex h-40 items-center justify-center text-brand-600"><Spinner className="h-6 w-6" /></div>
      ) : groups.length === 0 ? (
        <Card><Empty text="No groups yet. Add public links, @usernames or private invite links." /></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {groups.map((g) => (
            <Card key={g.id} className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{g.title || g.username || g.link}</p>
                  <p className="truncate text-xs text-slate-400">{g.link}</p>
                </div>
                <MembershipBadge value={g.membership} />
              </div>
              <div className="flex items-center gap-4 text-xs text-slate-400">
                <span>✅ {g.sent_count} sent</span>
                <span>⚠️ {g.failed_count} failed</span>
                <span>Last: {fmtRelative(g.last_sent_at)}</span>
              </div>
              {g.flood_until && new Date(g.flood_until) > new Date() && (
                <p className="text-xs text-amber-500">FloodWait active until {fmtRelative(g.flood_until)}</p>
              )}
              {g.last_error && <p className="truncate text-xs text-rose-500" title={g.last_error}>{g.last_error}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="ghost" onClick={() => check(g)}>Check</Button>
                {g.membership !== "member" && (
                  <Button variant="ghost" onClick={() => join(g)} disabled={!g.join_authorized}>Join</Button>
                )}
                <Toggle checked={g.join_authorized} onChange={(v) => authorize(g, v)} label="Authorize join" />
                <Button variant="ghost" className="ml-auto text-rose-600" onClick={() => setToDelete(g)}>Remove</Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {accountId !== null && (
        <AddGroupModal
          open={addOpen}
          accountId={accountId}
          onClose={() => setAddOpen(false)}
          onSaved={() => {
            setAddOpen(false);
            load();
          }}
          notify={notify}
        />
      )}

      <BulkAddGroupModal
        open={bulkOpen}
        accounts={accounts}
        onClose={() => setBulkOpen(false)}
        onSaved={() => {
          setBulkOpen(false);
          load();
        }}
        notify={notify}
      />

      <ConfirmDialog
        open={!!toDelete}
        title="Remove group"
        message={`Remove "${toDelete?.title || toDelete?.link}" from this account?`}
        confirmLabel="Remove"
        onConfirm={() => toDelete && remove(toDelete)}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
}

function AddGroupModal({
  open,
  accountId,
  onClose,
  onSaved,
  notify,
}: {
  open: boolean;
  accountId: number;
  onClose: () => void;
  onSaved: () => void;
  notify: (k: "success" | "error" | "info", t: string) => void;
}) {
  const [linksText, setLinksText] = useState("");
  const [authorized, setAuthorized] = useState(false);
  const [busy, setBusy] = useState(false);

  const links = linksText.split("\n").map((l) => l.trim()).filter(Boolean);

  const save = async () => {
    setBusy(true);
    try {
      const res = await api.post<{ created: number; skipped: number; invalid: string[] }>(
        "/api/groups/bulk",
        { links, account_ids: [accountId], join_authorized: authorized },
      );
      notify(
        "success",
        `Added ${res.created} group(s)${res.skipped ? `, ${res.skipped} already existed` : ""}`,
      );
      if (res.invalid?.length) notify("info", `Skipped invalid links: ${res.invalid.length}`);
      onSaved();
      setLinksText("");
      setAuthorized(false);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Could not add groups");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Add groups to this account" wide>
      <Field
        label="Group links"
        hint="One per line: @username, https://t.me/name, or private https://t.me/+invite links"
      >
        <textarea
          className="input min-h-[120px] font-mono text-xs"
          value={linksText}
          onChange={(e) => setLinksText(e.target.value)}
          placeholder={"@group_one\nhttps://t.me/group_two\nhttps://t.me/+AbCdEf123456"}
          autoFocus
        />
      </Field>
      <p className="mt-1 text-xs text-slate-400">{links.length} link(s) detected</p>
      <div className="mt-4">
        <Toggle
          checked={authorized}
          onChange={setAuthorized}
          label="I authorise this account to join these groups where permitted"
        />
        <p className="mt-1 text-xs text-slate-400">Required before the account can send join requests. Never joins automatically.</p>
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button onClick={save} loading={busy} disabled={links.length === 0}>
          Add {links.length || ""} group(s)
        </Button>
      </div>
    </Modal>
  );
}

function BulkAddGroupModal({
  open,
  accounts,
  onClose,
  onSaved,
  notify,
}: {
  open: boolean;
  accounts: Account[];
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

  const toggle = (id: number) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const save = async () => {
    setBusy(true);
    try {
      const res = await api.post<{ created: number; skipped: number; accounts: number; invalid: string[] }>(
        "/api/groups/bulk",
        { links, account_ids: allAccounts ? null : selected, join_authorized: authorized },
      );
      notify(
        "success",
        `Added ${res.created} group(s) across ${res.accounts} account(s)${res.skipped ? `, ${res.skipped} already existed` : ""}`,
      );
      if (res.invalid?.length) notify("info", `Skipped invalid links: ${res.invalid.length}`);
      onSaved();
      setLinksText("");
      setSelected([]);
      setAuthorized(false);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Could not add group");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Add groups to accounts" wide>
      <Field
        label="Group links"
        hint="One per line: @username, https://t.me/name, or private https://t.me/+invite links"
      >
        <textarea
          className="input min-h-[120px] font-mono text-xs"
          value={linksText}
          onChange={(e) => setLinksText(e.target.value)}
          placeholder={"@group_one\nhttps://t.me/group_two\nhttps://t.me/+AbCdEf123456"}
          autoFocus
        />
      </Field>
      <p className="mt-1 text-xs text-slate-400">{links.length} link(s) detected</p>

      <div className="mt-4">
        <p className="label">Accounts</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setAllAccounts(true)}
            className={`rounded-lg px-3 py-1.5 text-sm ${allAccounts ? "bg-brand-600 text-white" : "border border-slate-200 dark:border-slate-700"}`}
          >
            All accounts ({accounts.length})
          </button>
          <button
            type="button"
            onClick={() => setAllAccounts(false)}
            className={`rounded-lg px-3 py-1.5 text-sm ${!allAccounts ? "bg-brand-600 text-white" : "border border-slate-200 dark:border-slate-700"}`}
          >
            Selected accounts
          </button>
        </div>
        {!allAccounts && (
          <div className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2 dark:border-slate-800">
            {accounts.map((a) => (
              <label key={a.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={selected.includes(a.id)} onChange={() => toggle(a.id)} />
                {a.name}
              </label>
            ))}
          </div>
        )}
      </div>

      <div className="mt-4">
        <Toggle checked={authorized} onChange={setAuthorized} label="I authorise joining this group where permitted" />
      </div>

      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button
          onClick={save}
          loading={busy}
          disabled={links.length === 0 || (!allAccounts && selected.length === 0)}
        >
          Add to accounts
        </Button>
      </div>
    </Modal>
  );
}
