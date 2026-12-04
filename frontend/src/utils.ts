export function fmtDate(value?: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleString();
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

export function classNames(...items: (string | false | null | undefined)[]): string {
  return items.filter(Boolean).join(" ");
}
