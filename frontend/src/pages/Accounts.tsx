import { useEffect, useState } from "react";
import { api } from "../api";
import { Badge, Button, Card, ConfirmDialog, Empty, Field, Modal, Spinner, Toggle } from "../components/ui";
import { useApp } from "../store";
import type { Account } from "../types";
import { fmtRelative } from "../utils";

const emptyForm = {
  name: "",
  phone: "",
  api_id: "",
  api_hash: "",
};

type Form = typeof emptyForm;

export default function Accounts() {
  const { notify } = useApp();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [edit, setEdit] = useState<Account | null>(null);
  const [loginAccount, setLoginAccount] = useState<Account | null>(null);
  const [loginChannel, setLoginChannel] = useState("");
  const [toDelete, setToDelete] = useState<Account | null>(null);

  const load = async () => {
    try {
      setAccounts(await api.get<Account[]>("/api/accounts"));
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Failed to load accounts");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const id = setInterval(load, 8000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connect = async (a: Account) => {
    try {
      await api.post(`/api/accounts/${a.id}/connect`);
      notify("success", "Account connected");
      load();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Connect failed");
    }
  };
  const disconnect = async (a: Account) => {
    await api.post(`/api/accounts/${a.id}/disconnect`);
    notify("info", "Account disconnected");
    load();
  };
  const remove = async (a: Account) => {
    try {
      await api.del(`/api/accounts/${a.id}`);
      notify("success", "Account deleted");
      setToDelete(null);
      load();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Delete failed");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Telegram Accounts</h1>
          <p className="text-sm text-slate-400">Each account runs its own isolated worker and configuration</p>
        </div>
        <Button onClick={() => setAddOpen(true)}>+ Add account</Button>
      </div>

      {loading ? (
        <div className="flex h-40 items-center justify-center text-brand-600"><Spinner className="h-6 w-6" /></div>
      ) : accounts.length === 0 ? (
        <Card><Empty text="No Telegram accounts yet. Add one to get started." /></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {accounts.map((a) => (
            <Card key={a.id} className="flex flex-col gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{a.name}</p>
                  <p className="text-xs text-slate-400">{a.phone_masked}{a.tg_username ? ` · @${a.tg_username}` : ""}</p>
                </div>
                <Badge value={a.status} />
              </div>

              <p className="text-xs text-slate-400">
                {a.last_connected_at ? `Last connected ${fmtRelative(a.last_connected_at)}` : "Never connected"}
              </p>
              {a.last_error && <p className="truncate text-xs text-rose-500" title={a.last_error}>{a.last_error}</p>}

              <div className="mt-auto flex flex-wrap gap-2">
                {a.connected ? (
                  <Button variant="ghost" onClick={() => disconnect(a)}>Disconnect</Button>
                ) : a.status === "disconnected" || a.status === "error" ? (
                  <Button onClick={() => connect(a)}>Connect</Button>
                ) : null}
                <Button
                  variant={["new", "code_sent", "need_password"].includes(a.status) ? "primary" : "ghost"}
                  onClick={() => setLoginAccount(a)}
                >
                  {["new", "code_sent", "need_password"].includes(a.status)
                    ? "Complete login"
                    : a.connected
                      ? "Re-login"
                      : "Login / OTP"}
                </Button>
                <Button variant="ghost" onClick={() => setEdit(a)}>Edit</Button>
                <Button variant="ghost" className="text-rose-600" onClick={() => setToDelete(a)}>Delete</Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <AddAccountModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onCreated={async (accountId, channel) => {
          setAddOpen(false);
          await load();
          setLoginChannel(channel);
          try {
            const acc = await api.get<Account>(`/api/accounts/${accountId}`);
            setLoginAccount(acc);
          } catch {
            /* the list refresh already succeeded */
          }
        }}
        notify={notify}
      />

      {edit && (
        <EditAccountModal
          account={edit}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            load();
          }}
          notify={notify}
        />
      )}

      {loginAccount && (
        <LoginModal
          account={loginAccount}
          initialChannel={loginChannel}
          onClose={() => {
            setLoginAccount(null);
            setLoginChannel("");
            load();
          }}
          notify={notify}
        />
      )}

      <ConfirmDialog
        open={!!toDelete}
        title="Delete account"
        message={`Delete "${toDelete?.name}"? This removes its session file, campaigns and groups. This cannot be undone.`}
        confirmLabel="Delete account"
        onConfirm={() => toDelete && remove(toDelete)}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
}

function AddAccountModal({
  open,
  onClose,
  onCreated,
  notify,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (accountId: number, channel: string) => void;
  notify: (k: "success" | "error" | "info", t: string) => void;
}) {
  const [form, setForm] = useState<Form>(emptyForm);
  const [saving, setSaving] = useState(false);

  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));

  const save = async () => {
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: form.name,
        phone: form.phone,
      };
      if (form.api_id) payload.api_id = Number(form.api_id);
      if (form.api_hash) payload.api_hash = form.api_hash;
      const created = await api.post<Account>("/api/accounts", payload);
      // Request the OTP right away so the code field can be shown immediately.
      let channel = "";
      try {
        const res = await api.post<{ ok: boolean; message: string; retry_after: number; channel?: string }>(
          `/api/accounts/${created.id}/send_code`,
          { force_sms: false },
        );
        channel = res.channel || "";
        if (res.ok) notify("success", res.message || "Login code sent");
        else notify("info", res.message);
      } catch (e) {
        notify("info", e instanceof Error ? e.message : "Account added. Request a login code to continue.");
      }
      setForm(emptyForm);
      await onCreated(created.id, channel);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Could not add account");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Add Telegram account" wide>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Account name"><input className="input" value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="Main account" /></Field>
        <Field label="Phone number" hint="International format, e.g. +14155550123">
          <input className="input" value={form.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="+1..." />
        </Field>
        <Field label="API ID" hint="Optional if a default is configured">
          <input className="input" value={form.api_id} onChange={(e) => set({ api_id: e.target.value })} />
        </Field>
        <Field label="API Hash" hint="Stored encrypted; never shown again">
          <input className="input" type="password" value={form.api_hash} onChange={(e) => set({ api_hash: e.target.value })} />
        </Field>
      </div>
      <p className="mt-3 text-xs text-slate-400">
        Sending schedule, daily limits and randomization are configured per campaign.
      </p>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button onClick={save} loading={saving} disabled={!form.name || !form.phone}>Add account</Button>
      </div>
    </Modal>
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
  const [form, setForm] = useState({
    name: account.name,
    enabled: account.enabled,
  });
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const save = async () => {
    setSaving(true);
    try {
      await api.patch(`/api/accounts/${account.id}`, form);
      notify("success", "Account updated");
      onSaved();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Update failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`Edit ${account.name}`}>
      <Field label="Account name"><input className="input" value={form.name} onChange={(e) => set({ name: e.target.value })} /></Field>
      <div className="mt-4"><Toggle checked={form.enabled} onChange={(v) => set({ enabled: v })} label="Account enabled" /></div>
      <p className="mt-3 text-xs text-slate-400">
        Sending schedule, daily limits, operating hours and randomization are configured per campaign.
      </p>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button onClick={save} loading={saving}>Save changes</Button>
      </div>
    </Modal>
  );
}

function LoginModal({
  account,
  initialChannel = "",
  onClose,
  notify,
}: {
  account: Account;
  initialChannel?: string;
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

  const channelText = (c: string) =>
    c === "app"
      ? "your Telegram app (open Telegram and look for the official “Telegram” service chat)"
      : c === "sms"
        ? "via SMS"
        : c === "call"
          ? "via phone call"
          : c === "email"
            ? "via email"
            : "to your Telegram account";

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(id);
  }, [cooldown]);

  const sendCode = async (forceSms = false) => {
    setBusy(true);
    setError("");
    try {
      const res = await api.post<{ ok: boolean; message: string; retry_after: number; channel: string }>(
        `/api/accounts/${account.id}/send_code`,
        { force_sms: forceSms },
      );
      if (res.ok) {
        setChannel(res.channel || "");
        notify("success", res.message || "Login code sent");
        if ((res.message || "").toLowerCase().includes("already logged in")) {
          onClose();
          return;
        }
        setStep("code");
        setCode("");
      } else {
        setError(res.message);
        if (res.retry_after > 0) {
          // A code may already have been issued; let the user enter it while throttled.
          setCooldown(res.retry_after);
          setStep("code");
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send the code");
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
      if (res.ok) {
        notify("success", "Account connected");
        onClose();
        return;
      }
      if (res.password_required) {
        notify("info", "Two-factor password required");
        setStep("password");
      } else {
        setError(res.message);
      }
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
      const res = await api.post<{ ok: boolean; message: string }>(
        `/api/accounts/${account.id}/verify_password`,
        { password },
      );
      if (res.ok) {
        notify("success", "Account connected");
        onClose();
      } else {
        setError(res.message);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Two-factor sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  const stepLabel =
    step === "password" ? "Step 2 of 2 · Two-factor" : step === "code" ? "Step 1 of 2 · Login code" : "Login";

  return (
    <Modal open onClose={onClose} title={`Login · ${account.name}`}>
      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-400">{stepLabel}</p>
      <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
        Telegram will send a login code to <strong>{account.phone_masked}</strong>. Codes and passwords are never stored.
      </p>

      {step === "send" && (
        <div className="space-y-3">
          <Button onClick={() => sendCode(false)} loading={busy}>Send login code</Button>
          <button
            type="button"
            onClick={() => sendCode(true)}
            disabled={busy}
            className="block text-xs font-medium text-brand-600 hover:underline disabled:opacity-50"
          >
            Send the code via SMS instead
          </button>
        </div>
      )}

      {step === "code" && (
        <div className="space-y-4">
          {channel && (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
              Code sent to {channelText(channel)}.
            </p>
          )}
          <Field label="Login code">
            <input
              className="input tracking-[0.3em]"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="12345"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, ""))}
              onKeyDown={(e) => e.key === "Enter" && code.length >= 3 && verify()}
              autoFocus
            />
          </Field>
          <div className="flex items-center justify-between">
            <Button variant="ghost" onClick={() => sendCode(false)} loading={busy} disabled={cooldown > 0}>
              {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
            </Button>
            <Button onClick={verify} loading={busy} disabled={code.length < 3}>Verify</Button>
          </div>
          <button
            type="button"
            onClick={() => sendCode(true)}
            disabled={busy}
            className="text-xs font-medium text-brand-600 hover:underline disabled:opacity-50"
          >
            Didn’t receive it? Send the code via SMS instead
          </button>
        </div>
      )}

      {step === "password" && (
        <div className="space-y-4">
          <Field label="Two-factor password">
            <input
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && password && verifyPassword()}
              autoFocus
            />
          </Field>
          <Button onClick={verifyPassword} loading={busy} disabled={!password}>Verify password</Button>
        </div>
      )}

      {error && (
        <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
          {error}
        </p>
      )}
    </Modal>
  );
}
