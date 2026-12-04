import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, setCsrf } from "./api";
import type { Admin } from "./types";

interface Toast {
  id: number;
  kind: "success" | "error" | "info";
  text: string;
}

interface AppState {
  admin: Admin | null;
  loading: boolean;
  theme: "light" | "dark";
  toggleTheme: () => void;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  notify: (kind: Toast["kind"], text: string) => void;
  toasts: Toast[];
  dismiss: (id: number) => void;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [admin, setAdmin] = useState<Admin | null>(null);
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [theme, setTheme] = useState<"light" | "dark">(
    (localStorage.getItem("theme") as "light" | "dark") || "light",
  );

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("theme", theme);
  }, [theme]);

  const notify = useCallback((kind: Toast["kind"], text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  useEffect(() => {
    api
      .get<{ admin: Admin; csrf_token: string }>("/api/auth/me")
      .then((res) => {
        setAdmin(res.admin);
        setCsrf(res.csrf_token);
      })
      .catch(() => setAdmin(null))
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(
    async (username: string, password: string) => {
      const res = await api.post<{ admin: Admin; csrf_token: string }>("/api/auth/login", {
        username,
        password,
      });
      setCsrf(res.csrf_token);
      setAdmin(res.admin);
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      await api.post("/api/auth/logout");
    } finally {
      sessionStorage.removeItem("csrf");
      setAdmin(null);
    }
  }, []);

  const toggleTheme = useCallback(() => setTheme((t) => (t === "dark" ? "light" : "dark")), []);

  const value = useMemo(
    () => ({ admin, loading, theme, toggleTheme, login, logout, notify, toasts, dismiss }),
    [admin, loading, theme, toggleTheme, login, logout, notify, toasts, dismiss],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
