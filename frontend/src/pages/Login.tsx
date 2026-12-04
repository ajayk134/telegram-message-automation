import { useState } from "react";
import { ArrowRight, Loader2, Lock, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { motion } from "motion/react";
import { useApp } from "../store";
import { Button, Input, Label } from "../components/ui/base";

export default function Login() {
  const { login } = useApp();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <div className="relative hidden overflow-hidden bg-[#06201f] text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-brand-500/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 -left-24 h-96 w-96 rounded-full bg-brand-700/30 blur-3xl" />

        <div className="relative flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-700 shadow-lg shadow-brand-500/30">
            <svg viewBox="0 0 32 32" className="h-6 w-6" fill="none"><path d="M8 17.2 24 8.5l-4.6 14.1-4.1-5.2-3.4 2.6-.9-4.3z" fill="white" /></svg>
          </div>
          <div>
            <p className="font-display text-lg font-semibold leading-none">Dispatch</p>
            <p className="text-xs text-white/60">Telegram campaign operations</p>
          </div>
        </div>

        <div className="relative max-w-md">
          <motion.h1 initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }} className="font-display text-4xl font-semibold leading-[1.1] tracking-tight">
            Run Telegram outreach like a <span className="text-brand-300">control room</span>.
          </motion.h1>
          <p className="mt-4 text-[15px] leading-relaxed text-white/70">
            Orchestrate many accounts, audiences and sequences with live delivery monitoring,
            automated pacing and rate-limit-safe execution.
          </p>
          <div className="mt-8 space-y-3">
            {[
              { icon: Zap, t: "Persistent, restart-safe scheduler" },
              { icon: ShieldCheck, t: "FloodWait-aware, account-level safety" },
              { icon: Sparkles, t: "Markdown campaigns with live preview" },
            ].map((f, i) => (
              <motion.div key={f.t} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 + i * 0.08 }} className="flex items-center gap-3 text-sm text-white/80">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10"><f.icon className="h-3.5 w-3.5 text-brand-300" /></span>
                {f.t}
              </motion.div>
            ))}
          </div>
        </div>

        <p className="relative text-xs text-white/40">Self-hosted · single administrator · no third-party analytics</p>
      </div>

      {/* Auth panel */}
      <div className="flex items-center justify-center bg-background px-6 py-12">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-700 text-white shadow-lg shadow-brand-500/30">
              <svg viewBox="0 0 32 32" className="h-6 w-6" fill="none"><path d="M8 17.2 24 8.5l-4.6 14.1-4.1-5.2-3.4 2.6-.9-4.3z" fill="white" /></svg>
            </div>
            <p className="font-display text-lg font-semibold">Dispatch</p>
          </div>

          <h2 className="font-display text-2xl font-semibold tracking-tight">Welcome back</h2>
          <p className="mt-1.5 text-[13px] text-muted-foreground">Sign in to your campaign workspace.</p>

          <form onSubmit={submit} className="mt-8 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="username">Username</Label>
              <Input id="username" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="admin" required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required />
            </div>
            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/8 px-3 py-2.5 text-[13px] text-foreground">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" /> {error}
              </div>
            )}
            <Button type="submit" size="lg" className="w-full" disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />} Sign in
            </Button>
          </form>

          <p className="mt-8 flex items-center gap-2 text-[11px] text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-primary" /> Sessions are httpOnly and CSRF-protected.
          </p>
        </motion.div>
      </div>
    </div>
  );
}
