import { useState } from "react";
import { ArrowRight, BarChart3, Lock, Moon, Send, ShieldCheck, Sparkles, Sun, Users } from "lucide-react";
import { useApp } from "../store";
import { Button, Input, Label } from "../components/ui/base";

export default function Login() {
  const { login, notify, theme, toggleTheme } = useApp();
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await login(username, password);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen bg-background">
      <div className="absolute right-4 top-4 z-10">
        <Button variant="outline" size="icon" onClick={toggleTheme} aria-label="Toggle theme">
          {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
      </div>

      {/* Brand panel */}
      <div className="relative hidden w-1/2 flex-col justify-between overflow-hidden border-r border-border bg-gradient-to-br from-brand-950 via-brand-900 to-slate-950 p-12 text-white lg:flex">
        <div className="pointer-events-none absolute inset-0 opacity-40 [background-image:radial-gradient(circle_at_20%_20%,rgba(99,102,241,0.45),transparent_45%),radial-gradient(circle_at_80%_70%,rgba(56,189,248,0.25),transparent_40%)]" />
        <div className="relative">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10 backdrop-blur">
              <Send className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold">Campaign Manager</p>
              <p className="text-xs text-white/60">Telegram automation suite</p>
            </div>
          </div>
        </div>

        <div className="relative max-w-md">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white/80 backdrop-blur">
            <Sparkles className="h-3.5 w-3.5" /> Premium self-hosted
          </span>
          <h1 className="mt-5 text-4xl font-semibold leading-tight tracking-tight text-balance">
            Run Telegram campaigns with clarity and control.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-white/65">
            Manage accounts, audiences and schedules from one elegant workspace — built for operators who value reliability.
          </p>
          <div className="mt-8 grid grid-cols-3 gap-3">
            {[
              { icon: Users, label: "Multi-account" },
              { icon: BarChart3, label: "Live analytics" },
              { icon: ShieldCheck, label: "Rate-limit safe" },
            ].map((f) => (
              <div key={f.label} className="rounded-xl border border-white/10 bg-white/5 p-3 backdrop-blur">
                <f.icon className="h-4 w-4 text-white/70" />
                <p className="mt-2 text-xs font-medium text-white/80">{f.label}</p>
              </div>
            ))}
          </div>
        </div>

        <p className="relative text-xs text-white/40">Single-admin instance · no public registration</p>
      </div>

      {/* Form panel */}
      <div className="flex w-full flex-col items-center justify-center px-6 py-12 lg:w-1/2">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex flex-col items-center gap-3 lg:hidden">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-lg shadow-brand-600/25">
              <Send className="h-5 w-5" />
            </div>
            <div className="text-center">
              <h1 className="text-xl font-semibold">Campaign Manager</h1>
              <p className="text-sm text-muted-foreground">Sign in to your admin workspace</p>
            </div>
          </div>

          <div className="hidden lg:block">
            <h2 className="text-2xl font-semibold tracking-tight">Welcome back</h2>
            <p className="mt-1 text-sm text-muted-foreground">Sign in to manage your Telegram operations.</p>
          </div>

          <form onSubmit={submit} className="mt-8 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="username">Username</Label>
              <Input
                id="username"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoFocus
              />
            </div>
            <Button type="submit" size="lg" className="w-full" disabled={loading || !password}>
              {loading ? "Signing in…" : "Sign in"}
              {!loading && <ArrowRight className="h-4 w-4" />}
            </Button>
          </form>

          <div className="mt-6 flex items-center gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
            <Lock className="h-3.5 w-3.5" />
            Protected admin area. Credentials are stored securely in Doppler.
          </div>
        </div>
      </div>
    </div>
  );
}