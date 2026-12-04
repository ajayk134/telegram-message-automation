import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Clock,
  KeyRound,
  LogIn,
  MoreHorizontal,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Trash2,
  Users,
  WifiOff,
} from "lucide-react";
import { api } from "../api";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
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
  Input,
  Label,
  Switch,
} from "../components/ui";
import { ConfirmDialog, Sheet } from "../components/ui/overlay";
import { EmptyState, PageHeader, Spinner, StatusBadge } from "../components/ui/nav";
import { useApp } from "../store";
import { usePolling } from "../lib/hooks";
import type { Account } from "../types";
import { fmtRelative } from "../utils";

type LoginResult = { ok: boolean; message: string; retry_after: number; channel: string };

export default function Accounts() {
  const { notify } = useApp();
  const [addOpen, setAddOpen] = useState(false);
  const [edit, setEdit] = useState<Account | null>(null);
  const [loginAccount, setLoginAccount] = useState<Account | null>(null);
  const [loginChannel, setLoginChannel] = useState("");
  const [toDelete, setToDelete] = useState<Account | null>(null);
  const { data, loading, refresh } = usePolling<Account[]>(() => api.get("/api/accounts"), 8000);

  const accounts = data ?? [];
  const connected = accounts.filter((a) => a.status === "connected").length;
  const restricted = accounts.filter((a) => a.flood_until && new Date(a.flood_until) > new Date()).length;
  const errored = accounts.filter((a) => a.status === "error").length;

  const connect = async (a: Account) => {
    try {
      await api.post(`/api/accounts/${a.id}/connect`);
      notify("success", "Account connected");
      refresh();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Connect failed");
    }
  };
  const disconnect = async (a: Account) => {
    await api.post(`/api/accounts/${a.id}/disconnect`);
    notify("info", "Account disconnected");
    refresh();
  };
  const remove = async (a: Account) => {
    try {
      await api.del(`/api/accounts/${a.id}`);
      notify("success", "Account deleted");
      setToDelete(null);
      refresh();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Delete failed");
    }
  };
  const reconnectAll = async () => {
    try {
      const res = await api.post<{ attempted: number; connected: number }>("/api/accounts/reconnect-all");
      notify(
        res.attempted ? "success" : "info",
        res.attempted ? `Reconnected ${res.connected}/${res.attempted} account(s)` : "No offline accounts to reconnect",
      );
      refresh();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Reconnect failed");
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Telegram Accounts"
        description="Connect accounts, complete OTP verification and monitor session health."
        icon={<Users className="h-5 w-5" />}
        actions={
          <>
            <Button variant="outline" onClick={reconnectAll} disabled={!accounts.length}>
              <RefreshCw className="h-4 w-4" /> Reconnect all
            </Button>
            <Button onClick={() => setAddOpen(true)}><Plus className="h-4 w-4" /> Add account</Button>
          </>
        }
      />

      {accounts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge variant="success">{connected} connected</Badge>
          <Badge variant="muted">{accounts.length - connected} offline</Badge>
          {restricted > 0 && <Badge variant="warning">{restricted} rate-limited</Badge>}
          {errored > 0 && <Badge variant="destructive">{errored} errors</Badge>}
        </div>
      )}

      {errored > 0 && (
        <Alert variant="destructive">
          <AlertTitle className="flex items-center gap-2"><AlertTriangle className="h-4 w-4" /> Account errors detected</AlertTitle>
          <AlertDescription>{errored} account(s) need attention. Use “Complete login” or reconnect to restore sessions.</AlertDescription>
        </Alert>
      )}

      {loading && accounts.length === 0 ? (
        <div className="flex h-56 items-center justify-center text-primary"><Spinner className="h-6 w-6" /></div>
      ) : accounts.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Smartphone className="h-5 w-5" />}
            title="No Telegram accounts yet"
            description="Add an account with its phone number and API credentials, then complete OTP login."
            action={<Button onClick={() => setAddOpen(true)}><Plus className="h-4 w-4" /> Add account</Button>}
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {accounts.map((a) => (
            <AccountCard
              key={a.id}
              account={a}
              onConnect={() => connect(a)}
              onDisconnect={() => disconnect(a)}
              onLogin={() => setLoginAccount(a)}
              onEdit={() => setEdit(a)}
              onDelete={() => setToDelete(a)}
            />
          ))}
        </div>
      )}

      <AddAccountModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onCreated={async (id, channel) => {
          setAddOpen(false);
          await refresh();
          const acc = await api.get<Account>(`/api/accounts/${id}`);
          setLoginChannel(channel);
          setLoginAccount(acc);
        }}
        notify={notify}
      />

      {edit && (
        <EditAccountModal
          account={edit}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            refresh();
          }}
          notify={notify}
        />
      )}

      {loginAccount && (
        <LoginSheet
          account={loginAccount}
          initialChannel={loginChannel}
          onClose={() => {
            setLoginAccount(null);
            setLoginChannel("");
            refresh();
          }}
          notify={notify}
        />
      )}

      <ConfirmDialog
        open={!!toDelete}
        title="Delete account"
        message={`Delete "${toDelete?.name}"? This removes its session, campaigns and groups. This cannot be undone.`}
        confirmLabel="Delete account"
        onConfirm={() => toDelete && remove(toDelete)}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
}

