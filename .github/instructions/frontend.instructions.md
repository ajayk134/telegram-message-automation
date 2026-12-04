# Frontend instructions

React 19 + TypeScript (strict) + Vite 8 + Tailwind CSS v4 + Radix/shadcn-style UI +
TanStack Table/Virtual + Recharts. Source in `frontend/src/`.

## Conventions

- Use the shared API client `src/api.ts` (`api.get/post/patch/del`). It sends the
  session cookie and the `X-CSRF-Token` header automatically — do not call `fetch`
  directly for API work.
- Types live in `src/types.ts`; keep them in sync with backend response schemas.
- Reuse components from `src/components/ui/`:
  - `base.tsx` — `Button`, `Card*`, `Badge`, `Input`, `Textarea`, `Select`,
    `Label`, `Switch`, `Checkbox`, `Separator`, `Progress`, `Alert*`, `Skeleton`.
  - `overlay.tsx` — `Dialog*`, `Sheet`, `DropdownMenu*`, `Popover`, `Tooltip*`,
    `ConfirmDialog`, `Toaster`.
  - `nav.tsx` — `Tabs*`, `PageHeader`, `StatCard`, `NumberTicker`, `EmptyState`,
    `StatusBadge`, `MembershipBadge`, `Spinner`.
  - `data-table.tsx` — `DataTable` (sort/search/pagination/selection/column toggle).
- Styling: Tailwind utilities plus the CSS design tokens in `src/index.css`
  (`--primary`, `--muted`, `--border`, `--radius`, …). Support light **and** dark
  mode via the `.dark` class (toggled in `src/store.tsx`). Use `cn()` from
  `src/lib/utils.ts` to merge classes.
- Large lists: use `DataTable` and, for very large/virtualized data, `useVirtualizer`
  (see `pages/Logs.tsx`).
- Confirm destructive actions with `ConfirmDialog`.
- Live data: use `usePolling(fn, ms, deps?)` from `src/lib/hooks.ts`.
- Formatting: use `fmtDate` / `fmtRelative` / `fmtNextRun` / `downloadCsv` from
  `src/utils.ts`; use `categorizeError` for failure labels.
- Never render secrets. Show only `phone_masked`; never API hashes or sessions.


## Adding a page

1. Create `src/pages/Name.tsx`.
2. Register the route in `src/App.tsx` and (if needed) a nav item in
   `src/components/Layout.tsx`.

## Build

```bash
cd frontend && npm run build   # tsc -b && vite build  → dist/
```
