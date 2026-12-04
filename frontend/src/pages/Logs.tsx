import { useMemo, useState } from "react";
import { Download, RefreshCw, ScrollText, Search } from "lucide-react";
import { api } from "../api";
import { usePolling } from "../lib/hooks";
import { Badge, Button, Card, CardContent, Input, Select } from "../components/ui/base";
import { EmptyState, PageHeader, Spinner } from "../components/ui/nav";
import type { Account, LogEntry } from "../types";
import { downloadCsv, fmtDate, fmtRelative } from "../utils";

const LEVEL_STYLE: Record<string, string> = {
  error: "bg-destructive",
  warning: "bg-warning",
  success: "bg-success",
  info: "bg-info",
};
const LEVEL_BADGE: Record<string, "destructive" | "warning" | "success" | "info" | "muted"> = {
  error: "destructive", warning: "warning", success: "success", info: "info",
};

export default function Logs() {
  const [level, setLevel] = useState("all");
  const [accountId, setAccountId] = useState("all");
  const [q, setQ] = useState("");
  const accounts = usePolling<Account[]>(() => api.get("/api/accounts"), 60000);
  const params = useMemo(() => {
    const p = new URLSearchParams({ limit: "250" });
    if (level !== "all") p.set("level", level);
    if (accountId !== "all") p.set("account_id", accountId);
    if (q.trim()) p.set("q", q.trim());
    return p.toString();
  }, [level, accountId, q]);
  const logs = usePolling<LogEntry[]>(() => api.get(`/api/logs?${params}`), 6000, [params]);

  const rows = logs.data ?? [];
  const grouped = useMemo(() => {
    const map = new Map<string, LogEntry[]>();
    for (const l of rows) {
      const key = new Date(l.created_at).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
      map.set(key, [...(map.get(key) ?? []), l]);
    }
    return Array.from(map.entries());
  }, [rows]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Event history"
        title="Activity"
        description="A chronological record of deliveries, joins, account changes and scheduler events."
        icon={<ScrollText className="h-5 w-5" />}
        actions={<>
          <Button variant="outline" onClick={() => logs.refresh()}><RefreshCw className="h-4 w-4" /> Refresh</Button>
          <Button variant="outline" onClick={() => downloadCsv("activity.csv", rows as unknown as Record<string, unknown>[])} disabled={!rows.length}><Download className="h-4 w-4" /> Export</Button>
        </>}
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search events and messages…" className="pl-9" />
        </div>
        <Select value={level} onChange={(e) => setLevel(e.target.value)} className="w-36">
          <option value="all">All levels</option>
          <option value="info">Info</option>
          <option value="success">Success</option>
          <option value="warning">Warning</option>
          <option value="error">Error</option>
        </Select>
        <Select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="w-44">
          <option value="all">All accounts</option>
          {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </Select>
        <span className="ml-auto text-[11px] text-muted-foreground">{rows.length} events</span>
      </div>

      {logs.loading && !logs.data ? (
        <div className="flex h-56 items-center justify-center text-primary"><Spinner className="h-6 w-6" /></div>
      ) : rows.length === 0 ? (
        <EmptyState icon={<ScrollText className="h-5 w-5" />} title="No activity found" description="Try a different filter or run a campaign." />
      ) : (
        <div className="space-y-6">
          {grouped.map(([day, entries]) => (
            <div key={day}>
              <p className="mono mb-2 text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">{day}</p>
              <Card>
                <CardContent className="p-0">
                  <div className="divide-y divide-border/70">
                    {entries.map((l) => (
                      <div key={l.id} className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/40">
                        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${LEVEL_STYLE[l.level] ?? "bg-muted-foreground"}`} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant={LEVEL_BADGE[l.level] ?? "muted"} className="mono text-[10px]">{l.event.replace(/_/g, " ")}</Badge>
                            <span className="text-[11px] text-muted-foreground" title={fmtDate(l.created_at)}>{fmtRelative(l.created_at)}</span>
                          </div>
                          <p className="mt-1 text-[13px] leading-relaxed text-foreground">{l.message}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}