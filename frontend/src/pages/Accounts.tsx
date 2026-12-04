import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, KeyRound, Loader2, MoreHorizontal, Plus, RefreshCw, ShieldQuestion, Trash2, UserRound } from "lucide-react";
import { api } from "../api";
import { useApp } from "../store";
import { usePolling } from "../lib/hooks";
import { Alert, AlertDescription, AlertTitle, Badge, Button, Input, Label, Switch } from "../components/ui/base";
import { ConfirmDialog, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../components/ui/overlay";
import { EmptyState, PageHeader, Spinner, StatCard, StatusBadge } from "../components/ui/nav";
import type { Account } from "../types";
import { fmtRelative } from "../utils";

function floodRemaining(a: Account): number | null {
  if (!a.flood_until) return null;
  const ms = new Date(a.flood_until).getTime() - Date.now();
  return ms > 0 ? ms : null;
}

export default function Accounts() {
  const { notify } = useApp();
  const accounts = usePolling<Account[]>(() => api.get("/api/accounts"), 10000);
  const [addOpen, setAddOpen] = useState(false);
  const [authId, setAuthId] = useState<number | null>(null);
  const [toDelete, setToDelete] = useState<Account | null>(null);

  const list = accounts.data ?? [];
  const stats = useMemo(() => ({
    total: list.length,
    connected: list.filter((a) => a.connected).length,
    restricted: list.filter((a) => floodRemaining(a) !== null).length,
    errored: list.filter((a) => a.status === "error").length,
  }), [list]);

  const authAccount = list.find((a) => a.id === authId) ?? null;
  const refresh = () => accounts.refresh();

  const reconnectAll = async () => {
    try {
      const res = await api.post<{ attempted: number; connected: number }>("/api/accounts/reconnect-all");
      notify(res.connected ? "success" : "info", res.attempted ? `Reconnected ${res.connected}/${res.attempted}` : "No offline accounts");
      refresh();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Reconnect failed");
    }
  };

  const toggleEnabled = async (a: Account, value: boolean) => {
    try { await api.patch(`/api/accounts/${a.id}`, { enabled: value }); refresh(); }
    catch (e) { notify("error", e instanceof Error ? e.message : "Update failed"); }
  };

  const remove = async (a: Account) => {
    try { await api.del(`/api/accounts/${a.id}`); notify("success", "Account removed"); setToDelete(null); refresh(); }
    catch (e) { notify("error", e instanceof Error ? e.message : "Delete failed"); }
  };

  const connect = async (a: Account) => {
    try { await api.post(`/api/accounts/${a.id}/connect`); notify("success", "Connecting…"); refresh(); }
    catch (e) { notify("error", e instanceof Error ? e.message : "Connect failed"); }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Telegram identities"
        title="Accounts"
        description="Connect and monitor the Telegram accounts that run your campaigns. Sessions and secrets stay encrypted on the server."
        icon={<UserRound className="h-5 w-5" />}
        actions={<>
          <Button variant="outline" onClick={reconnectAll} disabled={!list.length}><RefreshCw className="h-4 w-4" /> Reconnect all</Button>
          <Button onClick={() => setAddOpen(true)}><Plus className="h-4 w-4" /> Add account</Button>
        </>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Accounts" value={stats.total} icon={<UserRound className="h-4 w-4" />} tone="primary" animate />
        <StatCard label="Connected" value={stats.connected} icon={<CheckCircle2 className="h-4 w-4" />} tone="success" animate />
        <StatCard label="Rate limited" value={stats.restricted} icon={<AlertTriangle className="h-4 w-4" />} tone={stats.restricted ? "warning" : "default"} animate />
        <StatCard label="Errors" value={stats.errored} icon={<ShieldQuestion className="h-4 w-4" />} tone={stats.errored ? "danger" : "default"} animate />
      </div>

      {stats.errored > 0 && (
        <Alert variant="destructive">
          <AlertTriangle className="mt-0.5 h-4 w-4 text-destructive" />
          <div><AlertTitle>Session problems</AlertTitle><AlertDescription>{stats.errored} account(s) reported an error. Reconnect or re-authenticate.</AlertDescription></div>
        </Alert>
      )}

      {accounts.loading && !accounts.data ? (
        <div className="flex h-56 items-center justify-center text-primary"><Spinner className="h-6 w-6" /></div>
      ) : list.length === 0 ? (
        <EmptyState icon={<UserRound className="h-5 w-5" />} title="No Telegram accounts" description="Add an account and complete the Telegram login to start sending." action={<Button onClick={() => setAddOpen(true)}><Plus className="h-4 w-4" /> Add account</Button>} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((a) => {
            const flood = floodRemaining(a);
            const needsAuth = ["new", "disconnected", "code_sent", "need_password", "error"].includes(a.status) && !a.connected;
            return (
              <div key={a.id} className="group relative overflow-hidden rounded-xl border border-border bg-card p-5 shadow-panel">
                <div className="flex items-start gap-3">
                  <div className="relative">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-soft font-display text-base font-semibold uppercase text-primary">{(a.first_name || a.name).slice(0, 1)}</div>
                    <span className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card ${a.connected ? "bg-success" : a.status === "error" ? "bg-destructive" : "bg-muted-foreground"}`} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate font-display text-[15px] font-semibold">{a.name}</p>
                      {!a.enabled && <Badge variant="muted">disabled</Badge>}
                    </div>
                    <p className="mono truncate text-[11px] text-muted-foreground">{a.phone_masked}{a.tg_username ? ` · @${a.tg_username}` : ""}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <StatusBadge status={a.status} />
                      {flood && <Badge variant="warning">FloodWait {fmtRelative(a.flood_until)}</Badge>}
                    </div>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="Account actions"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {a.connected ? (
                        <DropdownMenuItem onSelect={() => api.post(`/api/accounts/${a.id}/disconnect`).then(refresh)}>Disconnect</DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem onSelect={() => connect(a)}>Connect</DropdownMenuItem>
                      )}
                      <DropdownMenuItem onSelect={() => setAuthId(a.id)}><KeyRound className="h-4 w-4" /> Authenticate</DropdownMenuItem>
                      <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setToDelete(a)}><Trash2 className="h-4 w-4" /> Remove</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                {a.last_error && <p className="mt-3 line-clamp-2 rounded-lg bg-destructive/8 px-2.5 py-1.5 text-[11px] text-destructive">{a.last_error}</p>}

                <div className="mt-4 flex items-center justify-between border-t border-border/70 pt-3">
                  <label className="flex items-center gap-2 text-[12px] text-muted-foreground"><Switch checked={a.enabled} onCheckedChange={(v) => toggleEnabled(a, v)} /> Enabled</label>
                  <Button size="sm" variant={needsAuth ? "default" : "outline"} onClick={() => setAuthId(a.id)}>
                    {needsAuth ? <KeyRound className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />} {needsAuth ? "Authenticate" : "Manage"}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <AddAccountDialog open={addOpen} onOpenChange={setAddOpen} onDone={refresh} />
      <AuthDialog account={authAccount} onClose={() => setAuthId(null)} onDone={refresh} />
      <ConfirmDialog open={!!toDelete} title="Remove account" message={`Remove "${toDelete?.name}"? Its session and campaigns will be deleted. This cannot be undone.`} confirmLabel="Remove" onConfirm={() => toDelete && remove(toDelete)} onCancel={() => setToDelete(null)} />
    </div>
  );
}

function AddAccountDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (v: boolean) => void; onDone: () => void }) {
  const { notify } = useApp();
  const [form, setForm] = useState({ name: "", phone: "", api_id: "", api_hash: "" });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api.post("/api/accounts", {
        name: form.name, phone: form.phone,
        api_id: form.api_id ? Number(form.api_id) : undefined,
        api_hash: form.api_hash || undefined,
      });
      notify("success", "Account added — click Authenticate to sign in");
      onOpenChange(false);
      setForm({ name: "", phone: "", api_id: "", api_hash: "" });
      onDone();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Could not add account");
    } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Add Telegram account</DialogTitle><DialogDescription>Provide the phone number. API credentials default to the instance configuration.</DialogDescription></DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="acc-label">Label</Label><Input id="acc-label" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Support team" /></div>
          <div className="space-y-1.5"><Label htmlFor="acc-phone">Phone</Label><Input id="acc-phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+15550001000" /></div>
          <div className="space-y-1.5"><Label htmlFor="acc-api-id">API ID <span className="text-muted-foreground">(optional)</span></Label><Input id="acc-api-id" value={form.api_id} onChange={(e) => setForm({ ...form, api_id: e.target.value })} /></div>
          <div className="space-y-1.5"><Label htmlFor="acc-api-hash">API hash <span className="text-muted-foreground">(optional)</span></Label><Input id="acc-api-hash" type="password" value={form.api_hash} onChange={(e) => setForm({ ...form, api_hash: e.target.value })} /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button onClick={save} disabled={busy || !form.name || !form.phone}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Add account</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AuthDialog({ account, onClose, onDone }: { account: Account | null; onClose: () => void; onDone: () => void }) {
  const { notify } = useApp();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const open = !!account;

  const call = async (path: string, body?: unknown) => {
    if (!account) return;
    setBusy(true);
    try {
      const res = await api.post<{ ok?: boolean; message?: string }>(`/api/accounts/${account.id}/${path}`, body);
      onDone();
      if (res && res.ok === false) notify("error", res.message || "Telegram rejected this step");
      else notify("success", res?.message || "Step complete");
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Failed");
    } finally { setBusy(false); }
  };

  const stage = account?.status === "code_sent" ? "code" : account?.status === "need_password" ? "password" : "start";

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Authenticate {account?.name}</DialogTitle>
          <DialogDescription>Complete the Telegram login. Codes and 2FA passwords are never stored.</DialogDescription>
        </DialogHeader>
        {stage === "start" && (
          <div className="space-y-4">
            <p className="text-[13px] text-muted-foreground">Send a login code to <span className="mono text-foreground">{account?.phone_masked}</span>.</p>
            <Button onClick={() => call("send_code", { force_sms: false })} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />} Send code</Button>
          </div>
        )}
        {stage === "code" && (
          <div className="space-y-4">
            <div className="space-y-1.5"><Label htmlFor="acc-code">Login code</Label><Input id="acc-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="12345" className="mono" /></div>
            <Button onClick={() => call("verify_code", { code })} disabled={busy || code.length < 3}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Verify code</Button>
          </div>
        )}
        {stage === "password" && (
          <div className="space-y-4">
            <div className="space-y-1.5"><Label htmlFor="acc-2fa">Two-step password</Label><Input id="acc-2fa" type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
            <Button onClick={() => call("verify_password", { password })} disabled={busy || !password}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Submit password</Button>
          </div>
        )}
        <DialogFooter><Button variant="outline" onClick={onClose}>Close</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
