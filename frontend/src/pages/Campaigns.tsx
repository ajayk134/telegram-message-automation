import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../api";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Empty,
  Field,
  Modal,
  Progress,
  Spinner,
  Toggle,
} from "../components/ui";
import { useApp } from "../store";
import type { Account, Campaign, CampaignTarget, Group, Message } from "../types";
import { fmtDate, fmtRelative } from "../utils";

interface Batch {
  batch_id: string;
  name: string;
  total: number;
  running: number;
  paused: number;
  stopped: number;
  draft: number;
}

interface CampaignDetail {
  campaign: Campaign;
  messages: { id: number; text: string; enabled: boolean }[];
  targets: CampaignTarget[];
  logs: { id: number; created_at: string; level: string; event: string; message: string }[];
  pending_jobs: number;
}

function MiniStat({ label, value, tone = "" }: { label: string; value: ReactNode; tone?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`mt-0.5 text-xl font-semibold ${tone}`}>{value}</p>
    </div>
  );
}

export default function Campaigns() {
  const { notify } = useApp();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [loading, setLoading] = useState(true);
  const [editor, setEditor] = useState<Campaign | "new" | null>(null);
  const [globalOpen, setGlobalOpen] = useState(false);
  const [detail, setDetail] = useState<Campaign | null>(null);
  const [toDelete, setToDelete] = useState<Campaign | null>(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [accountFilter, setAccountFilter] = useState("all");
  const [sortBy, setSortBy] = useState("recent");

  const load = async () => {
    try {
      const [a, c, b] = await Promise.all([
        api.get<Account[]>("/api/accounts"),
        api.get<Campaign[]>("/api/campaigns"),
        api.get<Batch[]>("/api/campaigns/batches"),
      ]);
      setAccounts(a);
      setCampaigns(c);
      setBatches(b);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const id = setInterval(load, 7000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const action = async (c: Campaign, verb: string) => {
    try {
      await api.post(`/api/campaigns/${c.id}/${verb}`);
      notify(
        "success",
        verb === "start" ? "Campaign started" : verb === "pause" ? "Campaign paused" : verb === "resume" ? "Campaign resumed" : "Campaign stopped",
      );
      load();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Action failed");
    }
  };

  const batchAction = async (batchId: string, verb: string) => {
    try {
      const res = await api.post<{ updated: number }>(`/api/campaigns/batch/${batchId}/${verb}`);
      notify("success", `${res.updated} campaign(s) ${verb === "stop" ? "stopped" : verb + "d"}`);
      load();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Batch action failed");
    }
  };

  const duplicate = async (c: Campaign) => {
    try {
      await api.post(`/api/campaigns/${c.id}/duplicate`);
      notify("success", "Campaign duplicated as draft");
      load();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Duplicate failed");
    }
  };

  const remove = async (c: Campaign) => {
    try {
      await api.del(`/api/campaigns/${c.id}`);
      notify("success", "Campaign deleted");
      setToDelete(null);
      load();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Delete failed");
    }
  };

  const filtered = useMemo(() => {
    let list = campaigns.filter((c) => {
      const hay = `${c.name} ${c.account_name}`.toLowerCase();
      if (search && !hay.includes(search.toLowerCase())) return false;
      if (statusFilter !== "all" && c.status !== statusFilter) return false;
      if (accountFilter !== "all" && c.account_id !== Number(accountFilter)) return false;
      return true;
    });
    list = [...list];
    if (sortBy === "name") list.sort((a, b) => a.name.localeCompare(b.name));
    else if (sortBy === "sent") list.sort((a, b) => b.sent_count - a.sent_count);
    else list.sort((a, b) => b.id - a.id);
    return list;
  }, [campaigns, search, statusFilter, accountFilter, sortBy]);

  const running = campaigns.filter((c) => c.status === "running").length;
  const paused = campaigns.filter((c) => c.status === "paused").length;
  const drafts = campaigns.filter((c) => c.status === "draft" || c.status === "stopped").length;
  const totalSent = campaigns.reduce((s, c) => s + c.sent_count, 0);
  const totalFailed = campaigns.reduce((s, c) => s + c.failed_count, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Campaigns</h1>
          <p className="text-sm text-slate-400">
            Per-account campaigns, global batches and live delivery control
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => setEditor("new")} disabled={accounts.length === 0}>
            + New campaign
          </Button>
          <Button onClick={() => setGlobalOpen(true)} disabled={accounts.length === 0}>
            Global campaign
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <MiniStat label="Active" value={running} tone="text-emerald-600 dark:text-emerald-400" />
        <MiniStat label="Paused" value={paused} tone="text-amber-600 dark:text-amber-400" />
        <MiniStat label="Draft / stopped" value={drafts} />
        <MiniStat label="Total sent" value={totalSent} tone="text-brand-600 dark:text-brand-400" />
        <MiniStat label="Total failed" value={totalFailed} tone={totalFailed ? "text-rose-600 dark:text-rose-400" : ""} />
      </div>

      {batches.length > 0 && (
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Global campaigns</h2>
            <span className="text-xs text-slate-400">One click controls every account in the batch</span>
          </div>
          <div className="space-y-2">
            {batches.map((b) => (
              <div
                key={b.batch_id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-sm dark:border-slate-800 dark:bg-slate-800/30"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{b.name}</p>
                  <p className="text-xs text-slate-400">
                    {b.total} accounts · {b.running} running · {b.paused} paused · {b.draft} draft
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button variant="ghost" onClick={() => batchAction(b.batch_id, "start")}>Start all</Button>
                  <Button variant="ghost" onClick={() => batchAction(b.batch_id, "pause")}>Pause all</Button>
                  <Button variant="ghost" onClick={() => batchAction(b.batch_id, "stop")}>Stop all</Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-2">
          <input
            className="input max-w-xs"
            placeholder="Search campaigns or accounts…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select className="input max-w-[150px]" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">All statuses</option>
            <option value="running">Running</option>
            <option value="paused">Paused</option>
            <option value="draft">Draft</option>
            <option value="stopped">Stopped</option>
          </select>
          <select className="input max-w-[180px]" value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)}>
            <option value="all">All accounts</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
          <select className="input max-w-[150px]" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
            <option value="recent">Newest first</option>
            <option value="name">Name</option>
            <option value="sent">Most sent</option>
          </select>
          <span className="ml-auto text-xs text-slate-400">{filtered.length} of {campaigns.length}</span>
        </div>
      </Card>

      {accounts.length === 0 ? (
        <Card><Empty text="Add a Telegram account before creating campaigns." /></Card>
      ) : loading ? (
        <div className="flex h-40 items-center justify-center text-brand-600"><Spinner className="h-6 w-6" /></div>
      ) : filtered.length === 0 ? (
        <Card><Empty text={campaigns.length === 0 ? "No campaigns yet. Create one to start scheduling messages." : "No campaigns match your filters."} /></Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {filtered.map((c) => (
            <Card key={c.id} className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="truncate font-semibold">{c.name}</p>
                    {c.batch_id && (
                      <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                        Global
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs text-slate-400">{c.account_name}</p>
                </div>
                <Badge value={c.status} />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs text-slate-400">
                  <span>{c.sent_today} / {c.daily_limit} sent today</span>
                  <span>{fmtRelative(c.next_run_at)}</span>
                </div>
                <Progress value={c.sent_today} max={c.daily_limit} />
              </div>

              <div className="grid grid-cols-4 gap-1.5 text-center text-xs">
                <div className="rounded-lg bg-slate-50 py-1.5 dark:bg-slate-800/50"><p className="font-semibold">{c.sent_count}</p><p className="text-slate-400">sent</p></div>
                <div className="rounded-lg bg-slate-50 py-1.5 dark:bg-slate-800/50"><p className="font-semibold">{c.failed_count}</p><p className="text-slate-400">failed</p></div>
                <div className="rounded-lg bg-slate-50 py-1.5 dark:bg-slate-800/50"><p className="font-semibold">{c.message_count}</p><p className="text-slate-400">msgs</p></div>
                <div className="rounded-lg bg-slate-50 py-1.5 dark:bg-slate-800/50"><p className="font-semibold">{c.group_count}</p><p className="text-slate-400">groups</p></div>
              </div>

              <div className="text-[11px] text-slate-400">
                {c.min_interval_seconds}-{c.max_interval_seconds}s · {c.operating_hours_start}-{c.operating_hours_end} · {c.timezone}
              </div>
              {c.last_error && <p className="truncate text-xs text-amber-500" title={c.last_error}>{c.last_error}</p>}

              <div className="mt-auto flex flex-wrap gap-1.5">
                {c.status !== "running" ? (
                  <Button onClick={() => action(c, c.status === "paused" ? "resume" : "start")}>
                    {c.status === "paused" ? "Resume" : "Start"}
                  </Button>
                ) : (
                  <Button variant="ghost" onClick={() => action(c, "pause")}>Pause</Button>
                )}
                <Button variant="ghost" onClick={() => setDetail(c)}>Details</Button>
                <Button variant="ghost" onClick={() => setEditor(c)}>Edit</Button>
                <Button variant="ghost" onClick={() => duplicate(c)}>Duplicate</Button>
                {c.status === "running" && <Button variant="ghost" onClick={() => action(c, "stop")}>Stop</Button>}
                <Button variant="ghost" className="ml-auto text-rose-600" onClick={() => setToDelete(c)}>Delete</Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {editor && (
        <CampaignEditor
          accounts={accounts}
          campaign={editor === "new" ? null : editor}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            load();
          }}
          notify={notify}
        />
      )}

      {globalOpen && (
        <GlobalCampaignModal
          accounts={accounts}
          onClose={() => setGlobalOpen(false)}
          onSaved={() => {
            setGlobalOpen(false);
            load();
          }}
          notify={notify}
        />
      )}

      {detail && (
        <CampaignDetailModal
          campaign={detail}
          onClose={() => setDetail(null)}
          onChanged={load}
          onEdit={(c) => {
            setDetail(null);
            setEditor(c);
          }}
          onDuplicate={async (c) => {
            await duplicate(c);
            setDetail(null);
          }}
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
    </div>
  );
}

function CampaignDetailModal({
  campaign,
  onClose,
  onChanged,
  onEdit,
  onDuplicate,
  notify,
}: {
  campaign: Campaign;
  onClose: () => void;
  onChanged: () => void;
  onEdit: (c: Campaign) => void;
  onDuplicate: (c: Campaign) => void;
  notify: (k: "success" | "error" | "info", t: string) => void;
}) {
  const [data, setData] = useState<CampaignDetail | null>(null);
  const [tab, setTab] = useState<"overview" | "messages" | "targets" | "activity">("overview");

  const load = async () => {
    try {
      setData(await api.get<CampaignDetail>(`/api/campaigns/${campaign.id}/detail`));
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Failed to load campaign");
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaign.id]);

  const act = async (verb: string) => {
    try {
      await api.post(`/api/campaigns/${campaign.id}/${verb}`);
      notify("success", `Campaign ${verb === "stop" ? "stopped" : verb + "d"}`);
      await load();
      onChanged();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Action failed");
    }
  };

  const c = data?.campaign ?? campaign;
  const tabs = [
    { key: "overview" as const, label: "Overview" },
    { key: "messages" as const, label: `Messages (${data?.messages.length ?? c.message_count})` },
    { key: "targets" as const, label: `Groups (${data?.targets.length ?? c.group_count})` },
    { key: "activity" as const, label: "Activity" },
  ];

  return (
    <Modal open onClose={onClose} title={`Campaign · ${c.name}`} wide>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge value={c.status} />
          {c.batch_id && <span className="text-xs text-slate-400">Global batch</span>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {c.status !== "running" ? (
            <Button onClick={() => act(c.status === "paused" ? "resume" : "start")}>
              {c.status === "paused" ? "Resume" : "Start"}
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => act("pause")}>Pause</Button>
          )}
          {c.status === "running" && <Button variant="ghost" onClick={() => act("stop")}>Stop</Button>}
          <Button variant="ghost" onClick={() => onEdit(c)}>Edit</Button>
          <Button variant="ghost" onClick={() => onDuplicate(c)}>Duplicate</Button>
        </div>
      </div>

      <div className="mt-4 flex gap-1 overflow-x-auto border-b border-slate-100 dark:border-slate-800">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`whitespace-nowrap px-3 py-2 text-sm font-medium ${
              tab === t.key
                ? "border-b-2 border-brand-600 text-brand-600 dark:text-brand-400"
                : "text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="mt-4 max-h-[60vh] overflow-y-auto">
        {!data ? (
          <div className="flex h-32 items-center justify-center text-brand-600"><Spinner /></div>
        ) : tab === "overview" ? (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2 text-sm">
              <Row label="Account" value={c.account_name} />
              <Row label="Status" value={c.status} />
              <Row label="Messages / groups" value={`${c.message_count} / ${c.group_count}`} />
              <Row label="Interval" value={`${c.min_interval_seconds}-${c.max_interval_seconds}s`} />
              <Row label="Daily limit" value={`${c.sent_today} / ${c.daily_limit}`} />
              <Row label="Operating hours" value={`${c.operating_hours_start}-${c.operating_hours_end} (${c.timezone})`} />
              <Row label="Randomize" value={`${c.randomize_messages ? "messages" : "—"}${c.randomize_order ? " · groups" : ""}`} />
            </div>
            <div className="space-y-2 text-sm">
              <Row label="Sent" value={c.sent_count} />
              <Row label="Failed" value={c.failed_count} />
              <Row label="Pending jobs" value={data.pending_jobs} />
              <Row label="Last run" value={c.last_run_at ? fmtDate(c.last_run_at) : "—"} />
              <Row label="Next run" value={c.next_run_at ? fmtDate(c.next_run_at) : "—"} />
              {c.last_error && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                  {c.last_error}
                </p>
              )}
            </div>
          </div>
        ) : tab === "messages" ? (
          <div className="space-y-2">
            {data.messages.length === 0 && <Empty text="No messages" />}
            {data.messages.map((m) => (
              <div key={m.id} className="rounded-lg border border-slate-200 p-2.5 text-sm dark:border-slate-800">
                {m.text}
              </div>
            ))}
          </div>
        ) : tab === "targets" ? (
          <div className="overflow-x-auto">
            {data.targets.length === 0 ? (
              <Empty text="No groups" />
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-slate-400">
                  <tr><th className="py-2">Group</th><th>Membership</th><th>Sent</th><th>Failed</th><th>Next</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.targets.map((t) => (
                    <tr key={t.group_id}>
                      <td className="max-w-[220px] truncate py-2">{t.title || t.link}</td>
                      <td><Badge value={t.membership} map={membershipMap} /></td>
                      <td className="text-emerald-500">{t.sent_count}</td>
                      <td className="text-rose-500">{t.failed_count}</td>
                      <td className="text-slate-400">{fmtRelative(t.next_run_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {data.logs.length === 0 && <Empty text="No activity yet" />}
            {data.logs.map((l) => (
              <div key={l.id} className="flex items-start gap-2 text-xs">
                <Badge value={l.level === "error" ? "error" : l.level === "success" ? "connected" : l.level === "warning" ? "paused" : "draft"} />
                <div>
                  <p className="text-slate-600 dark:text-slate-300">{l.message}</p>
                  <p className="text-slate-400">{fmtDate(l.created_at)} · {l.event}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-slate-400">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}

const membershipMap = {
  member: { label: "Member", cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400" },
  not_member: { label: "Not member", cls: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400" },
  pending: { label: "Pending", cls: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-400" },
  unknown: { label: "Unknown", cls: "bg-slate-100 text-slate-600 dark:bg-slate-700/40 dark:text-slate-300" },
  error: { label: "Error", cls: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400" },
};

function CampaignEditor({
  accounts,
  campaign,
  onClose,
  onSaved,
  notify,
}: {
  accounts: Account[];
  campaign: Campaign | null;
  onClose: () => void;
  onSaved: () => void;
  notify: (k: "success" | "error" | "info", t: string) => void;
}) {
  const [accountId, setAccountId] = useState<number>(campaign?.account_id ?? accounts[0]?.id ?? 0);
  const [messages, setMessages] = useState<Message[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [form, setForm] = useState({
    name: campaign?.name ?? "",
    message_ids: campaign?.message_ids ?? ([] as number[]),
    group_ids: campaign?.group_ids ?? ([] as number[]),
    min_interval_seconds: campaign?.min_interval_seconds ?? 60,
    max_interval_seconds: campaign?.max_interval_seconds ?? 180,
    daily_limit: campaign?.daily_limit ?? 50,
    operating_hours_start: campaign?.operating_hours_start ?? "00:00",
    operating_hours_end: campaign?.operating_hours_end ?? "23:59",
    timezone: campaign?.timezone ?? "UTC",
    randomize_messages: campaign?.randomize_messages ?? true,
    randomize_order: campaign?.randomize_order ?? false,
  });
  const [saving, setSaving] = useState(false);
  const [msgManagerOpen, setMsgManagerOpen] = useState(false);
  const [newMessage, setNewMessage] = useState("");

  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const loadLibrary = async (id: number) => {
    const [m, g] = await Promise.all([
      api.get<Message[]>(`/api/accounts/${id}/messages`),
      api.get<Group[]>(`/api/accounts/${id}/groups`),
    ]);
    setMessages(m);
    setGroups(g);
  };

  useEffect(() => {
    if (accountId) loadLibrary(accountId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId]);

  const toggle = (ids: number[], id: number) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  const memberGroups = groups.filter((g) => g.membership === "member");

  const addMessage = async () => {
    if (!newMessage.trim()) return;
    const created = await api.post<Message>(`/api/accounts/${accountId}/messages`, { text: newMessage });
    setMessages((m) => [...m, created]);
    set({ message_ids: [...form.message_ids, created.id] });
    setNewMessage("");
  };

  const save = async () => {
    setSaving(true);
    try {
      if (campaign) {
        await api.patch(`/api/campaigns/${campaign.id}`, form);
      } else {
        await api.post("/api/campaigns", { ...form, account_id: accountId });
      }
      notify("success", "Campaign saved");
      onSaved();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={campaign ? `Edit · ${campaign.name}` : "New campaign"} wide>
      <div className="max-h-[68vh] space-y-5 overflow-y-auto pr-1">
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Basics</h3>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Campaign name">
              <input className="input" value={form.name} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label="Telegram account">
              <select className="input" value={accountId} disabled={!!campaign} onChange={(e) => setAccountId(Number(e.target.value))}>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </Field>
          </div>
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Messages · {form.message_ids.length} selected
            </h3>
            <div className="flex gap-2 text-xs">
              <button className="text-brand-600 hover:underline" onClick={() => set({ message_ids: messages.filter((m) => m.enabled).map((m) => m.id) })}>All</button>
              <button className="text-slate-400 hover:underline" onClick={() => set({ message_ids: [] })}>None</button>
              <button className="text-brand-600 hover:underline" onClick={() => setMsgManagerOpen(true)}>Manage</button>
            </div>
          </div>
          <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2 dark:border-slate-800">
            {messages.length === 0 && <p className="p-2 text-xs text-slate-400">No messages yet — add one below.</p>}
            {messages.map((m) => (
              <label key={m.id} className="flex items-start gap-2 rounded-md p-1.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/50">
                <input type="checkbox" checked={form.message_ids.includes(m.id)} onChange={() => set({ message_ids: toggle(form.message_ids, m.id) })} className="mt-1" />
                <span className="line-clamp-2 text-slate-600 dark:text-slate-300">{m.text}</span>
              </label>
            ))}
          </div>
          <div className="flex gap-2">
            <input className="input" placeholder="Quick-add a message…" value={newMessage} onChange={(e) => setNewMessage(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addMessage()} />
            <Button variant="ghost" onClick={addMessage}>Add</Button>
          </div>
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Groups · {form.group_ids.length} selected ({memberGroups.length} member)
            </h3>
            <div className="flex gap-2 text-xs">
              <button className="text-brand-600 hover:underline" onClick={() => set({ group_ids: groups.map((g) => g.id) })}>All</button>
              <button className="text-brand-600 hover:underline" onClick={() => set({ group_ids: memberGroups.map((g) => g.id) })}>Members only</button>
              <button className="text-slate-400 hover:underline" onClick={() => set({ group_ids: [] })}>None</button>
            </div>
          </div>
          <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2 dark:border-slate-800">
            {groups.length === 0 && <p className="p-2 text-xs text-slate-400">No groups yet. Add them on the Groups page.</p>}
            {groups.map((g) => (
              <label key={g.id} className="flex items-center gap-2 rounded-md p-1.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/50">
                <input type="checkbox" checked={form.group_ids.includes(g.id)} onChange={() => set({ group_ids: toggle(form.group_ids, g.id) })} />
                <span className="truncate text-slate-600 dark:text-slate-300">{g.title || g.username || g.link}</span>
                <span className={`ml-auto text-xs ${g.membership === "member" ? "text-emerald-500" : "text-amber-500"}`}>{g.membership}</span>
              </label>
            ))}
          </div>
          <p className="text-xs text-slate-400">Only groups where the account is a member will receive messages.</p>
        </section>

        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Schedule</h3>
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Min interval (s)"><input className="input" type="number" value={form.min_interval_seconds} onChange={(e) => set({ min_interval_seconds: Number(e.target.value) })} /></Field>
            <Field label="Max interval (s)"><input className="input" type="number" value={form.max_interval_seconds} onChange={(e) => set({ max_interval_seconds: Number(e.target.value) })} /></Field>
            <Field label="Daily limit"><input className="input" type="number" value={form.daily_limit} onChange={(e) => set({ daily_limit: Number(e.target.value) })} /></Field>
            <Field label="Operating hours start"><input className="input" type="time" value={form.operating_hours_start} onChange={(e) => set({ operating_hours_start: e.target.value })} /></Field>
            <Field label="Operating hours end"><input className="input" type="time" value={form.operating_hours_end} onChange={(e) => set({ operating_hours_end: e.target.value })} /></Field>
            <Field label="Timezone"><input className="input" value={form.timezone} onChange={(e) => set({ timezone: e.target.value })} /></Field>
          </div>
          <div className="flex flex-wrap gap-6">
            <Toggle checked={form.randomize_messages} onChange={(v) => set({ randomize_messages: v })} label="Random message selection" />
            <Toggle checked={form.randomize_order} onChange={(v) => set({ randomize_order: v })} label="Randomize group order" />
          </div>
        </section>
      </div>

      <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button onClick={save} loading={saving} disabled={!form.name || form.message_ids.length === 0}>
          Save campaign
        </Button>
      </div>

      <Modal open={msgManagerOpen} onClose={() => setMsgManagerOpen(false)} title="Messages library">
        <div className="max-h-72 space-y-2 overflow-y-auto">
          {messages.map((m) => (
            <div key={m.id} className="flex items-start gap-2 rounded-lg border border-slate-200 p-2 text-sm dark:border-slate-800">
              <span className="flex-1 text-slate-600 dark:text-slate-300">{m.text}</span>
              <button
                className="text-xs text-rose-500"
                onClick={async () => {
                  await api.del(`/api/messages/${m.id}`);
                  setMessages((ms) => ms.filter((x) => x.id !== m.id));
                  set({ message_ids: form.message_ids.filter((x) => x !== m.id) });
                }}
              >
                Delete
              </button>
            </div>
          ))}
          {messages.length === 0 && <Empty text="No messages" />}
        </div>
      </Modal>
    </Modal>
  );
}

function GlobalCampaignModal({
  accounts,
  onClose,
  onSaved,
  notify,
}: {
  accounts: Account[];
  onClose: () => void;
  onSaved: () => void;
  notify: (k: "success" | "error" | "info", t: string) => void;
}) {
  const [name, setName] = useState("");
  const [allAccounts, setAllAccounts] = useState(true);
  const [selected, setSelected] = useState<number[]>([]);
  const [messagesText, setMessagesText] = useState("");
  const [linksText, setLinksText] = useState("");
  const [form, setForm] = useState({
    min_interval_seconds: 60,
    max_interval_seconds: 180,
    daily_limit: 50,
    operating_hours_start: "00:00",
    operating_hours_end: "23:59",
    timezone: "UTC",
    randomize_messages: true,
    randomize_order: false,
    auto_start: false,
  });
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const messages = messagesText.split("\n").map((m) => m.trim()).filter(Boolean);
  const links = linksText.split("\n").map((l) => l.trim()).filter(Boolean);
  const toggle = (id: number) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const save = async () => {
    setSaving(true);
    try {
      const res = await api.post<{ created: number; warnings: string[] }>("/api/campaigns/bulk", {
        name,
        account_ids: allAccounts ? null : selected,
        messages,
        group_links: links,
        ...form,
      });
      notify("success", `Global campaign created for ${res.created} account(s)`);
      if (res.warnings?.length) notify("info", res.warnings.join(" · "));
      onSaved();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Could not create global campaign");
    } finally {
      setSaving(false);
    }
  };

  const tab = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm ${active ? "bg-brand-600 text-white" : "border border-slate-200 dark:border-slate-700"}`;

  return (
    <Modal open onClose={onClose} title="Global campaign" wide>
      <div className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Campaign name">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Global outreach" />
          </Field>
          <Field label="Timezone">
            <input className="input" value={form.timezone} onChange={(e) => set({ timezone: e.target.value })} />
          </Field>
        </div>

        <div>
          <p className="label">Accounts</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setAllAccounts(true)} className={tab(allAccounts)}>
              All accounts ({accounts.length})
            </button>
            <button type="button" onClick={() => setAllAccounts(false)} className={tab(!allAccounts)}>
              Selected accounts
            </button>
          </div>
          {!allAccounts && (
            <div className="mt-2 max-h-32 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2 dark:border-slate-800">
              {accounts.map((a) => (
                <label key={a.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={selected.includes(a.id)} onChange={() => toggle(a.id)} />
                  {a.name}
                </label>
              ))}
            </div>
          )}
        </div>

        <Field label={`Messages (${messages.length})`} hint="One message per line. Random selection is used when enabled.">
          <textarea className="input min-h-[90px]" value={messagesText} onChange={(e) => setMessagesText(e.target.value)} />
        </Field>

        <Field label={`Group links (${links.length})`} hint="One per line. Added to each account if missing, then used by that account's campaign.">
          <textarea className="input min-h-[90px]" value={linksText} onChange={(e) => setLinksText(e.target.value)} />
        </Field>

        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Min interval (s)"><input className="input" type="number" value={form.min_interval_seconds} onChange={(e) => set({ min_interval_seconds: Number(e.target.value) })} /></Field>
          <Field label="Max interval (s)"><input className="input" type="number" value={form.max_interval_seconds} onChange={(e) => set({ max_interval_seconds: Number(e.target.value) })} /></Field>
          <Field label="Daily limit"><input className="input" type="number" value={form.daily_limit} onChange={(e) => set({ daily_limit: Number(e.target.value) })} /></Field>
          <Field label="Operating hours start"><input className="input" type="time" value={form.operating_hours_start} onChange={(e) => set({ operating_hours_start: e.target.value })} /></Field>
          <Field label="Operating hours end"><input className="input" type="time" value={form.operating_hours_end} onChange={(e) => set({ operating_hours_end: e.target.value })} /></Field>
          <Field label="Start now">
            <div className="pt-2">
              <Toggle checked={form.auto_start} onChange={(v) => set({ auto_start: v })} label={form.auto_start ? "Yes" : "No"} />
            </div>
          </Field>
        </div>

        <div className="flex flex-wrap gap-6">
          <Toggle checked={form.randomize_messages} onChange={(v) => set({ randomize_messages: v })} label="Random message selection" />
          <Toggle checked={form.randomize_order} onChange={(v) => set({ randomize_order: v })} label="Randomize group order" />
        </div>
      </div>

      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button
          onClick={save}
          loading={saving}
          disabled={!name || messages.length === 0 || links.length === 0 || (!allAccounts && selected.length === 0)}
        >
          Create for {allAccounts ? "all accounts" : `${selected.length} account(s)`}
        </Button>
      </div>
    </Modal>
  );
}