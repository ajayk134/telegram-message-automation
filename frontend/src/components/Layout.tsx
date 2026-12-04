import React, { useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { useApp } from "../store";
import { Toasts } from "./ui";

const NAV = [
  { to: "/", label: "Overview", icon: "M3 12l9-9 9 9M5 10v10h14V10", end: true },
  { to: "/accounts", label: "Telegram Accounts", icon: "M12 2a10 10 0 100 20 10 10 0 000-20zM2 12h20M12 2a15 15 0 010 20 15 15 0 010-20z" },
  { to: "/campaigns", label: "Campaigns", icon: "M3 11l18-8-8 18-2-8-8-2z" },
  { to: "/groups", label: "Groups", icon: "M17 20v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M9 10a4 4 0 100-8 4 4 0 000 8zM23 20v-2a4 4 0 00-3-3.87" },
  { to: "/analytics", label: "Analytics", icon: "M3 3v18h18M7 15l4-4 3 3 5-6" },
  { to: "/logs", label: "Activity Logs", icon: "M4 4h16v16H4zM8 8h8M8 12h8M8 16h5" },
  { to: "/settings", label: "Settings", icon: "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a7.65 7.65 0 000-6l2-1.5-2-3.4-2.3 1a8 8 0 00-2.6-1.5L14 1h-4l-.5 2.6A8 8 0 007 5.1l-2.3-1-2 3.4L4.6 9a7.65 7.65 0 000 6l-2 1.5 2 3.4 2.3-1a8 8 0 002.6 1.5L10 23h4l.5-2.6a8 8 0 002.6-1.5l2.3 1 2-3.4z" },
];

export default function Layout() {
  const { admin, logout, theme, toggleTheme } = useApp();
  const [open, setOpen] = useState(false);

  return (
    <div className="flex min-h-screen">
      {open && <div className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden" onClick={() => setOpen(false)} />}
      <aside
        className={`fixed z-40 flex h-full w-64 flex-col border-r border-slate-200 bg-white transition-transform dark:border-slate-800 dark:bg-slate-900 lg:static lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center gap-2 px-5 py-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">
              <path d="M21.5 4.5L2.9 11.6c-1 .4-1 1.7 0 2l4 1.3 1.5 4.6c.3.9 1.4 1.1 2 .4l2.2-2.2 4 2.9c.7.5 1.7.1 1.9-.8l3.2-14.3c.2-1-.8-1.7-1.7-1.3z" />
            </svg>
          </div>
          <div>
            <p className="text-sm font-semibold leading-tight">Campaign Manager</p>
            <p className="text-xs text-slate-400">Telegram automation</p>
          </div>
        </div>
        <nav className="flex-1 space-y-1 px-3 py-2">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end as boolean | undefined}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? "bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300"
                    : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                }`
              }
            >
              <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d={item.icon} />
              </svg>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-100 p-3 dark:border-slate-800">
          <div className="flex items-center justify-between rounded-lg px-3 py-2">
            <div>
              <p className="text-sm font-medium">{admin?.username}</p>
              <p className="text-xs text-slate-400">Administrator</p>
            </div>
            <button onClick={logout} title="Sign out" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-rose-600 dark:hover:bg-slate-800">
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" />
              </svg>
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white/80 px-4 py-3 backdrop-blur dark:border-slate-800 dark:bg-slate-900/80 lg:px-8">
          <button onClick={() => setOpen(true)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M3 6h18M3 12h18M3 18h18" strokeLinecap="round" />
            </svg>
          </button>
          <div className="hidden text-sm text-slate-400 lg:block">Automated Telegram campaign management</div>
          <button onClick={toggleTheme} className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800">
            {theme === "dark" ? (
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" />
              </svg>
            )}
          </button>
        </header>
        <main className="flex-1 px-4 py-6 lg:px-8">
          <Outlet />
        </main>
      </div>
      <Toasts />
    </div>
  );
}
