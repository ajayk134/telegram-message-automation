import { useEffect, useState } from "react";
import { Bookmark, Loader2, Trash2, Wand2 } from "lucide-react";
import { api } from "../../api";
import { Badge, Button, Input, Label, Switch } from "../ui/base";
import {
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Sheet,
} from "../ui/overlay";
import { EmptyState, Spinner } from "../ui/nav";
import type { Account, CampaignTemplate } from "../../types";
import { fmtRelative } from "../../utils";

export function TemplatesSheet({
  open,
  onOpenChange,
  accounts,
  onUsed,
  notify,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: Account[];
  onUsed: () => void;
  notify: (k: "success" | "error" | "info", t: string) => void;
}) {
  const [templates, setTemplates] = useState<CampaignTemplate[] | null>(null);
  const [useTemplate, setUseTemplate] = useState<CampaignTemplate | null>(null);
  const [toDelete, setToDelete] = useState<CampaignTemplate | null>(null);

  const load = async () => {
    try {
      setTemplates(await api.get<CampaignTemplate[]>("/api/campaigns/templates"));
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Could not load templates");
    }
  };

  useEffect(() => {
    if (open) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const remove = async (t: CampaignTemplate) => {
    try {
      await api.del(`/api/campaigns/templates/${t.id}`);
      notify("success", "Template deleted");
      setToDelete(null);
      load();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Delete failed");
    }
  };

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange} title="Campaign templates" description="Reusable message and schedule configurations.">
        {!templates ? (
          <div className="flex h-40 items-center justify-center text-primary"><Spinner className="h-6 w-6" /></div>
        ) : templates.length === 0 ? (
          <EmptyState
            icon={<Bookmark className="h-5 w-5" />}
            title="No templates yet"
            description="Open a campaign editor and choose “Save as template”."
          />
        ) : (
          <div className="space-y-3">
            {templates.map((t) => {
              const msgs = Array.isArray(t.config?.messages) ? (t.config.messages as string[]) : [];
              const links = Array.isArray(t.config?.group_links) ? (t.config.group_links as string[]) : [];
              return (
                <div key={t.id} className="rounded-xl border border-border p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{t.name}</p>
                      {t.description ? <p className="text-xs text-muted-foreground">{t.description}</p> : null}
                      <p className="mt-1 text-[11px] text-muted-foreground">Saved {fmtRelative(t.created_at)}</p>
                    </div>
                    <Button variant="ghost" size="icon" onClick={() => setToDelete(t)} aria-label="Delete template">
                      <Trash2 className="h-4 w-4 text-rose-500" />
                    </Button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Badge variant="muted">{msgs.length} messages</Badge>
                    <Badge variant="muted">{links.length} groups</Badge>
                    <Badge variant="muted">{String(t.config?.daily_limit ?? 50)}/day</Badge>
                  </div>
                  <Button size="sm" className="mt-3" onClick={() => setUseTemplate(t)}>
                    <Wand2 className="h-4 w-4" /> Use template
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </Sheet>

      {useTemplate && (
        <InstantiateModal
          template={useTemplate}
          accounts={accounts}
          onClose={() => setUseTemplate(null)}
          onDone={() => {
            setUseTemplate(null);
            onOpenChange(false);
            onUsed();
          }}
          notify={notify}
        />
      )}

      <ConfirmDialog
        open={!!toDelete}
        title="Delete template"
        message={`Delete "${toDelete?.name}"? This will not affect existing campaigns.`}
        confirmLabel="Delete"
        onConfirm={() => toDelete && remove(toDelete)}
        onCancel={() => setToDelete(null)}
      />
    </>
  );
}

function InstantiateModal({
  template,
  accounts,
  onClose,
  onDone,
  notify,
}: {
  template: CampaignTemplate;
  accounts: Account[];
  onClose: () => void;
  onDone: () => void;
  notify: (k: "success" | "error" | "info", t: string) => void;
}) {
  const [name, setName] = useState(template.name);
  const [allAccounts, setAllAccounts] = useState(true);
  const [selected, setSelected] = useState<number[]>([]);
  const [autoStart, setAutoStart] = useState(false);
  const [busy, setBusy] = useState(false);
  const toggle = (id: number) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const run = async () => {
    setBusy(true);
    try {
      const res = await api.post<{ created: number; warnings: string[] }>(
        `/api/campaigns/templates/${template.id}/instantiate`,
        { account_ids: allAccounts ? null : selected, name, auto_start: autoStart },
      );
      notify("success", `Created ${res.created} campaign(s) from template`);
      if (res.warnings?.length) notify("info", res.warnings.join(" · "));
      onDone();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Could not use template");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Use “{template.name}”</DialogTitle>
          <DialogDescription>Create campaigns for all or selected accounts.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5"><Label htmlFor="t-name">Campaign name</Label><Input id="t-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="space-y-2">
            <Label>Accounts</Label>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant={allAccounts ? "default" : "outline"} onClick={() => setAllAccounts(true)}>All ({accounts.length})</Button>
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
          <label className="flex items-center gap-2 text-sm"><Switch checked={autoStart} onCheckedChange={setAutoStart} /> Start immediately</label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={run} disabled={busy || !name || (!allAccounts && !selected.length)}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Create campaigns
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}