import { useEffect, useState } from "react";
import { Copy, Pencil, Play, RefreshCw, RotateCcw, Square, Trash2 } from "lucide-react";
import { api } from "../../api";
import { Badge, Button, Card, Progress, Separator } from "../ui/base";
import { MarkdownLite } from "../ui/markdown";
import { Sheet } from "../ui/overlay";
import { EmptyState, MembershipBadge, Spinner, StatusBadge, Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/nav";
import type { Campaign, CampaignDetail, Delivery } from "../../types";
import { categorizeError, fmtDate, fmtNextRun, fmtRelative } from "../../utils";

export function CampaignDetailSheet({
  campaign,
  onClose,
  onChanged,
  onEdit,
  onDelete,
  notify,
}: {
  campaign: Campaign;
  onClose: () => void;
  onChanged: () => void;
  onEdit: (c: Campaign) => void;
  onDelete: (c: Campaign) => void;
  notify: (k: "success" | "error" | "info", t: string) => void;
}) {
  const [data, setData] = useState<CampaignDetail | null>(null);
  const [jobs, setJobs] = useState<Delivery[]>([]);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setData(await api.get<CampaignDetail>(`/api/campaigns/${campaign.id}/detail`));
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Failed to load campaign");
    }
  };

  const loadJobs = async () => {
    try {
      setJobs(await api.get<Delivery[]>(`/api/deliveries?campaign_id=${campaign.id}&limit=50`));
    } catch {
      /* non-fatal */
    }
  };

  useEffect(() => {
    load();
    loadJobs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaign.id]);

  const retryJob = async (job: Delivery) => {
    try {
      await api.post(`/api/deliveries/${job.id}/retry`);
      notify("success", "Delivery requeued");
      loadJobs();
      load();
      onChanged();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Retry failed");
    }
  };

  const act = async (verb: string) => {
    setBusy(true);
    try {
      await api.post(`/api/campaigns/${campaign.id}/${verb}`);
      notify("success", `Campaign ${verb === "stop" ? "stopped" : verb + "d"}`);
      await load();
      onChanged();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusy(false);
    }
  };

  const retry = async () => {
    setBusy(true);
    try {
      const res = await api.post<{ retried: number }>(`/api/campaigns/${campaign.id}/retry-failed`);
      notify(res.retried ? "success" : "info", res.retried ? `Requeued ${res.retried} failed message(s)` : "No failed messages to retry");
      await load();
      onChanged();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Retry failed");
    } finally {
      setBusy(false);
    }
  };

  const duplicate = async () => {
    setBusy(true);
    try {
      await api.post(`/api/campaigns/${campaign.id}/duplicate`);
      notify("success", "Campaign duplicated as draft");
      onChanged();
      onClose();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Duplicate failed");
    } finally {
      setBusy(false);
    }
  };

  const c = data?.campaign ?? campaign;
  const successRate = c.sent_count + c.failed_count > 0 ? Math.round((c.sent_count / (c.sent_count + c.failed_count)) * 100) : 100;
  const quota = c.max_sends_per_target * c.group_count;
  const quotaPct = quota > 0 ? Math.min(100, Math.round((c.sent_count / quota) * 100)) : 0;

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title={c.name} description={`${c.account_name}${c.batch_id ? " · global batch" : ""}`} side="right">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={c.status} />
          {c.status !== "running" ? (
            <Button size="sm" onClick={() => act(c.status === "paused" ? "resume" : "start")} disabled={busy}>
              <Play className="h-4 w-4" /> {c.status === "paused" ? "Resume" : "Start"}
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => act("pause")} disabled={busy}>Pause</Button>
          )}
          {c.status === "running" && (
            <Button size="sm" variant="outline" onClick={() => act("stop")} disabled={busy}><Square className="h-3.5 w-3.5" /> Stop</Button>
          )}
          <Button size="sm" variant="outline" onClick={retry} disabled={busy || !data?.failed_jobs}>
            <RotateCcw className="h-3.5 w-3.5" /> Retry failed {data?.failed_jobs ? `(${data.failed_jobs})` : ""}
          </Button>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={() => onEdit(c)}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
          <Button size="sm" variant="ghost" onClick={duplicate} disabled={busy}><Copy className="h-3.5 w-3.5" /> Duplicate</Button>
          <Button size="sm" variant="ghost" className="text-rose-600" onClick={() => onDelete(c)}><Trash2 className="h-3.5 w-3.5" /> Delete</Button>
        </div>

        <Separator />

        {!data ? (
          <div className="flex h-40 items-center justify-center text-primary"><Spinner className="h-6 w-6" /></div>
        ) : (
          <Tabs defaultValue="overview">
            <TabsList className="w-full justify-start overflow-x-auto">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="messages">Messages ({data.messages.length})</TabsTrigger>
              <TabsTrigger value="groups">Groups ({data.targets.length})</TabsTrigger>
              <TabsTrigger value="deliveries">Deliveries ({jobs.length})</TabsTrigger>
              <TabsTrigger value="activity">Activity</TabsTrigger>
            </TabsList>

            <TabsContent value="overview" className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                {[
                  { label: "Sent", value: c.sent_count, tone: "text-emerald-600 dark:text-emerald-400" },
                  { label: "Failed", value: c.failed_count, tone: "text-rose-600 dark:text-rose-400" },
                  { label: "Success", value: `${successRate}%`, tone: "" },
                  { label: "Pending jobs", value: data.pending_jobs, tone: "" },
                ].map((s) => (
                  <div key={s.label} className="rounded-xl bg-muted/50 p-3">
                    <p className="text-xs text-muted-foreground">{s.label}</p>
                    <p className={`mt-0.5 text-lg font-semibold ${s.tone}`}>{s.value}</p>
                  </div>
                ))}
              </div>
              <div className="space-y-2 text-sm">
                <Row label="Sent today" value={`${c.sent_today} / ${c.daily_limit}`} />
                <Row label="Interval" value={`${c.min_interval_seconds}–${c.max_interval_seconds}s`} />
                <Row label="Operating hours" value={`${c.operating_hours_start}–${c.operating_hours_end} · ${c.timezone}`} />
                <Row label="Randomize" value={`${c.randomize_messages ? "messages" : "—"}${c.randomize_order ? " · groups" : ""}`} />
                {c.scheduled_start_at && <Row label="Scheduled start" value={fmtDate(c.scheduled_start_at)} />}
                {c.max_sends_per_target > 0 && <Row label="Sends per group" value={`cap ${c.max_sends_per_target}`} />}
                <Row label="Last run" value={c.last_run_at ? fmtDate(c.last_run_at) : "—"} />
                <Row label="Next run" value={c.next_run_at ? fmtNextRun(c.next_run_at) : "—"} />
              </div>
              {quota > 0 && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Campaign progress</span>
                    <span className="font-medium">{c.sent_count} / {quota} ({quotaPct}%)</span>
                  </div>
                  <Progress value={quotaPct} />
                  {c.completed_at && (
                    <p className="mt-1.5 text-xs text-emerald-600 dark:text-emerald-400">Completed {fmtRelative(c.completed_at)}</p>
                  )}
                </div>
              )}
              {c.last_error && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                  <p className="font-medium">{categorizeError(c.last_error).label}</p>
                  <p className="mt-1">{c.last_error}</p>
                </div>
              )}
            </TabsContent>

            <TabsContent value="messages" className="space-y-2">
              {data.messages.length === 0 ? <EmptyState title="No messages" /> : data.messages.map((m) => (
                <div key={m.id} className="rounded-xl border border-border p-3 text-sm break-words"><MarkdownLite text={m.text} /></div>
              ))}
            </TabsContent>

            <TabsContent value="groups">
              {data.targets.length === 0 ? <EmptyState title="No groups" /> : (
                <div className="space-y-2">
                  {data.targets.map((t) => {
                    const cat = categorizeError(t.last_error);
                    return (
                      <div key={t.group_id} className="rounded-xl border border-border p-3 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate font-medium">{t.title || t.link}</p>
                          <MembershipBadge membership={t.membership} />
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                          <span className="text-emerald-600 dark:text-emerald-400">{t.sent_count} sent</span>
                          <span className="text-rose-600 dark:text-rose-400">{t.failed_count} failed</span>
                          <span>Next {fmtRelative(t.next_run_at)}</span>
                          {t.last_error && <Badge variant={cat.tone === "destructive" ? "destructive" : "warning"}>{cat.label}</Badge>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </TabsContent>

            <TabsContent value="deliveries" className="space-y-2">
              {jobs.length === 0 ? (
                <EmptyState title="No deliveries yet" description="Jobs appear here as soon as the campaign runs." />
              ) : (
                jobs.map((job) => {
                  const cat = categorizeError(job.error);
                  return (
                    <div key={job.id} className="rounded-xl border border-border p-3 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate font-medium">{job.group_title || job.group_link}</p>
                        <Badge
                          variant={
                            job.status === "sent"
                              ? "success"
                              : job.status === "failed"
                                ? "destructive"
                                : job.status === "pending" || job.status === "sending"
                                  ? "info"
                                  : "muted"
                          }
                        >
                          {job.status}
                        </Badge>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                        <span>{job.sent_at ? fmtRelative(job.sent_at) : fmtRelative(job.scheduled_at)}</span>
                        {job.attempts > 0 && <span>attempt {job.attempts}</span>}
                        {job.error && (
                          <span className="text-rose-600 dark:text-rose-400">{cat.label}: {job.error}</span>
                        )}
                        {job.status === "failed" && (
                          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => retryJob(job)}>
                            <RotateCcw className="h-3.5 w-3.5" /> Retry
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </TabsContent>

            <TabsContent value="activity" className="space-y-2">
              {data.logs.length === 0 ? <EmptyState title="No activity yet" /> : data.logs.map((l) => (
                <div key={l.id} className="flex items-start gap-2 text-xs">
                  <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${l.level === "error" ? "bg-rose-500" : l.level === "success" ? "bg-emerald-500" : "bg-sky-500"}`} />
                  <div>
                    <p className="text-foreground">{l.message}</p>
                    <p className="text-muted-foreground">{fmtDate(l.created_at)} · {l.event}</p>
                  </div>
                </div>
              ))}
            </TabsContent>
          </Tabs>
        )}
      </div>
    </Sheet>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}