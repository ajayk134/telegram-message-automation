import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CalendarClock, CheckCircle2, Clock, ExternalLink, Loader2, MessageSquare, Pause, Play, RotateCcw,
  Square, TriangleAlert, UsersRound,
} from "lucide-react";
import { api } from "../../api";
import { useApp } from "../../store";
import { Badge, Button, Progress, Separator } from "../ui/base";
import { Sheet } from "../ui/overlay";
import { Spinner, StatusBadge } from "../ui/nav";
import { MarkdownLite } from "../ui/markdown";
import type { Campaign, CampaignDetail } from "../../types";
import { fmtDate, fmtNextRun, fmtRelative } from "../../utils";

export function CampaignDrawer({
  campaign,
  onClose,
  onChanged,
}: {
  campaign: Campaign | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const navigate = useNavigate();
  const { notify } = useApp();
  const [detail, setDetail] = useState<CampaignDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (id: number) => {
    setLoading(true);
    try {
      setDetail(await api.get<CampaignDetail>(`/api/campaigns/${id}/detail`));
    } catch {
      setDetail(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setDetail(null);
    if (campaign) void load(campaign.id);
  }, [campaign, load]);

  const c = detail?.campaign ?? campaign;

  const act = async (verb: "start" | "pause" | "resume" | "stop" | "retry-failed") => {
    if (!c) return;
    setBusy(true);
    try {
      await api.post(`/api/campaigns/${c.id}/${verb}`);
      const past = { start: "started", pause: "paused", resume: "resumed", stop: "stopped" }[verb as "start" | "pause" | "resume" | "stop"];
      notify("success", verb === "retry-failed" ? "Failed deliveries requeued" : `Campaign ${past} · ${c.sent_count} delivered, ${c.failed_count} failed so far`);
      await load(c.id);
      onChanged();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusy(false);
    }
  };

  if (!c) {
    return <Sheet open={false} onOpenChange={(v) => !v && onClose()} title="Campaign" children={null} />;
  }

  const total = c.sent_count + c.failed_count;
  const rate = total ? Math.round((c.sent_count / total) * 100) : 100;
  const pending = detail?.pending_jobs ?? 0;
  const failedJobs = detail?.failed_jobs ?? 0;

  return (
    <Sheet
      open={!!campaign}
      onOpenChange={(v) => !v && onClose()}
      title={c.name}
      description={`${c.account_name} · ${c.status}`}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={c.status} />
          {c.scheduled_start_at && new Date(c.scheduled_start_at) > new Date() && (
            <Badge variant="info"><CalendarClock className="h-3 w-3" /> Starts {fmtRelative(c.scheduled_start_at)}</Badge>
          )}
          <Badge variant="muted">{c.group_count} groups</Badge>
          <Badge variant="muted">{c.message_count} messages</Badge>
          {pending > 0 && <Badge variant="info"><Clock className="h-3 w-3" /> {pending} queued</Badge>}
          {failedJobs > 0 && <Badge variant="destructive"><TriangleAlert className="h-3 w-3" /> {failedJobs} failed jobs</Badge>}
        </div>

        <div className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-muted/30 p-3 text-center">
          <div><p className="font-display text-xl font-semibold tabular text-success">{c.sent_count}</p><p className="text-[11px] text-muted-foreground">delivered</p></div>
          <div className="border-x border-border/70"><p className="font-display text-xl font-semibold tabular text-destructive">{c.failed_count}</p><p className="text-[11px] text-muted-foreground">failed</p></div>
          <div><p className="font-display text-xl font-semibold tabular">{rate}%</p><p className="text-[11px] text-muted-foreground">success</p></div>
        </div>

        <div>
          <div className="mb-1.5 flex justify-between text-[11px] text-muted-foreground"><span>Delivery health</span><span>{c.sent_today} today</span></div>
          <Progress value={rate} tone={rate >= 90 ? "success" : rate >= 60 ? "accent" : "destructive"} />
        </div>

        <div className="grid grid-cols-2 gap-3 text-[12px]">
          {[
            ["Cadence", `${c.min_interval_seconds}–${c.max_interval_seconds}s`],
            ["Daily limit", String(c.daily_limit)],
            ["Window", `${c.operating_hours_start}–${c.operating_hours_end}`],
            ["Timezone", c.timezone],
            ["Next run", fmtNextRun(c.next_run_at)],
            ["Last run", c.last_run_at ? fmtRelative(c.last_run_at) : "Never"],
          ].map(([k, v]) => (
            <div key={k} className="rounded-lg border border-border/70 px-3 py-2">
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{k}</p>
              <p className="mt-0.5 truncate font-medium">{v}</p>
            </div>
          ))}
        </div>

        {c.last_error && (
          <p className="rounded-lg border border-destructive/25 bg-destructive/8 px-3 py-2 text-[12px] text-destructive">{c.last_error}</p>
        )}

        <div className="flex flex-wrap gap-2">
          {c.status === "running" ? (
            <Button variant="outline" onClick={() => act("pause")} disabled={busy}><Pause className="h-4 w-4" /> Pause</Button>
          ) : c.status === "paused" ? (
            <Button onClick={() => act("resume")} disabled={busy}><Play className="h-4 w-4" /> Resume</Button>
          ) : (
            <Button onClick={() => act("start")} disabled={busy}><Play className="h-4 w-4" /> Start</Button>
          )}
          <Button variant="outline" onClick={() => act("stop")} disabled={busy || c.status === "stopped"}><Square className="h-4 w-4" /> Stop</Button>
          <Button variant="outline" onClick={() => act("retry-failed")} disabled={busy || failedJobs === 0}><RotateCcw className="h-4 w-4" /> Retry failed</Button>
          <Button variant="ghost" onClick={() => navigate(`/campaigns/${c.id}/edit`)}><ExternalLink className="h-4 w-4" /> Edit</Button>
        </div>

        <Separator />

        {loading ? (
          <div className="flex h-32 items-center justify-center text-primary"><Spinner /></div>
        ) : (
          <>
            <section>
              <h3 className="mb-2 flex items-center gap-2 font-display text-sm font-semibold"><MessageSquare className="h-4 w-4 text-primary" /> Message sequence</h3>
              <div className="space-y-2">
                {(detail?.messages ?? []).length === 0 && <p className="text-[12px] text-muted-foreground">No messages attached.</p>}
                {(detail?.messages ?? []).map((m, i) => (
                  <div key={m.id} className="rounded-xl border border-border bg-muted/20 p-3">
                    <p className="mono mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">Step {i + 1}</p>
                    <div className="text-[13px] leading-relaxed"><MarkdownLite text={m.text} /></div>
                  </div>
                ))}
              </div>
            </section>

            <section>
              <h3 className="mb-2 flex items-center gap-2 font-display text-sm font-semibold"><UsersRound className="h-4 w-4 text-primary" /> Targets</h3>
              <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
                {(detail?.targets ?? []).slice(0, 8).map((t) => (
                  <div key={t.group_id} className="flex items-center justify-between gap-2 px-3 py-2 text-[12px]">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{t.title || t.link}</p>
                      <p className="truncate text-[11px] text-muted-foreground">{t.membership} · next {fmtNextRun(t.next_run_at)}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="tabular text-success">{t.sent_count}</p>
                      {t.failed_count > 0 && <p className="tabular text-[11px] text-destructive">{t.failed_count} failed</p>}
                    </div>
                  </div>
                ))}
                {(detail?.targets ?? []).length === 0 && <p className="px-3 py-4 text-center text-[12px] text-muted-foreground">No targets.</p>}
                {(detail?.targets ?? []).length > 8 && <p className="px-3 py-2 text-center text-[11px] text-muted-foreground">+{(detail?.targets.length ?? 0) - 8} more targets</p>}
              </div>
            </section>

            <section>
              <h3 className="mb-2 flex items-center gap-2 font-display text-sm font-semibold"><CheckCircle2 className="h-4 w-4 text-primary" /> Recent activity</h3>
              <div className="space-y-2">
                {(detail?.logs ?? []).length === 0 && <p className="text-[12px] text-muted-foreground">No campaign activity recorded yet.</p>}
                {(detail?.logs ?? []).slice(0, 8).map((l) => (
                  <div key={l.id} className="flex gap-2.5 text-[12px]">
                    <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${l.level === "error" ? "bg-destructive" : l.level === "warning" ? "bg-warning" : l.level === "success" ? "bg-success" : "bg-info"}`} />
                    <div className="min-w-0">
                      <p className="text-foreground">{l.message}</p>
                      <p className="text-[11px] text-muted-foreground" title={fmtDate(l.created_at)}>{fmtRelative(l.created_at)}</p>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {busy && <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" /> Applying…</p>}
          </>
        )}
      </div>
    </Sheet>
  );
}