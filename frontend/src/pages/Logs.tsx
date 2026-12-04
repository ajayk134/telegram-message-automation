import { useMemo, useRef, useState } from "react";
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp, Download, ScrollText, Search } from "lucide-react";
import { api } from "../api";
import { Badge, Button, Card, CardContent, Input, Select } from "../components/ui/base";
import { Sheet } from "../components/ui/overlay";
import { EmptyState, PageHeader, Spinner } from "../components/ui/nav";
import { usePolling } from "../lib/hooks";
import type { LogEntry } from "../types";
import { downloadCsv, fmtDate, fmtRelative } from "../utils";

const LEVEL_VARIANT: Record<string, "success" | "warning" | "destructive" | "info" | "muted"> = {
  success: "success",
  warning: "warning",
  error: "destructive",
  info: "info",
};

export default function Logs() {
  const [level, setLevel] = useState("");
  const [selected, setSelected] = useState<LogEntry | null>(null);
  const [sorting, setSorting] = useState<SortingState>([{ id: "created_at", desc: true }]);
  const [search, setSearch] = useState("");
  const parentRef = useRef<HTMLDivElement>(null);

  const { data, loading } = usePolling<LogEntry[]>(
    () => api.get(`/api/logs?limit=500${level ? `&level=${level}` : ""}`),
    8000,
    [level],
  );

  const logs = useMemo(() => data ?? [], [data]);

  const columns = useMemo<ColumnDef<LogEntry, any>[]>(
    () => [
      { accessorKey: "created_at", header: "Time", cell: ({ row }) => <span className="text-muted-foreground">{fmtDate(row.original.created_at)}</span> },
      { accessorKey: "level", header: "Level", cell: ({ row }) => <Badge variant={LEVEL_VARIANT[row.original.level] ?? "muted"}>{row.original.level}</Badge> },
      { accessorKey: "event", header: "Event", cell: ({ row }) => <span className="font-mono text-xs text-muted-foreground">{row.original.event}</span> },
      { accessorKey: "message", header: "Message", cell: ({ row }) => <span className="line-clamp-1">{row.original.message}</span> },
    ],
    [],
  );

  const table = useReactTable({
    data: logs,
    columns,
    state: { sorting, globalFilter: search },
    onSortingChange: setSorting,
    onGlobalFilterChange: setSearch,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    globalFilterFn: (row, _id, value) =>
      JSON.stringify(row.original).toLowerCase().includes(String(value).toLowerCase()),
  });

  const rows = table.getRowModel().rows;
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 56,
    overscan: 12,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Activity Logs"
        description="Delivery events, errors and system activity. Secrets are never logged."
        icon={<ScrollText className="h-5 w-5" />}
        actions={
          <Button
            variant="outline"
            onClick={() => downloadCsv("activity-logs.csv", logs as unknown as Record<string, unknown>[])}
            disabled={!logs.length}
          >
            <Download className="h-4 w-4" /> Export
          </Button>
        }
      />

      <Card>
        <CardContent className="space-y-3 pt-5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search logs…" className="pl-9" />
            </div>
            <Select value={level} onChange={(e) => setLevel(e.target.value)} className="w-40">
              <option value="">All levels</option>
              <option value="success">Success</option>
              <option value="info">Info</option>
              <option value="warning">Warning</option>
              <option value="error">Error</option>
            </Select>
            <span className="ml-auto text-xs text-muted-foreground">{rows.length} of {logs.length} entries</span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border">
            <div className="grid min-w-[680px] grid-cols-[170px_110px_190px_minmax(0,1fr)] gap-3 border-b border-border bg-muted/50 px-4 py-2.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {table.getHeaderGroups()[0].headers.map((header) => {
                const sorted = header.column.getIsSorted();
                return (
                  <button
                    key={header.id}
                    onClick={header.column.getToggleSortingHandler()}
                    className="flex items-center gap-1 text-left hover:text-foreground"
                  >
                    {flexRender(header.column.columnDef.header, header.getContext())}
                    {sorted === "asc" ? <ArrowUp className="h-3 w-3" /> : null}
                    {sorted === "desc" ? <ArrowDown className="h-3 w-3" /> : null}
                  </button>
                );
              })}
            </div>

            {loading && logs.length === 0 ? (
              <div className="flex h-40 items-center justify-center text-primary"><Spinner className="h-6 w-6" /></div>
            ) : rows.length === 0 ? (
              <EmptyState icon={<ScrollText className="h-5 w-5" />} title="No activity logs found" description="Try a different filter or run a campaign." />
            ) : (
              <div ref={parentRef} className="h-[560px] overflow-y-auto scrollbar-thin">
                <div className="min-w-[680px]" style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
                  {virtualizer.getVirtualItems().map((virtualRow) => {
                    const row = rows[virtualRow.index];
                    return (
                      <div
                        key={row.id}
                        role="row"
                        onClick={() => setSelected(row.original)}
                        className="absolute left-0 top-0 grid w-full cursor-pointer grid-cols-[170px_110px_190px_minmax(0,1fr)] items-center gap-3 border-b border-border px-4 text-sm transition-colors hover:bg-muted/40"
                        style={{ height: virtualRow.size, transform: `translateY(${virtualRow.start}px)` }}
                      >
                        {row.getVisibleCells().map((cell) => (
                          <div key={cell.id} className="min-w-0">
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          <p className="text-xs text-muted-foreground">Showing the latest 500 entries · virtualized for performance</p>
        </CardContent>
      </Card>

      <Sheet
        open={!!selected}
        onOpenChange={(o) => !o && setSelected(null)}
        title="Log detail"
        description={selected ? fmtRelative(selected.created_at) : undefined}
      >
        {selected && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center gap-2">
              <Badge variant={LEVEL_VARIANT[selected.level] ?? "muted"}>{selected.level}</Badge>
              <span className="font-mono text-xs text-muted-foreground">{selected.event}</span>
            </div>
            <div>
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Message</p>
              <p className="rounded-lg border border-border bg-muted/40 p-3">{selected.message}</p>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div><p className="text-muted-foreground">Time</p><p className="font-medium">{fmtDate(selected.created_at)}</p></div>
              <div><p className="text-muted-foreground">Account</p><p className="font-medium">{selected.account_id ?? "—"}</p></div>
              <div><p className="text-muted-foreground">Campaign</p><p className="font-medium">{selected.campaign_id ?? "—"}</p></div>
              <div><p className="text-muted-foreground">Group</p><p className="font-medium">{selected.group_id ?? "—"}</p></div>
            </div>
            {selected.meta && Object.keys(selected.meta).length > 0 && (
              <div>
                <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Metadata</p>
                <pre className="overflow-x-auto rounded-lg border border-border bg-muted/40 p-3 text-xs">{JSON.stringify(selected.meta, null, 2)}</pre>
              </div>
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
}