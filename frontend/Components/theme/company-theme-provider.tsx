"use client";

import { useEffect } from "react";
import { applyCompanyTheme, DEFAULT_COMPANY_THEME, resetCompanyTheme, type CompanyTheme } from "@/lib/company-theme";
import { normaliseWorkspacePreset, WORKSPACE_PRESETS, WORKSPACE_THEME_EVENT } from "@/lib/workspace-presets";
import { useTheme } from "./theme-provider";

type ThemeResponse = { companyId?: string; theme?: CompanyTheme; preset?: unknown };

export default function CompanyThemeProvider({ companyId }: { companyId: string | null }) {
  const { setWorkspaceMode } = useTheme();

  useEffect(() => {
    let active = true;
    let controller: AbortController | undefined;

    resetCompanyTheme();
    setWorkspaceMode(null);

    async function loadTheme() {
      if (!companyId) return;
      controller?.abort();
      const current = new AbortController();
      controller = current;
      try {
        const response = await fetch("/api/theme/current", {
          cache: "no-store", credentials: "same-origin", signal: current.signal,
        });
        if (!response.ok) throw new Error("Unable to load workspace theme");
        const payload = (await response.json()) as ThemeResponse;
        if (!active || current.signal.aborted || payload.companyId !== companyId) return;
        const preset = normaliseWorkspacePreset(payload.preset);
        applyCompanyTheme(payload.theme ?? DEFAULT_COMPANY_THEME, preset);
        setWorkspaceMode(WORKSPACE_PRESETS[preset].mode);
      } catch {
        if (active && !current.signal.aborted) {
          resetCompanyTheme();
          setWorkspaceMode(null);
        }
      }
    }

    void loadTheme();
    window.addEventListener(WORKSPACE_THEME_EVENT, loadTheme);
    return () => {
      active = false;
      controller?.abort();
      window.removeEventListener(WORKSPACE_THEME_EVENT, loadTheme);
      resetCompanyTheme();
      setWorkspaceMode(null);
    };
  }, [companyId, setWorkspaceMode]);

  return null;
}
