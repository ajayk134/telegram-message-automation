import { useState } from "react";
import { useApp } from "../store";
import { Button, Field } from "../components/ui";

export default function Login() {
  const { login, notify } = useApp();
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
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-50 via-brand-50 to-slate-100 p-4 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-lg shadow-brand-600/30">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor">
              <path d="M21.5 4.5L2.9 11.6c-1 .4-1 1.7 0 2l4 1.3 1.5 4.6c.3.9 1.4 1.1 2 .4l2.2-2.2 4 2.9c.7.5 1.7.1 1.9-.8l3.2-14.3c.2-1-.8-1.7-1.7-1.3z" />
            </svg>
          </div>
          <div className="text-center">
            <h1 className="text-xl font-semibold">Campaign Manager</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">Sign in to your admin dashboard</p>
          </div>
        </div>
        <form onSubmit={submit} className="card space-y-4">
          <Field label="Username">
            <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" />
          </Field>
          <Field label="Password">
            <input
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              autoFocus
            />
          </Field>
          <Button type="submit" loading={loading} className="w-full">
            Sign in
          </Button>
        </form>
        <p className="mt-4 text-center text-xs text-slate-400">Single-admin instance · no public registration</p>
      </div>
    </div>
  );
}
