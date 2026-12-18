import { WORKSPACE_PRESETS, type WorkspacePreset } from "./workspace-presets";

export type CompanyTheme = {
  sidebarColour: string;
  sidebarColourSecondary: string;
  sidebarTextColour: string;
  sidebarAccentColour: string;
  sidebarStyle: "solid" | "gradient";
};

export const DEFAULT_COMPANY_THEME: CompanyTheme = {
  sidebarColour: "#0B4331",
  sidebarColourSecondary: "#073023",
  sidebarTextColour: "#F4FFF9",
  sidebarAccentColour: "#6EE7B7",
  sidebarStyle: "gradient",
};

export function applyCompanyTheme(theme: CompanyTheme, preset: WorkspacePreset = "custom") {
  if (typeof document === "undefined") return;

  const root = document.documentElement;
  root.dataset.workspacePreset = preset;
  if (preset !== "custom") {
    const palette = WORKSPACE_PRESETS[preset];
    theme = {
      sidebarColour: palette.sidebar,
      sidebarColourSecondary: palette.sidebarEnd,
      sidebarTextColour: "#F4F8FF",
      sidebarAccentColour: palette.mode === "light" ? "#93C5FD" : palette.accent,
      sidebarStyle: "gradient",
    };
  }
  const secondary =
    theme.sidebarStyle === "solid"
      ? theme.sidebarColour
      : theme.sidebarColourSecondary;

  root.style.setProperty("--sidebar", theme.sidebarColour);
  root.style.setProperty("--sidebar-strong", secondary);
  root.style.setProperty("--sidebar-text", theme.sidebarTextColour);
  root.style.setProperty(
    "--sidebar-muted",
    `color-mix(in srgb, ${theme.sidebarTextColour} 78%, transparent)`,
  );
  root.style.setProperty("--sidebar-accent", theme.sidebarAccentColour);
  root.style.setProperty(
    "--sidebar-active",
    `color-mix(in srgb, ${theme.sidebarAccentColour} 20%, transparent)`,
  );
  root.style.setProperty(
    "--sidebar-active-border",
    `color-mix(in srgb, ${theme.sidebarAccentColour} 38%, transparent)`,
  );
}

export function resetCompanyTheme() {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  delete root.dataset.workspacePreset;
  for (const key of ["--sidebar", "--sidebar-strong", "--sidebar-text", "--sidebar-muted", "--sidebar-accent", "--sidebar-active", "--sidebar-active-border"]) {
    root.style.removeProperty(key);
  }
}
