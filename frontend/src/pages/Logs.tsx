import { useEffect, useState } from "react";
import { api } from "../api";
import { Badge, Button, Card, Empty, Field, Spinner } from "../components/ui";
import type { LogEntry } from "../types";
import { fmtDate } from "../utils";

const levelMap = {
  info: { label: "Info", cls: "bg-slate-100 text-slate-600 dark:bg-slate-700/40 dark:text-slate-300" },
  success: { label: "Success", cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400" },
  warning: { label: "Warning", cls: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400" },
  error: { label: "Error", cls: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400" },
};

export default function Logs() {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [level, setLevel] = useState("");
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [offset, setOffset] = useState(0);
  const LIMIT = 50;

  const load = async (append = false, off = 0) => {
    setLoading(true);
    const params = new URLSearchParams({ limit: String(LIMIT), offset: String(off) });
    if (level) params.set("level", level);
    if (q) params.set("q", q);
    try {
      const rows = await api.get<LogEntry[]>(`/api/logs?${params.toString()}`);
      setLogs((prev) => (append ? [...prev, ...rows] : rows));
      setOffset(off + rows.length);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(false, 0);
    const id = setInterval(() => load(false, 0), 8000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [level]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Activity Logs</h1>
        <p className="text-sm text-slate-400">Delivery events, errors and system activity (secrets are never logged)</p>
      </div>

      <Card>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div className="w-40">
            <Field label="Level">
              <select className="input" value={level} onChange={(e) => setLevel(e.target.value)}>
                <option value="">All levels</option>
                <option value="success">Success</option>
                <option value="info">Info</option>
                <option value="warning">Warning</option>
                <option value="error">Error</option>
              </select>
            </Field>
          </div>
          <div className="min-w-[220px] flex-1">
            <Field label="Search">
              <input className="input" placeholder="Search messages…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && load(false, 0)} />
            </Field>
          </div>
          <Button variant="ghost" onClick={() => load(false, 0)}>Refresh</Button>
        </div>

        {loading && logs.length === 0 ? (
          <div className="flex h-40 items-center justify-center text-brand-600"><Spinner className="h-6 w-6" /></div>
        ) : logs.length === 0 ? (
          <Empty text="No activity logs found" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-slate-400">
                <tr>
                  <th className="py-2">Time</th>
                  <th>Level</th>
                  <th>Event</th>
                  <th>Message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="whitespace-nowrap py-2 text-slate-400">{fmtDate(l.created_at)}</td>
                    <td><Badge value={l.level} map={levelMap} /></td>
                    <td className="whitespace-nowrap font-mono text-xs text-slate-500">{l.event}</td>
                    <td className="py-2 text-slate-600 dark:text-slate-300">{l.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-4 flex justify-center">
              <Button variant="ghost" onClick={() => load(true, offset)} disabled={loading}>
                {loading ? "Loading…" : "Load more"}
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
