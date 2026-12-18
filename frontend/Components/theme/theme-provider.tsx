"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { WorkspaceMode } from "@/lib/workspace-presets";

export type ThemePreference = "light" | "dark" | "system";
type ResolvedTheme = "light" | "dark";
type ThemeContextValue = {
  theme: ThemePreference;
  resolvedTheme: ResolvedTheme;
  workspaceMode: WorkspaceMode;
  setWorkspaceMode: (mode: WorkspaceMode) => void;
  setTheme: (theme: ThemePreference) => void;
  toggleTheme: () => void;
};

const STORAGE_KEY = "agricore-theme";
const ThemeContext = createContext<ThemeContextValue | null>(null);

function applyTheme(resolved: ResolvedTheme) {
  const root = document.documentElement;
  root.classList.toggle("dark", resolved === "dark");
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;
}

export default function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>("system");
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>("light");
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(null);
  const [ready, setReady] = useState(false);
  const resolvedTheme = workspaceMode ?? (theme === "system" ? systemTheme : theme);

  const setTheme = useCallback((nextTheme: ThemePreference) => {
    setThemeState(nextTheme);
    try { localStorage.setItem(STORAGE_KEY, nextTheme); } catch { /* device storage can be unavailable */ }
  }, []);

  const toggleTheme = useCallback(() => {
    if (!workspaceMode) setTheme(resolvedTheme === "dark" ? "light" : "dark");
  }, [workspaceMode, resolvedTheme, setTheme]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === "light" || saved === "dark" || saved === "system") setThemeState(saved);
    } catch { /* use system preference */ }
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemTheme(media.matches ? "dark" : "light");
    update();
    setReady(true);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (ready) applyTheme(resolvedTheme);
  }, [ready, resolvedTheme]);

  const value = useMemo(() => ({
    theme, resolvedTheme, workspaceMode, setWorkspaceMode, setTheme, toggleTheme,
  }), [theme, resolvedTheme, workspaceMode, setWorkspaceMode, setTheme, toggleTheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used inside ThemeProvider.");
  return context;
}
