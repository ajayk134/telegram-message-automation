import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowLeft, ArrowRight, Bold, Bookmark, Check, Clock, Code, GripVertical, Italic, Layers, Loader2, MessageSquare, Plus, Rocket, Send, Sparkles, Strikethrough, Trash2, UsersRound, X } from "lucide-react";
import { api } from "../api";
import { useApp } from "../store";
import { Badge, Button, Card, CardContent, Input, Label, Progress, Select, Switch, Textarea } from "../components/ui/base";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "../components/ui/overlay";
import { SectionLabel, Spinner } from "../components/ui/nav";
import { MarkdownLite } from "../components/ui/markdown";
import type { Account, Campaign, CampaignTemplate, Group, Message } from "../types";

type Form = {
  name: string; account_id: number | null; message_ids: number[]; group_ids: number[];
  min_interval_seconds: number; max_interval_seconds: number; daily_limit: number;
  operating_hours_start: string; operating_hours_end: string; timezone: string;
  randomize_messages: boolean; randomize_order: boolean; scheduled_start_at: string; max_sends_per_target: number;
};
const STEPS = [
  { id: 1, label: "Audience", icon: UsersRound },
  { id: 2, label: "Content", icon: MessageSquare },
  { id: 3, label: "Schedule", icon: Clock },
  { id: 4, label: "Review", icon: Rocket },
];
const emptyForm = (): Form => ({
  name: "", account_id: null, message_ids: [], group_ids: [], min_interval_seconds: 60, max_interval_seconds: 180,
  daily_limit: 50, operating_hours_start: "00:00", operating_hours_end: "23:59", timezone: "UTC",
  randomize_messages: true, randomize_order: false, scheduled_start_at: "", max_sends_per_target: 0,
});
const pad2 = (n: number) => String(n).padStart(2, "0");
const timeOptions = (current: string): string[] => {
  const out: string[] = [];
  for (let m = 0; m < 24 * 60; m += 15) out.push(`${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`);
  if (current && !out.includes(current)) out.push(current);
  return out.sort();
};
const fmtTimeLabel = (value: string): string => {
  const [h, m] = value.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return value;
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
};
const toLocal = (iso?: string | null) => { if (!iso) return ""; const d = new Date(iso); if (isNaN(d.getTime())) return ""; const p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

function SortableMessage({ m, onRemove }: { m: Message; onRemove: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: m.id });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={`flex items-start gap-2 rounded-xl border border-border bg-card p-2.5 ${isDragging ? "opacity-70 shadow-lift" : ""}`}>
      <button {...attributes} {...listeners} className="mt-1 cursor-grab text-muted-foreground active:cursor-grabbing" aria-label="Reorder"><GripVertical className="h-4 w-4" /></button>
      <div className="min-w-0 flex-1 text-[13px]"><div className="line-clamp-2 break-words text-muted-foreground"><MarkdownLite text={m.text} /></div></div>
      <Button variant="ghost" size="icon-sm" onClick={onRemove} aria-label="Remove"><Trash2 className="h-3.5 w-3.5" /></Button>
    </div>
  );
}

