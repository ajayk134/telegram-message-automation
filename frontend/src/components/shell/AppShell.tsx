import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Activity, BarChart3, Bell, ChevronsUpDown, Command as CommandIcon, Gauge, LogOut, Menu, Moon, PanelLeftClose, PanelLeftOpen,
  Plus, ScrollText, Send, Settings, Sun, Users, UsersRound, Wrench, Search,
} from "lucide-react";
import { motion } from "motion/react";
import { cn } from "../../lib/utils";
import { api } from "../../api";
import { useApp } from "../../store";
import { usePolling } from "../../lib/hooks";
import { useLocalState } from "../../lib/saved";
import { Button, Kbd } from "../ui/base";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, Popover, PopoverContent, PopoverTrigger, Sheet, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../ui/overlay";
import { CommandPalette } from "./CommandPalette";
import type { LogEntry } from "../../types";
import { fmtRelative } from "../../utils";

interface StatusData { server_time: string; accounts_connected: number; campaigns_running: number; jobs_pending: number }

const NAV = [
  { group: "Workspace", items: [
    { to: "/", label: "Overview", icon: Activity, end: true },
    { to: "/campaigns", label: "Campaigns", icon: Send },
    { to: "/groups", label: "Audience", icon: UsersRound },
    { to: "/accounts", label: "Accounts", icon: Users },
  ]},
  { group: "Operations", items: [
    { to: "/deliveries", label: "Operations", icon: Gauge },
    { to: "/automation", label: "Automation", icon: Wrench },
  ]},
  { group: "Insights", items: [
    { to: "/analytics", label: "Analytics", icon: BarChart3 },
    { to: "/logs", label: "Activity", icon: ScrollText },
  ]},
  { group: "System", items: [
    { to: "/settings", label: "Settings", icon: Settings },
  ]},
];

const TITLES: Record<string, { title: string; sub: string }> = {
  "/": { title: "Overview", sub: "Command deck" },
  "/campaigns": { title: "Campaigns", sub: "Sequences & runs" },
  "/groups": { title: "Audience", sub: "Groups & membership" },
  "/accounts": { title: "Accounts", sub: "Telegram identities" },
  "/deliveries": { title: "Operations", sub: "Live delivery stream" },
  "/automation": { title: "Automation", sub: "Schedule & pacing" },
  "/analytics": { title: "Analytics", sub: "Performance intelligence" },
  "/logs": { title: "Activity", sub: "Event history" },
  "/settings": { title: "Settings", sub: "Instance & security" },
  "/campaigns/new": { title: "Campaign Builder", sub: "New campaign" },
};

function metaFor(pathname: string) {
  if (TITLES[pathname]) return TITLES[pathname];
  if (pathname.startsWith("/campaigns/") && pathname.endsWith("/edit")) {
    return { title: "Campaign Builder", sub: "Editing campaign" };
  }
  return { title: "Dispatch", sub: "Telegram campaign ops" };
}

function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden>
      <rect width="32" height="32" rx="9" fill="url(#bm)" />
      <path d="M8 17.2 24 8.5l-4.6 14.1-4.1-5.2-3.4 2.6-.9-4.3z" fill="white" />
      <path d="M11 21.2l.6 3.3 1.9-2.1" fill="rgba(255,255,255,.7)" />
      <defs>
        <linearGradient id="bm" x1="0" y1="0" x2="32" y2="32">
          <stop stopColor="var(--color-brand-400)" />
          <stop offset="1" stopColor="var(--color-brand-700)" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function Brand({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <BrandMark className="h-8 w-8 shrink-0 rounded-[9px] shadow-[0_6px_18px_-8px_rgba(5,150,140,.8)]" />
      {!collapsed && (
        <div className="min-w-0">
          <p className="truncate font-display text-[15px] font-semibold leading-none tracking-tight">Dispatch</p>
          <p className="truncate text-[11px] text-muted-foreground">Telegram campaign ops</p>
        </div>
      )}
    </div>
  );
}

