import { useCallback, useState } from "react";

export function useLocalState<T>(key: string, initial: T): [T, (v: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (v: T | ((prev: T) => T)) => {
      setValue((prev) => {
        const next = typeof v === "function" ? (v as (p: T) => T)(prev) : v;
        try {
          localStorage.setItem(key, JSON.stringify(next));
        } catch {
          /* ignore quota */
        }
        return next;
      });
    },
    [key],
  );
  return [value, set];
}

export interface SavedView {
  id: string;
  name: string;
  query: string;
  status: string;
}

export function useSavedViews(key: string, defaults: SavedView[]) {
  const [views, setViews] = useLocalState<SavedView[]>(key, defaults);
  const add = (v: Omit<SavedView, "id">) => setViews((prev) => [...prev, { ...v, id: crypto.randomUUID().slice(0, 8) }]);
  const remove = (id: string) => setViews((prev) => prev.filter((v) => v.id !== id));
  return { views, add, remove };
}
