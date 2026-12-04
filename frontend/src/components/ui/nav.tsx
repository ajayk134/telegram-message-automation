import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { Loader2, TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "../../lib/utils";
import { Badge, Card } from "./base";

/* ------------------------------------------------------------------ Tabs */
export const Tabs = TabsPrimitive.Root;
export function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      className={cn("inline-flex h-9 items-center justify-center gap-1 rounded-lg bg-muted p-1 text-muted-foreground", className)}
      {...props}
    />
  );
}
export function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1 text-sm font-medium transition-all focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm",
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
  children,
}: {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex items-start gap-3">
        {icon ? (
          <div className="mt-0.5 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            {icon}
          </div>
        ) : null}
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
          {description ? <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p> : null}
          {children}
        </div>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------- NumberTicker */
export function NumberTicker({
  value,
  className,
  duration = 700,
}: {
  value: number;
  className?: string;
  duration?: number;
}) {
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

  return <span className={cn("tabular-nums", className)}>{display.toLocaleString()}</span>;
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
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon?: React.ReactNode;
  trend?: number;
  tone?: "default" | "primary" | "success" | "warning" | "danger";
  animate?: boolean;
}) {
  const toneCls =
    tone === "primary"
      ? "text-primary"
      : tone === "success"
        ? "text-emerald-600 dark:text-emerald-400"
        : tone === "warning"
          ? "text-amber-600 dark:text-amber-400"
          : tone === "danger"
            ? "text-rose-600 dark:text-rose-400"
            : "";
  return (
    <Card className="relative overflow-hidden p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase leading-tight tracking-wide text-muted-foreground" title={label}>{label}</p>
          <p className={cn("mt-1.5 text-2xl font-semibold tracking-tight", toneCls)}>
            {animate && typeof value === "number" ? <NumberTicker value={value} /> : value}
          </p>
          {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
        </div>
        <div className="flex flex-col items-end gap-2">
          {icon ? <div className="rounded-lg bg-muted p-2 text-muted-foreground">{icon}</div> : null}
          {typeof trend === "number" ? (
            <span
              className={cn(
                "inline-flex items-center gap-0.5 text-xs font-medium",
                trend >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400",
              )}
            >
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
    <div className={cn("flex flex-col items-center justify-center px-6 py-14 text-center", className)}>
      {icon ? <div className="mb-3 rounded-2xl bg-muted p-3 text-muted-foreground">{icon}</div> : null}
      <p className="text-sm font-medium">{title}</p>
      {description ? <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------- Statuses */
const STATUS_MAP: Record<string, { label: string; variant: "success" | "warning" | "destructive" | "info" | "muted" | "default"; dot: string }> = {
  connected: { label: "Connected", variant: "success", dot: "bg-emerald-500" },
  code_sent: { label: "Code sent", variant: "info", dot: "bg-sky-500" },
  need_password: { label: "2FA needed", variant: "warning", dot: "bg-amber-500" },
  disconnected: { label: "Disconnected", variant: "muted", dot: "bg-slate-400" },
  new: { label: "New", variant: "muted", dot: "bg-slate-400" },
  error: { label: "Error", variant: "destructive", dot: "bg-rose-500" },
  draft: { label: "Draft", variant: "muted", dot: "bg-slate-400" },
  running: { label: "Running", variant: "success", dot: "bg-emerald-500 animate-pulse" },
  paused: { label: "Paused", variant: "warning", dot: "bg-amber-500" },
  stopped: { label: "Stopped", variant: "destructive", dot: "bg-rose-500" },
  completed: { label: "Completed", variant: "info", dot: "bg-sky-500" },
};

export function StatusBadge({ status }: { status: string }) {
  const item = STATUS_MAP[status] ?? { label: status, variant: "muted" as const, dot: "bg-slate-400" };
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