export function fmtDate(value?: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function fmtRelative(value?: string | null): string {
  if (!value) return "—";
  const d = new Date(value).getTime();
  if (isNaN(d)) return "—";
  const diff = d - Date.now();
  const abs = Math.abs(diff);
  const units: [number, string][] = [
    [1000, "s"],
    [60000, "m"],
    [3600000, "h"],
    [86400000, "d"],
  ];
  let unit = "s";
  let divisor = 1000;
  for (const [ms, u] of units) {
    if (abs >= ms) {
      divisor = ms;
      unit = u;
    }
  }
  const value2 = Math.round(diff / divisor);
  return diff >= 0 ? `in ${value2}${unit}` : `${Math.abs(value2)}${unit} ago`;
}

export function fmtNumber(n?: number | null): string {
  if (n === undefined || n === null) return "0";
  return n.toLocaleString();
}

export function fmtNextRun(value?: string | null): string {
  if (!value) return "—";
  const t = new Date(value).getTime();
  if (isNaN(t)) return "—";
  if (t <= Date.now()) return "Due now";
  return fmtRelative(value);
}

export function downloadCsv(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const headers = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  const escape = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [headers.join(","), ...rows.map((r) => headers.map((h) => escape(r[h])).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function categorizeError(error?: string | null): { label: string; tone: "warning" | "destructive" | "muted" } {
  if (!error) return { label: "—", tone: "muted" };
  const e = error.toLowerCase();
  if (e.includes("flood") || e.includes("wait")) return { label: "Rate limited", tone: "warning" };
  if (e.includes("member")) return { label: "Not a member", tone: "warning" };
  if (e.includes("api") || e.includes("auth") || e.includes("session")) return { label: "Auth / API", tone: "destructive" };
  if (e.includes("timeout") || e.includes("network") || e.includes("connect")) return { label: "Network", tone: "warning" };
  if (e.includes("missing") || e.includes("not found")) return { label: "Data", tone: "muted" };
  return { label: "Other", tone: "destructive" };
}