function SidebarNav({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  return (
    <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 py-3 scrollbar-thin" aria-label="Main">
      {NAV.map((section) => (
        <div key={section.group}>
          {!collapsed && <p className="px-2.5 pb-1.5 mono text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground/60">{section.group}</p>}
          <div className="space-y-0.5">
            {section.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end as boolean | undefined}
                onClick={onNavigate}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  cn(
                    "group relative flex items-center gap-3 rounded-[10px] px-2.5 py-2 text-[13px] font-medium transition-colors",
                    collapsed && "justify-center px-0",
                    isActive ? "bg-primary-soft text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && !collapsed && <span className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-primary" />}
                    <item.icon className="h-[17px] w-[17px] shrink-0" />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}

export default function AppShell() {
  const { admin, logout, theme, toggleTheme } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("nav:collapsed") === "1");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  const status = usePolling<StatusData>(() => api.get("/api/status"), 15000);
  const notifications = usePolling<LogEntry[]>(() => api.get("/api/logs?limit=6"), 20000);
  const [seenLogId, setSeenLogId] = useLocalState<number>("notifications:seen", 0);
  const unread = (notifications.data ?? []).filter((l) => l.id > seenLogId && (l.level === "error" || l.level === "warning")).length;
  const markRead = () => {
    const max = Math.max(0, ...(notifications.data ?? []).map((l) => l.id));
    if (max > seenLogId) setSeenLogId(max);
  };
  const meta = metaFor(location.pathname);

  useEffect(() => localStorage.setItem("nav:collapsed", collapsed ? "1" : "0"), [collapsed]);
  useEffect(() => setMobileOpen(false), [location.pathname]);

  useEffect(() => {
    let gPressed = false;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((o) => !o);
        return;
      }
      if (typing) return;
      if (e.key === "g") { gPressed = true; setTimeout(() => (gPressed = false), 700); return; }
      if (gPressed) {
        const map: Record<string, string> = { o: "/", c: "/campaigns", g: "/groups", a: "/accounts", d: "/deliveries", n: "/automation", s: "/settings", l: "/logs", y: "/analytics" };
        if (map[e.key]) { navigate(map[e.key]); gPressed = false; }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  const newCampaign = () => {
    navigate("/campaigns/new");
  };

  const userMenu = useMemo(() => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className={cn("flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-left transition-colors hover:bg-muted", collapsed && "justify-center")}>
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/12 text-[11px] font-semibold uppercase text-primary">
            {(admin?.username ?? "A").slice(0, 2)}
          </div>
          {!collapsed && (
            <>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium leading-tight">{admin?.username}</p>
                <p className="truncate text-[11px] text-muted-foreground">Administrator</p>
              </div>
              <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground" />
            </>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="right" className="w-52">
        <DropdownMenuLabel>{admin?.username}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate("/settings")}><Settings className="h-4 w-4" /> Settings</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void logout()}><LogOut className="h-4 w-4" /> Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ), [admin, collapsed, logout, navigate]);

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex min-h-screen bg-background">
        {/* Desktop sidebar */}
        <aside className={cn("sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border bg-card/70 transition-[width] duration-200 lg:flex", collapsed ? "w-[64px]" : "w-[248px]")}>
          <div className="flex h-14 items-center justify-between px-3">
            <Brand collapsed={collapsed} />
            {!collapsed && (
              <button onClick={() => setCollapsed(true)} className="rounded-md p-1.5 text-muted-foreground transition hover:bg-muted" aria-label="Collapse sidebar">
                <PanelLeftClose className="h-4 w-4" />
              </button>
            )}
          </div>
          {collapsed && (
            <button onClick={() => setCollapsed(false)} className="mx-auto mb-1 rounded-md p-1.5 text-muted-foreground transition hover:bg-muted" aria-label="Expand sidebar">
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          )}
          <SidebarNav collapsed={collapsed} />
          <div className="space-y-2 border-t border-border p-2.5">
            {!collapsed && (
              <div className="flex items-center gap-2 rounded-[10px] bg-muted/50 px-2.5 py-2 text-[11px] text-muted-foreground">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-70" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-success" />
                </span>
                <span className="truncate">{status.data ? `${status.data.campaigns_running} running · ${status.data.jobs_pending} queued` : "System online"}</span>
              </div>
            )}
            {userMenu}
          </div>
        </aside>

        {/* Mobile drawer */}
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen} side="left" title="Navigation" bare>
          <div className="flex h-full flex-col">
            <div className="flex h-14 items-center border-b border-border px-4"><Brand /></div>
            <SidebarNav collapsed={false} onNavigate={() => setMobileOpen(false)} />
            <div className="border-t border-border p-3">{userMenu}</div>
          </div>
        </Sheet>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border glass px-3 lg:px-6">
            <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
              <Menu className="h-5 w-5" />
            </Button>
            <div className="hidden min-w-0 sm:block">
              <p className="truncate font-display text-[13px] font-semibold leading-tight">{meta.title}</p>
              <p className="truncate text-[11px] text-muted-foreground">{meta.sub}</p>
            </div>

            <button
              onClick={() => setCmdOpen(true)}
              className="ml-auto flex h-8.5 items-center gap-2 rounded-[10px] border border-border bg-card px-2.5 py-1.5 text-[13px] text-muted-foreground shadow-panel transition hover:bg-muted/60"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Search or run a command</span>
              <kbd className="ml-1 hidden items-center gap-0.5 rounded border border-border bg-muted px-1.5 py-0.5 mono text-[10px] md:inline-flex">
                <CommandIcon className="h-2.5 w-2.5" />K
              </kbd>
            </button>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="outline" size="sm" onClick={newCampaign} className="hidden sm:flex">
                  <Plus className="h-3.5 w-3.5" /> New
                </Button>
              </TooltipTrigger>
              <TooltipContent>New campaign · <Kbd>g</Kbd> <Kbd>c</Kbd></TooltipContent>
            </Tooltip>
            <Popover onOpenChange={(open) => open && markRead()}>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Notifications" className="relative">
                  <Bell className="h-4 w-4" />
                  {unread > 0 && <span className="absolute right-1.5 top-1.5 flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-70" /><span className="relative inline-flex h-2 w-2 rounded-full bg-accent" /></span>}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80 p-0">
                <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
                  <p className="font-display text-[13px] font-semibold">Notifications</p>
                  {unread > 0 ? <span className="text-[11px] text-accent">{unread} new alert{unread === 1 ? "" : "s"}</span> : <span className="text-[11px] text-muted-foreground">All caught up</span>}
                </div>
                <div className="max-h-80 overflow-y-auto scrollbar-thin">
                  {(notifications.data ?? []).length === 0 && <p className="px-3 py-8 text-center text-[12px] text-muted-foreground">No recent events.</p>}
                  {(notifications.data ?? []).map((l) => (
                    <button key={l.id} onClick={() => navigate("/logs")} className="flex w-full items-start gap-2.5 border-b border-border/60 px-3 py-2.5 text-left transition-colors last:border-0 hover:bg-muted/50">
                      <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${l.level === "error" ? "bg-destructive" : l.level === "warning" ? "bg-warning" : l.level === "success" ? "bg-success" : "bg-info"}`} />
                      <span className="min-w-0">
                        <span className="line-clamp-2 block text-[12px] leading-snug text-foreground">{l.message}</span>
                        <span className="block text-[10px] text-muted-foreground">{fmtRelative(l.created_at)}</span>
                      </span>
                    </button>
                  ))}
                </div>
                <button onClick={() => navigate("/logs")} className="w-full border-t border-border px-3 py-2 text-[12px] font-medium text-primary transition-colors hover:bg-muted/50">View all activity</button>
              </PopoverContent>
            </Popover>
            <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label="Toggle theme">
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
          </header>

          <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 pb-24 lg:px-6 lg:py-7 lg:pb-10">
            <motion.div key={location.pathname} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}>
              <Outlet />
            </motion.div>
          </main>
        </div>

        {/* Mobile bottom nav */}
        <nav className="fixed inset-x-0 bottom-0 z-30 flex items-stretch border-t border-border glass lg:hidden" aria-label="Primary">
          {[
            { to: "/", label: "Home", icon: Activity, end: true },
            { to: "/campaigns", label: "Campaigns", icon: Send },
            { to: "/deliveries", label: "Operations", icon: Gauge },
            { to: "/analytics", label: "Analytics", icon: BarChart3 },
          ].map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end as boolean | undefined}
              className={({ isActive }) => cn("flex flex-1 flex-col items-center gap-1 py-2.5 text-[10px] font-medium", isActive ? "text-primary" : "text-muted-foreground")}
            >
              <item.icon className="h-5 w-5" />
              {item.label}
            </NavLink>
          ))}
          <button onClick={() => setMobileOpen(true)} className="flex flex-1 flex-col items-center gap-1 py-2.5 text-[10px] font-medium text-muted-foreground">
            <Menu className="h-5 w-5" /> More
          </button>
        </nav>

        <CommandPalette open={cmdOpen} onOpenChange={setCmdOpen} onNewCampaign={newCampaign} />
      </div>
    </TooltipProvider>
  );
}