# Frontend instructions

React 18 + TypeScript (strict) + Vite + Tailwind CSS + Recharts. Source in `frontend/src/`.

## Conventions

- Use the shared API client `src/api.ts` (`api.get/post/patch/del`). It sends the
  session cookie and the `X-CSRF-Token` header automatically — do not call `fetch`
  directly for API work.
- Types live in `src/types.ts`; keep them in sync with backend response schemas.
- Reuse components from `src/components/ui.tsx` (`Card`, `Button`, `Badge`,
  `MembershipBadge`, `Modal`, `ConfirmDialog`, `Field`, `Toggle`, `Stat`,
  `Spinner`, `Empty`, `Toasts`, `usePolling`).
- Styling: Tailwind utilities + the `card`/`input`/`btn-*` component classes.
  Support light **and** dark mode using `dark:` variants.
- Confirm destructive actions with `ConfirmDialog`.
- Live data: use `usePolling(fn, ms)` instead of manual intervals.
- Never render secrets. Show only `phone_masked`; never API hashes or sessions.

## Adding a page

1. Create `src/pages/Name.tsx`.
2. Register the route in `src/App.tsx` and (if needed) a nav item in
   `src/components/Layout.tsx`.

## Build

```bash
cd frontend && npm run build   # tsc -b && vite build  → dist/
```