function AccountCard({
  account,
  onConnect,
  onDisconnect,
  onLogin,
  onEdit,
  onDelete,
}: {
  account: Account;
  onConnect: () => void;
  onDisconnect: () => void;
  onLogin: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const needsLogin = ["new", "code_sent", "need_password"].includes(account.status);
  const flooding = account.flood_until && new Date(account.flood_until) > new Date();
  const stale =
    account.last_connected_at && Date.now() - new Date(account.last_connected_at).getTime() > 7 * 86400000;
  const initials = account.name.slice(0, 2).toUpperCase();

  return (
    <Card className="flex flex-col p-5">
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500/15 to-brand-700/10 text-sm font-semibold text-primary">
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate font-semibold">{account.name}</p>
            <StatusBadge status={account.status} />
          </div>
          <p className="truncate text-xs text-muted-foreground">
            {account.phone_masked}{account.tg_username ? ` · @${account.tg_username}` : ""}
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Account actions"><MoreHorizontal className="h-4 w-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Manage</DropdownMenuLabel>
            <DropdownMenuItem onSelect={onEdit}><Pencil className="h-4 w-4" /> Edit account</DropdownMenuItem>
            <DropdownMenuItem onSelect={onLogin}><KeyRound className="h-4 w-4" /> Login / OTP</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-rose-600 focus:text-rose-600" onSelect={onDelete}><Trash2 className="h-4 w-4" /> Delete</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg bg-muted/50 px-3 py-2">
          <p className="text-muted-foreground">Last connected</p>
          <p className="mt-0.5 font-medium">{account.last_connected_at ? fmtRelative(account.last_connected_at) : "Never"}</p>
        </div>
        <div className="rounded-lg bg-muted/50 px-3 py-2">
          <p className="text-muted-foreground">Session</p>
          <p className="mt-0.5 font-medium">{account.connected ? "Active" : "Inactive"}</p>
        </div>
      </div>

      {(flooding || stale || account.status === "error") && (
        <div className="mt-3 space-y-1.5">
          {flooding && <p className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400"><Clock className="h-3.5 w-3.5" /> FloodWait until {fmtRelative(account.flood_until)}</p>}
          {stale && !flooding && <p className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400"><AlertTriangle className="h-3.5 w-3.5" /> Session may be stale</p>}
          {account.status === "error" && <p className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400"><ShieldAlert className="h-3.5 w-3.5" /> {account.last_error || "Reconnection required"}</p>}
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {account.connected ? (
          <Button variant="outline" onClick={onDisconnect}><WifiOff className="h-4 w-4" /> Disconnect</Button>
        ) : needsLogin ? (
          <Button onClick={onLogin}><KeyRound className="h-4 w-4" /> Complete login</Button>
        ) : (
          <Button onClick={onConnect}><Radio className="h-4 w-4" /> Connect</Button>
        )}
        {!needsLogin && <Button variant="ghost" onClick={onLogin}><LogIn className="h-4 w-4" /> {account.connected ? "Re-login" : "Login"}</Button>}
      </div>
    </Card>
  );
}

const emptyForm = { name: "", phone: "", api_id: "", api_hash: "" };

function AddAccountModal({
  open,
  onClose,
  onCreated,
  notify,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: number, channel: string) => void;
  notify: (k: "success" | "error" | "info", t: string) => void;
}) {
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const set = (p: Partial<typeof form>) => setForm((f) => ({ ...f, ...p }));

  const save = async () => {
    setSaving(true);
    let channel = "";
    try {
      const payload: Record<string, unknown> = { name: form.name, phone: form.phone };
      if (form.api_id) payload.api_id = Number(form.api_id);
      if (form.api_hash) payload.api_hash = form.api_hash;
      const created = await api.post<Account>("/api/accounts", payload);
      try {
        const res = await api.post<LoginResult>(`/api/accounts/${created.id}/send_code`, { force_sms: false });
        channel = res.channel || "";
        if (res.ok) notify("success", res.message);
        else notify("info", res.message);
      } catch (e) {
        notify("info", e instanceof Error ? e.message : "Account added. Request a login code.");
      }
      setForm(emptyForm);
      onCreated(created.id, channel);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Could not add account");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent wide>
        <DialogHeader>
          <DialogTitle>Add Telegram account</DialogTitle>
          <DialogDescription>API credentials are encrypted at rest and never shown again.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="a-name">Account name</Label><Input id="a-name" value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="Main account" /></div>
          <div className="space-y-1.5"><Label htmlFor="a-phone">Phone number</Label><Input id="a-phone" value={form.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="+14155550123" /></div>
          <div className="space-y-1.5"><Label htmlFor="a-api-id">API ID <span className="text-muted-foreground">(optional)</span></Label><Input id="a-api-id" value={form.api_id} onChange={(e) => set({ api_id: e.target.value })} placeholder="Uses server default" /></div>
          <div className="space-y-1.5"><Label htmlFor="a-api-hash">API Hash <span className="text-muted-foreground">(optional)</span></Label><Input id="a-api-hash" type="password" value={form.api_hash} onChange={(e) => set({ api_hash: e.target.value })} placeholder="Uses server default" /></div>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Sending schedule, daily limits and randomization are configured per campaign.</p>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving || !form.name || !form.phone}>{saving ? "Adding…" : "Add account"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditAccountModal({
  account,
  onClose,
  onSaved,
  notify,
}: {
  account: Account;
  onClose: () => void;
  onSaved: () => void;
  notify: (k: "success" | "error" | "info", t: string) => void;
}) {
  const [name, setName] = useState(account.name);
  const [enabled, setEnabled] = useState(account.enabled);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await api.patch(`/api/accounts/${account.id}`, { name, enabled });
      notify("success", "Account updated");
      onSaved();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Update failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Edit {account.name}</DialogTitle><DialogDescription>Connection identity and master switch.</DialogDescription></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5"><Label htmlFor="e-name">Account name</Label><Input id="e-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <label className="flex items-center gap-3 text-sm"><Switch checked={enabled} onCheckedChange={setEnabled} /> Account enabled</label>
          <p className="text-xs text-muted-foreground">Sending schedule, daily limits and operating hours are configured per campaign.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Save changes"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LoginSheet({
  account,
  initialChannel,
  onClose,
  notify,
}: {
  account: Account;
  initialChannel: string;
  onClose: () => void;
  notify: (k: "success" | "error" | "info", t: string) => void;
}) {
  const initialStep: "send" | "code" | "password" =
    account.status === "need_password" ? "password" : account.status === "code_sent" ? "code" : "send";
  const [step, setStep] = useState<"send" | "code" | "password">(initialStep);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [channel, setChannel] = useState(initialChannel);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(id);
  }, [cooldown]);

  const channelText = (c: string) =>
    c === "app"
      ? "your Telegram app (official “Telegram” service chat)"
      : c === "sms"
        ? "via SMS"
        : c === "call"
          ? "via phone call"
          : "to your Telegram account";

  const sendCode = async (forceSms = false) => {
    setBusy(true);
    setError("");
    try {
      const res = await api.post<LoginResult>(`/api/accounts/${account.id}/send_code`, { force_sms: forceSms });
      if (res.ok) {
        setChannel(res.channel || "");
        notify("success", res.message || "Login code sent");
        if (res.message.toLowerCase().includes("already logged in")) {
          onClose();
          return;
        }
        setStep("code");
        setCode("");
      } else {
        setError(res.message);
        if (res.retry_after > 0) {
          setCooldown(res.retry_after);
          setStep("code");
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send code");
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await api.post<{ ok: boolean; message: string; password_required: boolean }>(
        `/api/accounts/${account.id}/verify_code`,
        { code },
      );
      if (res.ok) { notify("success", "Account connected"); onClose(); return; }
      if (res.password_required) { notify("info", "Two-factor password required"); setStep("password"); }
      else setError(res.message);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Verification failed");
    } finally {
      setBusy(false);
    }
  };

  const verifyPassword = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await api.post<{ ok: boolean; message: string }>(`/api/accounts/${account.id}/verify_password`, { password });
      if (res.ok) { notify("success", "Account connected"); onClose(); }
      else setError(res.message);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Two-factor sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title={`Login · ${account.name}`} description="Codes and passwords are never stored.">
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Badge variant={step === "password" ? "warning" : "info"}>{step === "password" ? "Step 2 · 2FA" : step === "code" ? "Step 1 · Code" : "Step 1 · Send"}</Badge>
          <span>Telegram will message {account.phone_masked}</span>
        </div>

        {step === "send" && (
          <div className="space-y-3">
            <Button onClick={() => sendCode(false)} disabled={busy}>Send login code</Button>
            <button className="block text-xs font-medium text-primary hover:underline" onClick={() => sendCode(true)} disabled={busy}>
              Send the code via SMS instead
            </button>
          </div>
        )}

        {step === "code" && (
          <div className="space-y-3">
            {channel && <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">Code sent to {channelText(channel)}.</p>}
            <div className="space-y-1.5">
              <Label>Login code</Label>
              <Input
                className="tracking-[0.3em]"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="12345"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, ""))}
                onKeyDown={(e) => e.key === "Enter" && code.length >= 3 && verify()}
                autoFocus
              />
            </div>
            <div className="flex items-center justify-between">
              <Button variant="outline" onClick={() => sendCode(false)} disabled={busy || cooldown > 0}>
                {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
              </Button>
              <Button onClick={verify} disabled={busy || code.length < 3}>Verify</Button>
            </div>
            <button className="text-xs font-medium text-primary hover:underline" onClick={() => sendCode(true)} disabled={busy}>
              Didn’t receive it? Send via SMS
            </button>
          </div>
        )}

        {step === "password" && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Two-factor password</Label>
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && password && verifyPassword()} autoFocus />
            </div>
            <Button onClick={verifyPassword} disabled={busy || !password}>Verify password</Button>
          </div>
        )}

        {error && <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-600 dark:text-rose-400">{error}</p>}
      </div>
    </Sheet>
  );
}