import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../api";
import { Card, Empty, MembershipBadge, Spinner, Stat, usePolling } from "../components/ui";
import type { AccountAnalytics, GroupAnalytics, Overview, TimeseriesPoint } from "../types";
import { fmtNumber } from "../utils";

const PERIODS = [
  { key: "daily", label: "Daily", days: 30 },
  { key: "weekly", label: "Weekly", days: 120 },
  { key: "monthly", label: "Monthly", days: 365 },
];

export default function Analytics() {
  const [period, setPeriod] = useState(PERIODS[0]);
  const overview = usePolling<Overview>(() => api.get("/api/analytics/overview"), 15000);
  const series = usePolling<TimeseriesPoint[]>(
    () => api.get(`/api/analytics/timeseries?period=${period.key}&days=${period.days}`),
    30000,
    [period.key],
  );
  const accounts = usePolling<AccountAnalytics[]>(() => api.get("/api/analytics/accounts"), 15000);
  const groups = usePolling<GroupAnalytics[]>(() => api.get("/api/analytics/groups"), 15000);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Analytics</h1>
          <p className="text-sm text-slate-400">Delivery performance across accounts and groups</p>
        </div>
        <div className="flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-800">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              onClick={() => setPeriod(p)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${period.key === p.key ? "bg-brand-600 text-white" : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"}`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {overview.data && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat label="Total sent" value={fmtNumber(overview.data.messages_sent)} tone="brand" />
          <Stat label="Total failed" value={fmtNumber(overview.data.messages_failed)} tone="danger" />
          <Stat label="Pending" value={fmtNumber(overview.data.messages_pending)} />
          <Stat
            label="Success rate"
            value={`${
              overview.data.messages_sent + overview.data.messages_failed > 0
                ? Math.round((overview.data.messages_sent / (overview.data.messages_sent + overview.data.messages_failed)) * 100)
                : 100
            }%`}
            tone="success"
          />
        </div>
      )}

      <Card>
        <h2 className="mb-4 text-sm font-semibold">Delivery over time</h2>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series.data || []} margin={{ left: -20, right: 8, top: 4 }}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-slate-100 dark:stroke-slate-800" vertical={false} />
              <XAxis dataKey="bucket" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
              <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="sent" fill="#3366ff" radius={[4, 4, 0, 0]} name="Sent" />
              <Bar dataKey="failed" fill="#f43f5e" radius={[4, 4, 0, 0]} name="Failed" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <h2 className="mb-4 text-sm font-semibold">Per-account performance</h2>
          {!accounts.data ? (
            <div className="flex h-24 items-center justify-center text-brand-600"><Spinner /></div>
          ) : accounts.data.length === 0 ? (
            <Empty text="No data" />
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-slate-400">
                <tr><th className="py-2">Account</th><th>Sent</th><th>Failed</th><th>Pending</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {accounts.data.map((a) => (
                  <tr key={a.account_id}>
                    <td className="py-2 font-medium">{a.name}</td>
                    <td className="text-emerald-500">{a.sent}</td>
                    <td className="text-rose-500">{a.failed}</td>
                    <td className="text-slate-400">{a.pending}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card>
          <h2 className="mb-4 text-sm font-semibold">Per-group delivery</h2>
          {!groups.data ? (
            <div className="flex h-24 items-center justify-center text-brand-600"><Spinner /></div>
          ) : groups.data.length === 0 ? (
            <Empty text="No data" />
          ) : (
            <div className="max-h-80 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-white text-left text-xs uppercase text-slate-400 dark:bg-slate-900">
                  <tr><th className="py-2">Group</th><th>Status</th><th>Sent</th><th>Failed</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {groups.data.map((g) => (
                    <tr key={g.group_id}>
                      <td className="max-w-[200px] truncate py-2">{g.title || g.link}</td>
                      <td><MembershipBadge value={g.membership} /></td>
                      <td className="text-emerald-500">{g.sent}</td>
                      <td className="text-rose-500">{g.failed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