export default function CampaignBuilder() {
  const { id } = useParams();
  const editId = id ? Number(id) : null;
  const navigate = useNavigate();
  const { notify } = useApp();
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<Form>(emptyForm());
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [templates, setTemplates] = useState<CampaignTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [prior, setPrior] = useState<{ sent: number; failed: number; today: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [newMessage, setNewMessage] = useState("");
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [tplOpen, setTplOpen] = useState(false);
  const [tplName, setTplName] = useState("");
  const [groupQuery, setGroupQuery] = useState("");
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const set = (p: Partial<Form>) => setForm((f) => ({ ...f, ...p }));

  useEffect(() => {
    (async () => {
      const [accs, tpls] = await Promise.all([api.get<Account[]>("/api/accounts"), api.get<CampaignTemplate[]>("/api/campaigns/templates").catch(() => [])]);
      setAccounts(accs); setTemplates(tpls);
      if (editId) {
        const c = await api.get<Campaign>(`/api/campaigns/${editId}`);
        setForm({ ...emptyForm(), ...c, scheduled_start_at: toLocal(c.scheduled_start_at) });
        set({ account_id: c.account_id });
        setPrior({ sent: c.sent_count, failed: c.failed_count, today: c.sent_today });
      } else if (accs.length) set({ account_id: accs[0].id });
      setLoading(false);
    })().catch(() => setLoading(false));
  }, [editId]);

  useEffect(() => {
    if (!form.account_id) return;
    (async () => {
      const [m, g] = await Promise.all([api.get<Message[]>(`/api/accounts/${form.account_id}/messages`), api.get<Group[]>(`/api/accounts/${form.account_id}/groups`)]);
      setMessages(m); setGroups(g);
    })().catch(() => undefined);
  }, [form.account_id]);

  const selectedMessages = useMemo(() => form.message_ids.map((mid) => messages.find((m) => m.id === mid)).filter(Boolean) as Message[], [form.message_ids, messages]);
  const memberGroups = useMemo(() => groups.filter((g) => g.membership === "member"), [groups]);
  const filteredGroups = useMemo(() => groups.filter((g) => `${g.title ?? ""} ${g.link}`.toLowerCase().includes(groupQuery.toLowerCase())), [groups, groupQuery]);
  const account = accounts.find((a) => a.id === form.account_id);
  const canNext = step === 1 ? !!form.account_id && form.group_ids.length > 0 : step === 2 ? form.message_ids.length > 0 : true;
  const canSave = form.name.trim().length > 0;
  const canRun = canSave && form.group_ids.length > 0 && form.message_ids.length > 0;

  const wrapSelection = (before: string, after = before) => {
    const el = composerRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = newMessage.slice(start, end) || "text";
    const next = newMessage.slice(0, start) + before + selected + after + newMessage.slice(end);
    setNewMessage(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };

  const addMessage = async () => {
    const text = newMessage.trim();
    if (!text || !form.account_id) return;
    // Reuse an identical existing message instead of piling up library duplicates.
    const existing = messages.find((m) => m.text === text);
    if (existing) {
      if (form.message_ids.includes(existing.id)) notify("info", "That message is already in the sequence");
      else set({ message_ids: [...form.message_ids, existing.id] });
      setNewMessage("");
      return;
    }
    try {
      const created = await api.post<Message>(`/api/accounts/${form.account_id}/messages`, { text });
      setMessages((m) => [...m, created]);
      set({ message_ids: [...form.message_ids, created.id] });
      setNewMessage("");
    } catch (e) { notify("error", e instanceof Error ? e.message : "Could not add message"); }
  };

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (over && active.id !== over.id) {
      const from = form.message_ids.indexOf(Number(active.id));
      const to = form.message_ids.indexOf(Number(over.id));
      set({ message_ids: arrayMove(form.message_ids, from, to) });
    }
  };

  const applyTemplate = async (tpl: CampaignTemplate) => {
    const cfg = tpl.config as Record<string, any>;
    try {
      const texts: string[] = Array.isArray(cfg.messages) ? cfg.messages : [];
      const links: string[] = Array.isArray(cfg.group_links) ? cfg.group_links : [];
      // Consume each library message once so repeated texts map to distinct ids
      // (mapping by text alone produced duplicate sequence entries).
      const pool = [...messages];
      const ids: number[] = [];
      for (const text of texts) {
        const idx = pool.findIndex((m) => m.text === text);
        if (idx >= 0) {
          ids.push(pool[idx].id);
          pool.splice(idx, 1);
        } else if (form.account_id) {
          ids.push((await api.post<Message>(`/api/accounts/${form.account_id}/messages`, { text })).id);
        }
      }
      const gids = links.map((l) => groups.find((g) => g.link === l)?.id).filter((x): x is number => !!x);
      set({
        message_ids: ids, group_ids: gids,
        min_interval_seconds: cfg.min_interval_seconds ?? form.min_interval_seconds,
        max_interval_seconds: cfg.max_interval_seconds ?? form.max_interval_seconds,
        daily_limit: cfg.daily_limit ?? form.daily_limit,
        operating_hours_start: cfg.operating_hours_start ?? form.operating_hours_start,
        operating_hours_end: cfg.operating_hours_end ?? form.operating_hours_end,
        timezone: cfg.timezone ?? form.timezone,
        randomize_messages: cfg.randomize_messages ?? form.randomize_messages,
        randomize_order: cfg.randomize_order ?? form.randomize_order,
        max_sends_per_target: cfg.max_sends_per_target ?? form.max_sends_per_target,
      });
      notify("success", `Applied “${tpl.name}”`);
      setTplOpen(false);
    } catch (e) { notify("error", e instanceof Error ? e.message : "Could not apply template"); }
  };

  const saveTemplate = async () => {
    try {
      await api.post("/api/campaigns/templates", {
        name: tplName, messages: selectedMessages.map((m) => m.text), group_links: groups.filter((g) => form.group_ids.includes(g.id)).map((g) => g.link),
        min_interval_seconds: form.min_interval_seconds, max_interval_seconds: form.max_interval_seconds, daily_limit: form.daily_limit,
        operating_hours_start: form.operating_hours_start, operating_hours_end: form.operating_hours_end, timezone: form.timezone,
        randomize_messages: form.randomize_messages, randomize_order: form.randomize_order, max_sends_per_target: form.max_sends_per_target,
      });
      notify("success", "Template saved");
      setTplName(""); setTplOpen(false);
      setTemplates(await api.get<CampaignTemplate[]>("/api/campaigns/templates"));
    } catch (e) { notify("error", e instanceof Error ? e.message : "Could not save template"); }
  };

  const save = async (start: boolean) => {
    setSaving(true);
    try {
      const payload = { ...form, scheduled_start_at: form.scheduled_start_at ? new Date(form.scheduled_start_at).toISOString() : null };
      if (editId) {
        const saved = await api.patch<Campaign>(`/api/campaigns/${editId}`, payload);
        if (start) await api.post(`/api/campaigns/${editId}/resume`);
        notify("success", `Campaign saved · ${saved.sent_count} delivered, ${saved.failed_count} failed so far`);
      } else {
        const c = await api.post<Campaign>("/api/campaigns", payload);
        if (start) await api.post(`/api/campaigns/${c.id}/resume`);
        notify("success", "Campaign created");
      }
      navigate("/campaigns");
    } catch (e) { notify("error", e instanceof Error ? e.message : "Could not save campaign"); }
    finally { setSaving(false); }
  };

  if (loading) return <div className="flex h-72 items-center justify-center text-primary"><Spinner className="h-6 w-6" /></div>;
  const toggleId = (ids: number[], id2: number) => (ids.includes(id2) ? ids.filter((x) => x !== id2) : [...ids, id2]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => navigate("/campaigns")} aria-label="Back"><ArrowLeft className="h-4 w-4" /></Button>
          <div>
            <p className="mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Campaign builder</p>
            <h1 className="font-display text-2xl font-semibold tracking-tight">{editId ? "Edit campaign" : "New campaign"}</h1>
          </div>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline"><Bookmark className="h-4 w-4" /> Templates</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel>Templates</DropdownMenuLabel>
              {templates.length === 0 && <div className="px-2.5 py-2 text-[12px] text-muted-foreground">No templates yet.</div>}
              {templates.map((t) => <DropdownMenuItem key={t.id} onSelect={() => applyTemplate(t)}><Layers className="h-4 w-4" /> {t.name}</DropdownMenuItem>)}
              <DropdownMenuItem onSelect={() => setTplOpen(true)}><Plus className="h-4 w-4" /> Save current as template</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="outline" onClick={() => save(false)} disabled={saving || !canSave} title={!canSave ? "Name the campaign first" : undefined}><Check className="h-4 w-4" /> Save draft</Button>
          <Button onClick={() => save(true)} disabled={saving || !canRun} title={!canRun ? "Add a name, audience and message first" : undefined}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} {editId ? "Save & run" : "Create & run"}</Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {STEPS.map((s, i) => (
          <button key={s.id} onClick={() => setStep(s.id)} className={`flex shrink-0 items-center gap-2 rounded-[10px] border px-3 py-2 text-[13px] transition ${step === s.id ? "border-primary bg-primary-soft text-primary" : "border-border text-muted-foreground hover:bg-muted"}`}>
            <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold ${step >= s.id ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>{step > s.id ? <Check className="h-3 w-3" /> : s.id}</span>
            {s.label}
            {i < STEPS.length - 1 && <ArrowRight className="h-3 w-3 opacity-40" />}
          </button>
        ))}
        <div className="ml-auto hidden w-32 sm:block"><Progress value={(step / 4) * 100} /></div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <Card>
          <CardContent className="p-5">
            {step === 1 && (
              <div className="space-y-4">
                <div className="space-y-1.5"><Label htmlFor="campaign-name">Campaign name</Label><Input id="campaign-name" value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="Spring launch outreach" /></div>
                <div className="space-y-1.5">
                  <Label htmlFor="campaign-account">Telegram account</Label>
                  <Select id="campaign-account" value={String(form.account_id ?? "")} onChange={(e) => set({ account_id: Number(e.target.value), group_ids: [], message_ids: [] })} disabled={!!editId}>
                    {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.status}</option>)}
                  </Select>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between"><Label>Audience · {form.group_ids.length} selected</Label><div className="flex gap-2 text-[12px]"><button className="text-primary hover:underline" onClick={() => set({ group_ids: memberGroups.map((g) => g.id) })}>Members only ({memberGroups.length})</button><button className="text-muted-foreground hover:underline" onClick={() => set({ group_ids: [] })}>Clear</button></div></div>
                  <Input value={groupQuery} onChange={(e) => setGroupQuery(e.target.value)} placeholder="Filter groups…" />
                  <div className="max-h-72 space-y-1 overflow-y-auto rounded-xl border border-border p-2 scrollbar-thin">
                    {filteredGroups.length === 0 && <p className="p-3 text-center text-xs text-muted-foreground">No groups. Add them in Audience.</p>}
                    {filteredGroups.map((g) => (
                      <label key={g.id} className="flex items-center gap-2 rounded-lg p-2 text-[13px] hover:bg-muted/60">
                        <input type="checkbox" checked={form.group_ids.includes(g.id)} onChange={() => set({ group_ids: toggleId(form.group_ids, g.id) })} />
                        <span className="min-w-0 flex-1 truncate">{g.title || g.username || g.link}</span>
                        <span className={`text-[11px] ${g.membership === "member" ? "text-success" : "text-warning"}`}>{g.membership}</span>
                      </label>
                    ))}
                  </div>
                  <p className="text-[11px] text-muted-foreground">Only groups where the account is a member can receive messages.</p>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between"><Label>Content sequence · {form.message_ids.length} selected</Label><Button variant="ghost" size="sm" onClick={() => set({ message_ids: messages.map((m) => m.id) })}>Select all</Button></div>
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1 overflow-hidden rounded-xl border border-input bg-card shadow-panel transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/25">
                    <div className="flex items-center gap-0.5 border-b border-border/70 px-1.5 py-1">
                      {[
                        { icon: Bold, label: "Bold", before: "**", after: "**" },
                        { icon: Italic, label: "Italic", before: "__", after: "__" },
                        { icon: Strikethrough, label: "Strikethrough", before: "~~", after: "~~" },
                        { icon: Code, label: "Inline code", before: "`", after: "`" },
                      ].map((b) => (
                        <button
                          key={b.label}
                          type="button"
                          onClick={() => wrapSelection(b.before, b.after)}
                          title={`${b.label} (Ctrl+B / Ctrl+I)`}
                          aria-label={b.label}
                          className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        >
                          <b.icon className="h-3.5 w-3.5" />
                        </button>
                      ))}
                      <span className="ml-auto pr-1 mono text-[10px] tabular text-muted-foreground">{newMessage.length}/4096</span>
                    </div>
                    <textarea
                      ref={composerRef}
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") { e.preventDefault(); wrapSelection("**", "**"); return; }
                        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "i") { e.preventDefault(); wrapSelection("__", "__"); return; }
                        if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); addMessage(); }
                      }}
                      maxLength={4096}
                      placeholder="Write a message… Markdown and line breaks supported. Shift+Enter for a new line."
                      className="min-h-24 w-full resize-y bg-transparent px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/70"
                    />
                  </div>
                  <Button variant="outline" onClick={addMessage} disabled={!newMessage.trim()} className="self-end"><Plus className="h-4 w-4" /> Add</Button>
                </div>
                <p className="text-[11px] text-muted-foreground">Markdown supported: <code>**bold**</code>, <code>__italic__</code>, <code>`code`</code>. Drag the handle to order the sequence.</p>
                {selectedMessages.length > 0 && (
                  <div>
                    <SectionLabel className="mb-2">Sequence order</SectionLabel>
                    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                      <SortableContext items={form.message_ids} strategy={verticalListSortingStrategy}>
                        <div className="space-y-1.5">{selectedMessages.map((m) => <SortableMessage key={m.id} m={m} onRemove={() => set({ message_ids: form.message_ids.filter((x) => x !== m.id) })} />)}</div>
                      </SortableContext>
                    </DndContext>
                  </div>
                )}
                <div>
                  <SectionLabel className="mb-2">Message library</SectionLabel>
                  <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-border p-2 scrollbar-thin">
                    {messages.map((m) => (
                      <label key={m.id} className="flex items-start gap-2 rounded-lg p-2 text-[13px] hover:bg-muted/60">
                        <input type="checkbox" className="mt-1" checked={form.message_ids.includes(m.id)} onChange={() => set({ message_ids: toggleId(form.message_ids, m.id) })} />
                        <span className="line-clamp-2 min-w-0 flex-1 break-words text-muted-foreground"><MarkdownLite text={m.text} /></span>
                      </label>
                    ))}
                    {messages.length === 0 && <p className="p-3 text-center text-xs text-muted-foreground">No saved messages yet.</p>}
                  </div>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="min-w-0 space-y-1.5"><Label htmlFor="campaign-min">Min interval (s)</Label><Input id="campaign-min" type="number" value={form.min_interval_seconds} onChange={(e) => set({ min_interval_seconds: Number(e.target.value) })} /></div>
                  <div className="min-w-0 space-y-1.5"><Label htmlFor="campaign-max">Max interval (s)</Label><Input id="campaign-max" type="number" value={form.max_interval_seconds} onChange={(e) => set({ max_interval_seconds: Number(e.target.value) })} /></div>
                  <div className="min-w-0 space-y-1.5"><Label htmlFor="campaign-daily">Daily limit</Label><Input id="campaign-daily" type="number" value={form.daily_limit} onChange={(e) => set({ daily_limit: Number(e.target.value) })} /></div>
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor="campaign-window-start">Window start</Label>
                    <Select id="campaign-window-start" value={form.operating_hours_start} onChange={(e) => set({ operating_hours_start: e.target.value })}>
                      {timeOptions(form.operating_hours_start).map((t) => <option key={t} value={t}>{fmtTimeLabel(t)}</option>)}
                    </Select>
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor="campaign-window-end">Window end</Label>
                    <Select id="campaign-window-end" value={form.operating_hours_end} onChange={(e) => set({ operating_hours_end: e.target.value })}>
                      {timeOptions(form.operating_hours_end).map((t) => <option key={t} value={t}>{fmtTimeLabel(t)}</option>)}
                    </Select>
                  </div>
                  <div className="min-w-0 space-y-1.5"><Label htmlFor="campaign-timezone">Timezone</Label><Input id="campaign-timezone" value={form.timezone} onChange={(e) => set({ timezone: e.target.value })} /></div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor="campaign-start-at">Start at (optional)</Label>
                    <div className="flex min-w-0 items-center gap-2">
                      <Input id="campaign-start-at" type="datetime-local" value={form.scheduled_start_at} onChange={(e) => set({ scheduled_start_at: e.target.value })} className="min-w-0 flex-1" />
                      {form.scheduled_start_at && (
                        <Button variant="ghost" size="icon-sm" onClick={() => set({ scheduled_start_at: "" })} aria-label="Clear start time" title="Clear start time">
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground">Hold the campaign until this instant.</p>
                  </div>
                  <div className="min-w-0 space-y-1.5"><Label htmlFor="campaign-quota">Sends per group (0 = unlimited)</Label><Input id="campaign-quota" type="number" min={0} value={form.max_sends_per_target} onChange={(e) => set({ max_sends_per_target: Number(e.target.value) })} /><p className="text-[11px] text-muted-foreground">Finite campaigns complete automatically.</p></div>
                </div>
                <div className="flex flex-wrap gap-6 pt-1">
                  <label className="flex items-center gap-2 text-[13px]"><Switch checked={form.randomize_messages} onCheckedChange={(v) => set({ randomize_messages: v })} /> Random messages</label>
                  <label className="flex items-center gap-2 text-[13px]"><Switch checked={form.randomize_order} onCheckedChange={(v) => set({ randomize_order: v })} /> Random group order</label>
                </div>
              </div>
            )}

            {step === 4 && (
              <div className="space-y-4">
                <SectionLabel>Summary</SectionLabel>
                <div className="grid gap-3 sm:grid-cols-2">
                  {[
                    ["Campaign", form.name || "Untitled"],
                    ["Account", account?.name ?? "—"],
                    ["Audience", `${form.group_ids.length} groups (${memberGroups.filter((g) => form.group_ids.includes(g.id)).length} members)`],
                    ["Messages", `${form.message_ids.length} in sequence`],
                    ["Cadence", `${form.min_interval_seconds}–${form.max_interval_seconds}s`],
                    ["Daily limit", String(form.daily_limit)],
                    ["Window", `${form.operating_hours_start}–${form.operating_hours_end} ${form.timezone}`],
                    ["Quota / group", form.max_sends_per_target ? String(form.max_sends_per_target) : "Unlimited"],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-xl border border-border p-3"><p className="text-[11px] uppercase tracking-wide text-muted-foreground">{k}</p><p className="mt-0.5 text-[13px] font-medium">{v}</p></div>
                  ))}
                </div>
                <div className="space-y-1.5"><Label htmlFor="campaign-name-review">Campaign name</Label><Input id="campaign-name-review" value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="Name your campaign" /></div>
              </div>
            )}

            <div className="mt-6 flex items-center justify-between border-t border-border pt-4">
              <Button variant="ghost" onClick={() => setStep((s) => Math.max(1, s - 1))} disabled={step === 1}><ArrowLeft className="h-4 w-4" /> Back</Button>
              {step < 4 ? (
                <Button onClick={() => setStep((s) => Math.min(4, s + 1))} disabled={!canNext}>Continue <ArrowRight className="h-4 w-4" /></Button>
              ) : (
                <Button onClick={() => save(true)} disabled={saving || !canRun}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} {editId ? "Save & run" : "Create & run"}</Button>
              )}
            </div>
          </CardContent>
        </Card>

        <div className="hidden xl:block">
          <div className="sticky top-20 space-y-3">
            {prior && (
              <div className="rounded-xl border border-border bg-card p-3">
                <div className="flex items-center justify-between">
                  <SectionLabel>Previous performance</SectionLabel>
                  <Badge variant="muted">{prior.today} today</Badge>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                  <div><p className="font-display text-lg font-semibold tabular text-success">{prior.sent}</p><p className="text-[10px] text-muted-foreground">delivered</p></div>
                  <div className="border-x border-border/70"><p className="font-display text-lg font-semibold tabular text-destructive">{prior.failed}</p><p className="text-[10px] text-muted-foreground">failed</p></div>
                  <div><p className="font-display text-lg font-semibold tabular">{prior.sent + prior.failed ? Math.round((prior.sent / (prior.sent + prior.failed)) * 100) : 100}%</p><p className="text-[10px] text-muted-foreground">success</p></div>
                </div>
                <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">Counters carry over when you pause, resume, start or edit this campaign.</p>
              </div>
            )}
            <SectionLabel>Telegram preview</SectionLabel>
            <div className="overflow-hidden rounded-[26px] border border-border bg-[#0f1c1c] p-2 shadow-lift">
              <div className="rounded-[20px] bg-[#172626]">
                <div className="flex items-center gap-2 border-b border-white/10 px-3 py-2.5">
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-500/20 text-[10px] font-semibold text-brand-300">{(account?.name ?? "A").slice(0, 1)}</div>
                  <div><p className="text-[12px] font-medium text-white">{account?.name ?? "Account"}</p><p className="text-[10px] text-white/40">online</p></div>
                </div>
                <div className="min-h-[260px] space-y-2 p-3">
                  {selectedMessages.length === 0 ? <p className="py-16 text-center text-[12px] text-white/35">Your message preview appears here.</p> : selectedMessages.map((m) => (
                    <div key={m.id} className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-brand-600 px-3 py-2 text-[12px] leading-relaxed text-white">
                      <MarkdownLite text={m.text} />
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-2 border-t border-white/10 px-3 py-2 text-[11px] text-white/30"><span className="flex-1 rounded-full bg-white/5 px-3 py-1.5">Message</span><Send className="h-4 w-4" /></div>
              </div>
            </div>
            <div className="rounded-xl border border-border bg-card p-3 text-[11px] text-muted-foreground">
              {form.randomize_messages ? "Messages are sent in random order." : "Messages are sent in the sequence above."} {form.randomize_order ? "Group order is randomized." : ""}
            </div>
          </div>
        </div>
      </div>

      <Dialog open={tplOpen} onOpenChange={setTplOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Save as template</DialogTitle></DialogHeader>
          <div className="space-y-1.5"><Label htmlFor="template-name">Template name</Label><Input id="template-name" value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="Warm intro sequence" /></div>
          <DialogFooter><Button variant="outline" onClick={() => setTplOpen(false)}>Cancel</Button><Button onClick={saveTemplate} disabled={!tplName.trim()}>Save template</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}