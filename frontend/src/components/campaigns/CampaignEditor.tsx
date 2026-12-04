import { useEffect, useMemo, useState } from "react";
import { BookmarkPlus, Check, Loader2, Send, Trash2 } from "lucide-react";
import { api } from "../../api";

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
import { Badge, Button, Input, Label, Switch, Textarea } from "../ui/base";
import { MarkdownLite } from "../ui/markdown";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/overlay";
import { EmptyState } from "../ui/nav";
import type { Account, Campaign, Group, Message } from "../../types";

export function CampaignEditor({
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
    scheduled_start_at: campaign?.scheduled_start_at ? toLocalInput(campaign.scheduled_start_at) : "",
    max_sends_per_target: campaign?.max_sends_per_target ?? 0,
  });
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [newMessage, setNewMessage] = useState("");
  const [manageOpen, setManageOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [templateDesc, setTemplateDesc] = useState("");

  const set = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    if (campaign) setDirty(true);
  };

  const payload = () => ({
    ...form,
    scheduled_start_at: form.scheduled_start_at ? new Date(form.scheduled_start_at).toISOString() : null,
  });

  useEffect(() => {
    if (!accountId) return;
    (async () => {
      const [m, g] = await Promise.all([
        api.get<Message[]>(`/api/accounts/${accountId}/messages`),
        api.get<Group[]>(`/api/accounts/${accountId}/groups`),
      ]);
      setMessages(m);
      setGroups(g);
    })().catch(() => undefined);
  }, [accountId]);

  // Autosave existing campaigns
  useEffect(() => {
    if (!campaign || !dirty) return;
    const id = setTimeout(async () => {
      try {
        await api.patch(`/api/campaigns/${campaign.id}`, payload());
        setDirty(false);
        setSavedAt(Date.now());
      } catch (e) {
        notify("error", e instanceof Error ? e.message : "Autosave failed");
        setDirty(false);
      }
    }, 900);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, dirty, campaign]);

  const memberGroups = useMemo(() => groups.filter((g) => g.membership === "member"), [groups]);
  const toggle = (ids: number[], id: number) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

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
        await api.patch(`/api/campaigns/${campaign.id}`, payload());
        notify("success", "Campaign saved");
      } else {
        await api.post("/api/campaigns", { ...payload(), account_id: accountId });
        notify("success", "Campaign created");
      }
      onSaved();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const saveTemplate = async () => {
    try {
      await api.post("/api/campaigns/templates", {
        name: templateName,
        description: templateDesc,
        messages: messages.filter((m) => form.message_ids.includes(m.id)).map((m) => m.text),
        group_links: groups.filter((g) => form.group_ids.includes(g.id)).map((g) => g.link),
        min_interval_seconds: form.min_interval_seconds,
        max_interval_seconds: form.max_interval_seconds,
        daily_limit: form.daily_limit,
        operating_hours_start: form.operating_hours_start,
        operating_hours_end: form.operating_hours_end,
        timezone: form.timezone,
        randomize_messages: form.randomize_messages,
        randomize_order: form.randomize_order,
        max_sends_per_target: form.max_sends_per_target,
      });
      notify("success", "Template saved");
      setTemplateOpen(false);
      setTemplateName("");
      setTemplateDesc("");
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Could not save template");
    }
  };

  const templateReady =
    messages.some((m) => form.message_ids.includes(m.id)) && groups.some((g) => form.group_ids.includes(g.id));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent wide>
        <DialogHeader>
          <DialogTitle>{campaign ? `Edit · ${campaign.name}` : "New campaign"}</DialogTitle>
          <DialogDescription>
            Configure content, audience and scheduling. {campaign ? (dirty ? "Saving…" : savedAt ? "All changes saved." : "Autosave enabled.") : "Saved as a draft when created."}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[64vh] space-y-5 overflow-y-auto pr-1">
          <section className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="c-name">Campaign name</Label>
              <Input id="c-name" value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="Launch outreach" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="c-account">Telegram account</Label>
              <select
                id="c-account"
                className="flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
                value={accountId}
                disabled={!!campaign}
                onChange={(e) => setAccountId(Number(e.target.value))}
              >
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Messages · {form.message_ids.length} selected</Label>
              <div className="flex gap-2 text-xs">
                <button className="text-primary hover:underline" onClick={() => set({ message_ids: messages.map((m) => m.id) })}>All</button>
                <button className="text-muted-foreground hover:underline" onClick={() => set({ message_ids: [] })}>None</button>
                <button className="text-primary hover:underline" onClick={() => setManageOpen(true)}>Manage</button>
              </div>
            </div>
            <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-border p-2">
              {messages.length === 0 && <p className="p-2 text-xs text-muted-foreground">No messages yet — add one below.</p>}
              {messages.map((m) => (
                <label key={m.id} className="flex items-start gap-2 rounded-lg p-1.5 text-sm hover:bg-accent">
                  <input type="checkbox" className="mt-1" checked={form.message_ids.includes(m.id)} onChange={() => set({ message_ids: toggle(form.message_ids, m.id) })} />
                  <span className="line-clamp-2 min-w-0 flex-1 break-words text-muted-foreground"><MarkdownLite text={m.text} /></span>
                </label>
              ))}
            </div>
            <div className="space-y-1.5">
              <div className="flex items-end gap-2">
                <Textarea
                  placeholder="Write a message…"
                  value={newMessage}
                  onChange={(e) => setNewMessage(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      addMessage();
                    }
                  }}
                  className="min-h-20"
                />
                <Button variant="outline" onClick={addMessage} disabled={!newMessage.trim()}><Send className="h-4 w-4" /> Add</Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Markdown: <code>**bold**</code>, <code>__italic__</code>, <code>`code`</code>, <code>~~strike~~</code>. Shift+Enter for a new line.
              </p>
              {newMessage.trim() && (
                <div className="rounded-lg border border-dashed border-border bg-muted/30 p-2 text-sm">
                  <p className="mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">Preview</p>
                  <div className="break-words"><MarkdownLite text={newMessage} /></div>
                </div>
              )}
            </div>
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Groups · {form.group_ids.length} selected ({memberGroups.length} member)</Label>
              <div className="flex gap-2 text-xs">
                <button className="text-primary hover:underline" onClick={() => set({ group_ids: groups.map((g) => g.id) })}>All</button>
                <button className="text-primary hover:underline" onClick={() => set({ group_ids: memberGroups.map((g) => g.id) })}>Members</button>
                <button className="text-muted-foreground hover:underline" onClick={() => set({ group_ids: [] })}>None</button>
              </div>
            </div>
            <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-border p-2">
              {groups.length === 0 && <p className="p-2 text-xs text-muted-foreground">No groups yet. Add them on the Groups page.</p>}
              {groups.map((g) => (
                <label key={g.id} className="flex items-center gap-2 rounded-lg p-1.5 text-sm hover:bg-accent">
                  <input type="checkbox" checked={form.group_ids.includes(g.id)} onChange={() => set({ group_ids: toggle(form.group_ids, g.id) })} />
                  <span className="truncate text-muted-foreground">{g.title || g.username || g.link}</span>
                  <span className={`ml-auto text-xs ${g.membership === "member" ? "text-emerald-500" : "text-amber-500"}`}>{g.membership}</span>
                </label>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Only groups where the account is a member receive messages.</p>
          </section>

          <section className="space-y-3">
            <Label>Schedule</Label>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5"><Label htmlFor="c-min" className="text-xs text-muted-foreground">Min interval (s)</Label><Input id="c-min" type="number" value={form.min_interval_seconds} onChange={(e) => set({ min_interval_seconds: Number(e.target.value) })} /></div>
              <div className="space-y-1.5"><Label htmlFor="c-max" className="text-xs text-muted-foreground">Max interval (s)</Label><Input id="c-max" type="number" value={form.max_interval_seconds} onChange={(e) => set({ max_interval_seconds: Number(e.target.value) })} /></div>
              <div className="space-y-1.5"><Label htmlFor="c-daily" className="text-xs text-muted-foreground">Daily limit</Label><Input id="c-daily" type="number" value={form.daily_limit} onChange={(e) => set({ daily_limit: Number(e.target.value) })} /></div>
              <div className="space-y-1.5"><Label htmlFor="c-start" className="text-xs text-muted-foreground">Start</Label><Input id="c-start" type="time" value={form.operating_hours_start} onChange={(e) => set({ operating_hours_start: e.target.value })} /></div>
              <div className="space-y-1.5"><Label htmlFor="c-end" className="text-xs text-muted-foreground">End</Label><Input id="c-end" type="time" value={form.operating_hours_end} onChange={(e) => set({ operating_hours_end: e.target.value })} /></div>
              <div className="space-y-1.5"><Label htmlFor="c-tz" className="text-xs text-muted-foreground">Timezone</Label><Input id="c-tz" value={form.timezone} onChange={(e) => set({ timezone: e.target.value })} /></div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="c-sched" className="text-xs text-muted-foreground">Start at (optional)</Label>
                <Input id="c-sched" type="datetime-local" value={form.scheduled_start_at} onChange={(e) => set({ scheduled_start_at: e.target.value })} />
                <p className="text-[11px] text-muted-foreground">Hold the campaign until this date &amp; time.</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="c-runs" className="text-xs text-muted-foreground">Sends per group (0 = unlimited)</Label>
                <Input id="c-runs" type="number" min={0} value={form.max_sends_per_target} onChange={(e) => set({ max_sends_per_target: Number(e.target.value) })} />
                <p className="text-[11px] text-muted-foreground">Finite campaigns complete automatically once each group reaches the cap.</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-6 pt-1">
              <label className="flex items-center gap-2 text-sm"><Switch checked={form.randomize_messages} onCheckedChange={(v) => set({ randomize_messages: v })} /> Random messages</label>
              <label className="flex items-center gap-2 text-sm"><Switch checked={form.randomize_order} onCheckedChange={(v) => set({ randomize_order: v })} /> Random group order</label>
            </div>
          </section>
        </div>

        <DialogFooter className="flex-wrap">
          <Button variant="outline" onClick={() => setTemplateOpen(true)} disabled={!templateReady}>
            <BookmarkPlus className="h-4 w-4" /> Save as template
          </Button>
          <div className="flex-1" />
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving || !form.name || form.message_ids.length === 0}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            {campaign ? "Save & close" : "Create campaign"}
          </Button>
        </DialogFooter>
      </DialogContent>

      <Dialog open={manageOpen} onOpenChange={setManageOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Messages library</DialogTitle><DialogDescription>Delete messages you no longer need.</DialogDescription></DialogHeader>
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {messages.map((m) => (
              <div key={m.id} className="flex items-start gap-2 rounded-lg border border-border p-2 text-sm">
                <span className="flex-1 text-muted-foreground">{m.text}</span>
                <button className="text-rose-500" onClick={async () => {
                  await api.del(`/api/messages/${m.id}`);
                  setMessages((ms) => ms.filter((x) => x.id !== m.id));
                  set({ message_ids: form.message_ids.filter((x) => x !== m.id) });
                }}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
            {messages.length === 0 && <EmptyState title="No messages" />}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={templateOpen} onOpenChange={setTemplateOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Save campaign template</DialogTitle><DialogDescription>Reuse this configuration for any account or batch.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5"><Label htmlFor="tpl-name">Template name</Label><Input id="tpl-name" value={templateName} onChange={(e) => setTemplateName(e.target.value)} placeholder="Onboarding sequence" /></div>
            <div className="space-y-1.5"><Label htmlFor="tpl-desc">Description (optional)</Label><Textarea id="tpl-desc" value={templateDesc} onChange={(e) => setTemplateDesc(e.target.value)} /></div>
            <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
              <Badge variant="muted">{form.message_ids.length} messages</Badge>
              <Badge variant="muted">{form.group_ids.length} groups</Badge>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTemplateOpen(false)}>Cancel</Button>
            <Button onClick={saveTemplate} disabled={!templateName}>Save template</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}