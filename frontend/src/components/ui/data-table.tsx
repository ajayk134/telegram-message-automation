import * as React from "react";
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Columns3, Search, SlidersHorizontal } from "lucide-react";
import { cn } from "../../lib/utils";
import { Button, Checkbox, Input } from "./base";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "./overlay";
import { EmptyState } from "./nav";

export interface DataTableProps<TData> {
  columns: ColumnDef<TData, any>[];
  data: TData[];
  searchPlaceholder?: string;
  hideSearch?: boolean;
  toolbar?: React.ReactNode;
  filters?: React.ReactNode;
  pageSize?: number;
  onRowClick?: (row: TData) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  getRowId?: (row: TData) => string;
  initialSorting?: SortingState;
  className?: string;
  enableSelection?: boolean;
  onSelectionChange?: (rows: TData[]) => void;
  /** Bump this to clear the current selection (e.g. after a bulk action). */
  resetSelectionKey?: number;
  bulkActions?: (rows: TData[]) => React.ReactNode;
  dense?: boolean;
}

export function DataTable<TData>({
  columns,
  data,
  searchPlaceholder = "Search…",
  hideSearch = false,
  toolbar,
  filters,
  pageSize = 10,
  onRowClick,
  emptyTitle = "Nothing here yet",
  emptyDescription,
  emptyAction,
  getRowId,
  initialSorting = [],
  className,
  enableSelection = false,
  onSelectionChange,
  resetSelectionKey = 0,
  bulkActions,
  dense = false,
}: DataTableProps<TData>) {
  const [sorting, setSorting] = React.useState<SortingState>(initialSorting);
  const [globalFilter, setGlobalFilter] = React.useState("");
  const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>({});
  const [rowSelection, setRowSelection] = React.useState<RowSelectionState>({});
  const [pagination, setPagination] = React.useState({ pageIndex: 0, pageSize });

  const allColumns = React.useMemo<ColumnDef<TData, any>[]>(() => {
    if (!enableSelection) return columns;
    const selectColumn: ColumnDef<TData, any> = {
      id: "select",
      header: ({ table }) => (
        <Checkbox
          checked={table.getIsAllPageRowsSelected() ? true : table.getIsSomePageRowsSelected() ? "indeterminate" : false}
          onCheckedChange={(v) => table.toggleAllPageRowsSelected(!!v)}
          aria-label="Select all rows"
        />
      ),
      cell: ({ row }) => (
        <Checkbox checked={row.getIsSelected()} onCheckedChange={(v) => row.toggleSelected(!!v)} onClick={(e) => e.stopPropagation()} aria-label="Select row" />
      ),
      enableSorting: false,
      enableHiding: false,
      size: 32,
    };
    return [selectColumn, ...columns];
  }, [columns, enableSelection]);

  const table = useReactTable({
    data,
    columns: allColumns,
    state: { sorting, globalFilter, columnVisibility, rowSelection, pagination },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    onPaginationChange: setPagination,
    enableRowSelection: enableSelection,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    globalFilterFn: (row, _id, value) => JSON.stringify(row.original).toLowerCase().includes(String(value).toLowerCase()),
    getRowId,
    // Polling refreshes hand us a new `data` array; don't treat that as a
    // navigation event. Page resets on search/sort are handled below.
    autoResetPageIndex: false,
  });

  const selectedRows = table.getSelectedRowModel().rows.map((r) => r.original);
  React.useEffect(() => {
    onSelectionChange?.(selectedRows);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowSelection]);

  // The parent asks for a clean slate after a bulk action; without this the
  // stale selection kept the bulk bar visible and further actions were no-ops.
  React.useEffect(() => {
    setRowSelection({});
  }, [resetSelectionKey]);

  const rows = table.getRowModel().rows;
  const total = table.getFilteredRowModel().rows.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  // Jump back to the first page when the user searches or re-sorts...
  React.useEffect(() => {
    setPagination((p) => (p.pageIndex === 0 ? p : { ...p, pageIndex: 0 }));
  }, [globalFilter, sorting]);

  // ...but keep the current page across background refreshes, and clamp it so
  // a shrinking dataset can never leave the user on an empty page.
  React.useEffect(() => {
    setPagination((p) => (p.pageIndex > pageCount - 1 ? { ...p, pageIndex: pageCount - 1 } : p));
  }, [pageCount]);

  const pad = dense ? "px-3 py-2" : "px-4 py-3";

  return (
    <div className={cn("space-y-3", className)}>
      <div className="flex flex-wrap items-center gap-2">
        {!hideSearch && (
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={globalFilter} onChange={(e) => setGlobalFilter(e.target.value)} placeholder={searchPlaceholder} className="pl-9" aria-label={searchPlaceholder} />
          </div>
        )}
        {filters}
        <div className="ml-auto flex items-center gap-2">
          {toolbar}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                <Columns3 className="h-3.5 w-3.5" /> Columns
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuLabel>Visible columns</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {table.getAllLeafColumns().map((column) => {
                if (!column.getCanHide()) return null;
                return (
                  <DropdownMenuItem key={column.id} className="gap-2" onSelect={(e) => e.preventDefault()}>
                    <Checkbox checked={column.getIsVisible()} onCheckedChange={(v) => column.toggleVisibility(!!v)} aria-label={`Toggle ${column.id}`} />
                    <span className="capitalize">{column.id.replace(/_/g, " ")}</span>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {enableSelection && selectedRows.length > 0 && bulkActions && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/25 bg-primary-soft px-3 py-2 text-[13px]">
          <span className="font-medium text-primary">{selectedRows.length} selected</span>
          <div className="ml-auto flex flex-wrap gap-2">{bulkActions(selectedRows)}</div>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="border-b border-border bg-muted/40 text-left text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  return (
                    <th key={header.id} className={cn("whitespace-nowrap font-medium", pad)}>
                      {header.isPlaceholder ? null : header.column.getCanSort() ? (
                        <button className="inline-flex items-center gap-1 transition-colors hover:text-foreground" onClick={header.column.getToggleSortingHandler()}>
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sorted === "asc" ? <ArrowUp className="h-3 w-3" /> : null}
                          {sorted === "desc" ? <ArrowDown className="h-3 w-3" /> : null}
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1">{flexRender(header.column.columnDef.header, header.getContext())}</span>
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-border/70">
            {rows.map((row) => (
              <tr
                key={row.id}
                onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                className={cn("transition-colors hover:bg-muted/40", onRowClick && "cursor-pointer")}
              >
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className={cn("align-middle", pad)}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <EmptyState icon={<SlidersHorizontal className="h-5 w-5" />} title={emptyTitle} description={emptyDescription} action={emptyAction} />}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted-foreground">
        <span className="tabular">
          {total === 0 ? "0" : `${table.getState().pagination.pageIndex * pageSize + 1}-${Math.min((table.getState().pagination.pageIndex + 1) * pageSize, total)}`} of {total}
        </span>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>
            <ChevronLeft className="h-3.5 w-3.5" /> Prev
          </Button>
          <Button variant="outline" size="sm" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>
            Next <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}