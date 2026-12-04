import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { api, setCsrf } from "./api";
import type { Admin } from "./types";

type ToastKind = "success" | "error" | "info";

interface AppState {
  admin: Admin | null;
  loading: boolean;
  theme: "light" | "dark";
  toggleTheme: () => void;
  setTheme: (t: "light" | "dark") => void;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  notify: (kind: ToastKind, text: string) => void;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [admin, setAdmin] = useState<Admin | null>(null);
  const [loading, setLoading] = useState(true);
  const [theme, setThemeState] = useState<"light" | "dark">(() => {
    const stored = localStorage.getItem("theme") as "light" | "dark" | null;
    if (stored) return stored;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.style.colorScheme = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);

  const notify = useCallback((kind: ToastKind, text: string) => {
    if (kind === "success") toast.success(text);
    else if (kind === "error") toast.error(text);
    else toast.message(text);
  }, []);

  useEffect(() => {
    api
      .get<{ admin: Admin; csrf_token: string }>("/api/auth/me")
      .then((res) => {
        setAdmin(res.admin);
        setCsrf(res.csrf_token);
      })
      .catch(() => setAdmin(null))
      .finally(() => setLoading(false));

    const onUnauthorized = () => setAdmin(null);
    window.addEventListener("tgc:unauthorized", onUnauthorized);
    return () => window.removeEventListener("tgc:unauthorized", onUnauthorized);
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const res = await api.post<{ admin: Admin; csrf_token: string }>("/api/auth/login", { username, password });
    setCsrf(res.csrf_token);
    setAdmin(res.admin);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post("/api/auth/logout");
    } finally {
      sessionStorage.removeItem("csrf");
      setAdmin(null);
    }
  }, []);

  const toggleTheme = useCallback(() => setThemeState((t) => (t === "dark" ? "light" : "dark")), []);
  const setTheme = useCallback((t: "light" | "dark") => setThemeState(t), []);

  const value = useMemo(
    () => ({ admin, loading, theme, toggleTheme, setTheme, login, logout, notify }),
    [admin, loading, theme, toggleTheme, setTheme, login, logout, notify],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}