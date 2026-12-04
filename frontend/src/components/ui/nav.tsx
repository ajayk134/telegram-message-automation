import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { Loader2, TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "../../lib/utils";
import { Badge, Card } from "./base";

/* ------------------------------------------------------------------ Tabs */
export const Tabs = TabsPrimitive.Root;
export function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List className={cn("inline-flex h-9 items-center gap-1 rounded-[10px] border border-border bg-muted/60 p-1 text-muted-foreground", className)} {...props} />;
}
export function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1 text-[13px] font-medium transition-all focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-panel",
        className,
      )}
      {...props}
    />
  );
}
export function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn("mt-4 focus-visible:outline-none", className)} {...props} />;
}

/* -------------------------------------------------------------- Spinner */
export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("h-4 w-4 animate-spin", className)} aria-hidden />;
}

/* ------------------------------------------------------------ PageHeader */
export function PageHeader({
  title,
  description,
  icon,
  actions,
  eyebrow,
  children,
}: {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  eyebrow?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-5 border-b border-border/70 pb-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-start gap-3.5">
          {icon ? (
            <div className="mt-1 hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-primary shadow-panel sm:flex">
              {icon}
            </div>
          ) : null}
          <div className="min-w-0">
            {eyebrow ? <p className="mono mb-1 text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">{eyebrow}</p> : null}
            <h1 className="font-display text-[26px] font-semibold leading-none tracking-tight text-balance sm:text-[30px]">{title}</h1>
            {description ? <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-muted-foreground">{description}</p> : null}
            {children}
          </div>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------- NumberTicker */
export function NumberTicker({ value, className, duration = 700 }: { value: number; className?: string; duration?: number }) {
  const [display, setDisplay] = React.useState(value);
  const previous = React.useRef(value);
  React.useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplay(value);
      previous.current = value;
      return;
    }
    const from = previous.current;
    const to = value;
    if (from === to) return;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(from + (to - from) * eased));
      if (t < 1) frame = requestAnimationFrame(tick);
      else previous.current = to;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);
  return <span className={cn("tabular", className)}>{display.toLocaleString()}</span>;
}

/* ---------------------------------------------------------------- Stat */
export function StatCard({
  label,
  value,
  hint,
  icon,
  trend,
  tone = "default",
  animate = false,
  className,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon?: React.ReactNode;
  trend?: number;
  tone?: "default" | "primary" | "success" | "warning" | "danger" | "accent";
  animate?: boolean;
  className?: string;
}) {
  const toneCls =
    tone === "primary" ? "text-primary"
    : tone === "success" ? "text-success"
    : tone === "warning" ? "text-warning"
    : tone === "danger" ? "text-destructive"
    : tone === "accent" ? "text-accent"
    : "";
  return (
    <Card className={cn("group relative overflow-hidden p-4", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="line-clamp-2 text-[10px] font-medium uppercase leading-tight tracking-[0.06em] text-muted-foreground sm:text-[11px] sm:tracking-[0.08em]" title={label}>{label}</p>
          <p className={cn("mt-2 font-display text-[26px] font-semibold leading-none tracking-tight tabular", toneCls)}>
            {animate && typeof value === "number" ? <NumberTicker value={value} /> : value}
          </p>
          {hint ? <p className="mt-1.5 truncate text-[11px] text-muted-foreground">{hint}</p> : null}
        </div>
        <div className="flex flex-col items-end gap-2">
          {icon ? <div className="rounded-lg border border-border/60 bg-muted/50 p-1.5 text-muted-foreground transition-colors group-hover:text-primary">{icon}</div> : null}
          {typeof trend === "number" ? (
            <span className={cn("inline-flex items-center gap-0.5 text-[11px] font-medium", trend >= 0 ? "text-success" : "text-destructive")}>
              {trend >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
              {Math.abs(trend)}%
            </span>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------ EmptyState */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-16 text-center", className)}>
      {icon ? (
        <div className="relative mb-4">
          <div className="absolute inset-0 rounded-2xl bg-primary/10 blur-md" />
          <div className="relative rounded-2xl border border-border bg-card p-3 text-primary shadow-panel">{icon}</div>
        </div>
      ) : null}
      <p className="font-display text-sm font-semibold">{title}</p>
      {description ? <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------- Statuses */
const STATUS_MAP: Record<string, { label: string; variant: "success" | "warning" | "destructive" | "info" | "muted" | "default" | "accent"; dot: string }> = {
  connected: { label: "Connected", variant: "success", dot: "bg-success" },
  code_sent: { label: "Code sent", variant: "info", dot: "bg-info" },
  need_password: { label: "2FA needed", variant: "warning", dot: "bg-warning" },
  disconnected: { label: "Disconnected", variant: "muted", dot: "bg-muted-foreground" },
  new: { label: "New", variant: "muted", dot: "bg-muted-foreground" },
  error: { label: "Error", variant: "destructive", dot: "bg-destructive" },
  draft: { label: "Draft", variant: "muted", dot: "bg-muted-foreground" },
  running: { label: "Running", variant: "success", dot: "bg-success animate-pulse" },
  paused: { label: "Paused", variant: "warning", dot: "bg-warning" },
  stopped: { label: "Stopped", variant: "destructive", dot: "bg-destructive" },
  completed: { label: "Completed", variant: "info", dot: "bg-info" },
};
export function StatusBadge({ status }: { status: string }) {
  const item = STATUS_MAP[status] ?? { label: status, variant: "muted" as const, dot: "bg-muted-foreground" };
  return (
    <Badge variant={item.variant} className="gap-1.5">
      <span className={cn("h-1.5 w-1.5 rounded-full", item.dot)} />
      {item.label}
    </Badge>
  );
}

const MEMBERSHIP_MAP: Record<string, { label: string; variant: "success" | "warning" | "info" | "muted" | "destructive" }> = {
  member: { label: "Member", variant: "success" },
  joined: { label: "Joined", variant: "success" },
  not_member: { label: "Not member", variant: "warning" },
  pending: { label: "Pending", variant: "info" },
  left: { label: "Left", variant: "muted" },
  unknown: { label: "Unknown", variant: "muted" },
  error: { label: "Error", variant: "destructive" },
};
export function MembershipBadge({ membership }: { membership: string }) {
  const item = MEMBERSHIP_MAP[membership] ?? { label: membership, variant: "muted" as const };
  return <Badge variant={item.variant}>{item.label}</Badge>;
}

/* -------------------------------------------------------- SectionLabel */
export function SectionLabel({ children, className, action }: { children: React.ReactNode; className?: string; action?: React.ReactNode }) {
  return (
    <div className={cn("flex items-center justify-between gap-2", className)}>
      <p className="mono text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">{children}</p>
      {action}
    </div>
  );
}