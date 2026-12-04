import { useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { api } from "../../api";
import { Button, Input, Label, Switch, Textarea } from "../ui/base";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/overlay";
import type { Account } from "../../types";

export function GlobalCampaignModal({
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
  const set = (p: Partial<typeof form>) => setForm((f) => ({ ...f, ...p }));
  const messages = messagesText.split(/\n\s*\n/).map((m) => m.trim()).filter(Boolean);
  const links = linksText.split("\n").map((l) => l.trim()).filter(Boolean);
  const toggle = (id: number) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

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

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent wide>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-primary" /> Global campaign</DialogTitle>
          <DialogDescription>One campaign per selected account, sharing messages and group links.</DialogDescription>
        </DialogHeader>

        <div className="max-h-[62vh] space-y-4 overflow-y-auto pr-1">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="g-name">Campaign name</Label><Input id="g-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Global outreach" /></div>
            <div className="space-y-1.5"><Label htmlFor="g-tz">Timezone</Label><Input id="g-tz" value={form.timezone} onChange={(e) => set({ timezone: e.target.value })} /></div>
          </div>

          <div className="space-y-2">
            <Label>Accounts</Label>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant={allAccounts ? "default" : "outline"} onClick={() => setAllAccounts(true)}>All accounts ({accounts.length})</Button>
              <Button type="button" size="sm" variant={!allAccounts ? "default" : "outline"} onClick={() => setAllAccounts(false)}>Selected</Button>
            </div>
            {!allAccounts && (
              <div className="max-h-32 space-y-1 overflow-y-auto rounded-lg border border-border p-2">
                {accounts.map((a) => (
                  <label key={a.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={selected.includes(a.id)} onChange={() => toggle(a.id)} /> {a.name}
                  </label>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label>Messages ({messages.length})</Label>
            <Textarea className="min-h-28" value={messagesText} onChange={(e) => setMessagesText(e.target.value)} placeholder={"First message…\n\nSecond message…"} />
            <p className="text-[11px] text-muted-foreground">
              Separate messages with a blank line. Line breaks inside a message are kept. Markdown supported: <code>**bold**</code>, <code>__italic__</code>, <code>`code`</code>.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label>Group links ({links.length})</Label>
            <Textarea className="min-h-24 font-mono text-xs" value={linksText} onChange={(e) => setLinksText(e.target.value)} placeholder={"@group_one\nhttps://t.me/group_two"} />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5"><Label className="text-xs text-muted-foreground">Min interval (s)</Label><Input type="number" value={form.min_interval_seconds} onChange={(e) => set({ min_interval_seconds: Number(e.target.value) })} /></div>
            <div className="space-y-1.5"><Label className="text-xs text-muted-foreground">Max interval (s)</Label><Input type="number" value={form.max_interval_seconds} onChange={(e) => set({ max_interval_seconds: Number(e.target.value) })} /></div>
            <div className="space-y-1.5"><Label className="text-xs text-muted-foreground">Daily limit</Label><Input type="number" value={form.daily_limit} onChange={(e) => set({ daily_limit: Number(e.target.value) })} /></div>
            <div className="space-y-1.5"><Label className="text-xs text-muted-foreground">Start</Label><Input type="time" value={form.operating_hours_start} onChange={(e) => set({ operating_hours_start: e.target.value })} /></div>
            <div className="space-y-1.5"><Label className="text-xs text-muted-foreground">End</Label><Input type="time" value={form.operating_hours_end} onChange={(e) => set({ operating_hours_end: e.target.value })} /></div>
            <label className="flex items-end gap-2 pb-2 text-sm"><Switch checked={form.auto_start} onCheckedChange={(v) => set({ auto_start: v })} /> Start now</label>
          </div>

          <div className="flex flex-wrap gap-6">
            <label className="flex items-center gap-2 text-sm"><Switch checked={form.randomize_messages} onCheckedChange={(v) => set({ randomize_messages: v })} /> Random messages</label>
            <label className="flex items-center gap-2 text-sm"><Switch checked={form.randomize_order} onCheckedChange={(v) => set({ randomize_order: v })} /> Random group order</label>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving || !name || !messages.length || !links.length || (!allAccounts && !selected.length)}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Create for {allAccounts ? "all accounts" : `${selected.length} account(s)`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}