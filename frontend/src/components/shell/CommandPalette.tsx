import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Command } from "cmdk";
import {
  Activity, BarChart3, Gauge, LogOut, Moon, Plus, RefreshCw, Send, Settings, Sparkles, Sun, Users, UsersRound, Wrench, ScrollText, Pause, Play,
} from "lucide-react";
import { api } from "../../api";
import { useApp } from "../../store";
import type { Campaign } from "../../types";

export interface CommandAction {
  id: string;
  label: string;
  icon: React.ReactNode;
  run: () => void | Promise<void>;
  group: string;
  keywords?: string;
}

export function CommandPalette({
  open,
  onOpenChange,
  onNewCampaign,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onNewCampaign: () => void;
}) {
  const navigate = useNavigate();
  const { theme, toggleTheme, logout, notify } = useApp();

  const go = (path: string) => {
    navigate(path);
    onOpenChange(false);
  };

  const actions = useMemo<CommandAction[]>(
    () => [
      { id: "new-campaign", label: "New campaign", icon: <Plus className="h-4 w-4" />, run: () => { onOpenChange(false); onNewCampaign(); }, group: "Create", keywords: "build start" },
      { id: "goto-overview", label: "Go to Overview", icon: <Activity className="h-4 w-4" />, run: () => go("/"), group: "Navigate", keywords: "home dashboard" },
      { id: "goto-accounts", label: "Go to Telegram Accounts", icon: <Users className="h-4 w-4" />, run: () => go("/accounts"), group: "Navigate" },
      { id: "goto-campaigns", label: "Go to Campaigns", icon: <Send className="h-4 w-4" />, run: () => go("/campaigns"), group: "Navigate" },
      { id: "goto-audience", label: "Go to Audience", icon: <UsersRound className="h-4 w-4" />, run: () => go("/groups"), group: "Navigate" },
      { id: "goto-deliveries", label: "Go to Operations", icon: <Gauge className="h-4 w-4" />, run: () => go("/deliveries"), group: "Navigate", keywords: "deliveries live" },
      { id: "goto-automation", label: "Go to Automation", icon: <Wrench className="h-4 w-4" />, run: () => go("/automation"), group: "Navigate", keywords: "schedule calendar" },
      { id: "goto-analytics", label: "Go to Analytics", icon: <BarChart3 className="h-4 w-4" />, run: () => go("/analytics"), group: "Navigate" },
      { id: "goto-logs", label: "Go to Activity Logs", icon: <ScrollText className="h-4 w-4" />, run: () => go("/logs"), group: "Navigate" },
      { id: "goto-settings", label: "Go to Settings", icon: <Settings className="h-4 w-4" />, run: () => go("/settings"), group: "Navigate" },
      {
        id: "pause-all", label: "Pause all running campaigns", icon: <Pause className="h-4 w-4" />, group: "Act",
        keywords: "stop hold", run: async () => {
          onOpenChange(false);
          try { const r = await api.post<{ updated: number }>("/api/campaigns/control/pause"); notify("success", `Paused ${r.updated} campaign(s)`); }
          catch (e) { notify("error", e instanceof Error ? e.message : "Failed"); }
        },
      },
      {
        id: "resume-all", label: "Resume all campaigns", icon: <Play className="h-4 w-4" />, group: "Act",
        run: async () => {
          onOpenChange(false);
          try { const r = await api.post<{ updated: number }>("/api/campaigns/control/resume"); notify("success", `Resumed ${r.updated} campaign(s)`); }
          catch (e) { notify("error", e instanceof Error ? e.message : "Failed"); }
        },
      },
      {
        id: "reconnect-all", label: "Reconnect all offline accounts", icon: <RefreshCw className="h-4 w-4" />, group: "Act",
        keywords: "restore telegram", run: async () => {
          onOpenChange(false);
          try { const r = await api.post<{ attempted: number; connected: number }>("/api/accounts/reconnect-all"); notify("success", `Reconnected ${r.connected}/${r.attempted}`); }
          catch (e) { notify("error", e instanceof Error ? e.message : "Failed"); }
        },
      },
      { id: "theme", label: `Switch to ${theme === "dark" ? "light" : "dark"} theme`, icon: theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />, run: () => { toggleTheme(); onOpenChange(false); }, group: "Preferences" },
      { id: "signout", label: "Sign out", icon: <LogOut className="h-4 w-4" />, run: () => { onOpenChange(false); void logout(); }, group: "Preferences" },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [theme],
  );

  const groups = ["Create", "Navigate", "Act", "Preferences"];

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Command menu"
      className="fixed left-1/2 top-[16%] z-[60] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-lift"
      overlayClassName="fixed inset-0 z-[59] bg-[#041c1c]/55 backdrop-blur-[2px]"
    >
      <div className="flex items-center gap-2 border-b border-border px-3.5">
        <Sparkles className="h-4 w-4 text-primary" />
        <Command.Input autoFocus placeholder="Search pages, run actions…" className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground/70" />
        <Command.Loading>…</Command.Loading>
      </div>
      <Command.List className="max-h-[52vh] overflow-y-auto scrollbar-thin p-2">
        <Command.Empty className="py-8 text-center text-[13px] text-muted-foreground">No results.</Command.Empty>
        {groups.map((g) => {
          const items = actions.filter((a) => a.group === g);
          if (!items.length) return null;
          return (
            <Command.Group key={g} heading={g} className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.16em] [&_[cmdk-group-heading]]:text-muted-foreground/70">
              {items.map((a) => (
                <Command.Item
                  key={a.id}
                  value={`${a.label} ${a.keywords ?? ""}`}
                  onSelect={() => void a.run()}
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] aria-selected:bg-muted"
                >
                  <span className="text-muted-foreground">{a.icon}</span>
                  {a.label}
                </Command.Item>
              ))}
            </Command.Group>
          );
        })}
      </Command.List>
    </Command.Dialog>
  );
}

// keep type import used even if trimmed by tree-shaking
export type { Campaign };