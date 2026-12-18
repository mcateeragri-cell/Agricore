"use client";

import { useEffect, useState } from "react";
import { WORKSPACE_PRESETS, WORKSPACE_THEME_EVENT, normaliseWorkspacePreset, type WorkspacePreset } from "@/lib/workspace-presets";
import type { CompanyTheme } from "@/lib/company-theme";

type ThemeData = {
  companyId: string;
  companyName: string;
  canManage: boolean;
  hasSettings: boolean;
  preset: WorkspacePreset;
  theme?: CompanyTheme;
};

function Preview({ preset, theme }: { preset: WorkspacePreset; theme?: CompanyTheme }) {
  const p = WORKSPACE_PRESETS[preset];
  const sidebar = preset === "custom" && theme ? theme.sidebarColour : p.sidebar;
  const sidebarEnd = preset === "custom" && theme ? (theme.sidebarStyle === "solid" ? sidebar : theme.sidebarColourSecondary) : p.sidebarEnd;
  const accent = preset === "custom" && theme ? theme.sidebarAccentColour : p.accent;
  return (
    <div aria-hidden="true" className="flex h-28 w-full overflow-hidden rounded-lg border" style={{ background: p.background, color: p.text, borderColor: "color-mix(in srgb, " + p.text + " 20%, transparent)" }}>
      <div className="w-[29%] shrink-0 space-y-2 px-2 py-3" style={{ background: "linear-gradient(180deg," + sidebar + "," + sidebarEnd + ")" }}>
        <div className="h-2 w-3/4 rounded" style={{ background: preset === "custom" && theme ? theme.sidebarTextColour : "#eef5ff" }} />
        <div className="h-3 rounded" style={{ background: accent, opacity: 0.85 }} />
        {[1, 2, 3].map(n => <div key={n} className="h-1.5 w-4/5 rounded bg-white/30" />)}
      </div>
      <div className="min-w-0 flex-1 p-2.5">
        <div className="mb-2 h-2 w-1/2 rounded" style={{ background: p.text }} />
        <div className="grid grid-cols-3 gap-1">
          {[1, 2, 3].map(n => <div key={n} className="h-7 rounded p-1.5" style={{ background: p.surface, border: "1px solid " + p.text + "20" }}>
            <div className="h-1.5 w-3/4 rounded" style={{ background: p.accent }} />
            <div className="mt-1 h-1 w-1/2 rounded" style={{ background: p.text, opacity: .45 }} />
          </div>)}
        </div>
        <div className="mt-1.5 flex h-9 items-end gap-1 rounded px-2 py-1" style={{ background: p.surface }}>
          {[35, 58, 45, 72, 55, 90, 68, 96].map((h, i) => <span key={i} className="flex-1 rounded-sm" style={{ height: h + "%", background: p.accent, opacity: .65 + i * .04 }} />)}
        </div>
      </div>
    </div>
  );
}

export default function WorkspacePresetPicker() {
  const [data, setData] = useState<ThemeData | null>(null);
  const [selected, setSelected] = useState<WorkspacePreset>("custom");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const res = await fetch("/api/theme/current", { cache: "no-store", credentials: "same-origin", signal: controller.signal });
        if (!res.ok) throw new Error("Workspace themes are unavailable. Check the database migration.");
        const result = await res.json() as ThemeData;
        if (controller.signal.aborted) return;
        const preset = normaliseWorkspacePreset(result.preset);
        setData({ ...result, preset });
        setSelected(preset);
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(true);
          setMessage(err instanceof Error ? err.message : "Unable to load workspace themes.");
        }
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  async function save() {
    if (!data || !data.canManage || !data.hasSettings || busy || selected === data.preset) return;
    setBusy(true);
    setMessage("");
    setError(false);
    try {
      const res = await fetch("/api/theme/current", {
        method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preset: selected, companyId: data.companyId }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Unable to save theme.");
      if (result.companyId !== data.companyId || result.preset !== selected) throw new Error("Company changed. Reload to confirm the saved theme.");
      setData({ ...data, preset: selected });
      window.dispatchEvent(new Event(WORKSPACE_THEME_EVENT));
      setMessage("Workspace theme saved.");
    } catch (err) {
      setError(true);
      setMessage(err instanceof Error ? err.message : "Unable to save theme.");
    } finally { setBusy(false); }
  }

  return (
    <div className="mt-5 space-y-4 border-b pb-6" style={{ borderColor: "var(--border)" }}>
      <div>
        <h3 className="text-base font-bold">Workspace presets</h3>
        <p className="mt-1 text-sm text-slate-600">Select a full workspace palette for {data?.companyName || "this company"}. Invoices, quotes, PDF documents, emails and customer branding remain unchanged.</p>
      </div>
      {!data && !message && <p className="text-sm text-slate-600">Loading presets...</p>}
      {data && <>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {(Object.keys(WORKSPACE_PRESETS) as WorkspacePreset[]).map(id => {
            const preset = WORKSPACE_PRESETS[id];
            return <button key={id} type="button" aria-pressed={selected === id} disabled={busy || !data.canManage || !data.hasSettings}
              onClick={() => { setSelected(id); setMessage(""); setError(false); }}
              className="flex flex-col gap-2 rounded-xl border p-3 text-left transition disabled:cursor-not-allowed"
              style={{ background: "var(--surface-raised)", color: "var(--text-primary)", borderColor: selected === id ? "var(--focus-ring)" : "var(--border)", boxShadow: selected === id ? "0 0 0 2px var(--focus-ring)" : undefined }}>
              <Preview preset={id} theme={data.theme} />
              <span className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold">
                {preset.name}
                {data.preset === id && <span className="text-xs font-medium" style={{ color: "var(--brand)" }}>Current</span>}
              </span>
              <span className="text-xs leading-5" style={{ color: "var(--text-muted)" }}>{preset.description}</span>
            </button>;
          })}
        </div>
        {!data.hasSettings && <p className="text-sm">Create company settings before choosing a preset.</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={busy || !data.canManage || !data.hasSettings || selected === data.preset} onClick={() => void save()}
            className="rounded-lg px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50" style={{ background: WORKSPACE_PRESETS[selected].action }}>
            {busy ? "Saving..." : "Apply workspace theme"}
          </button>
          <span className="text-sm text-slate-600">Applies to all users in this company. Custom follows each device's light/dark setting.</span>
        </div>
      </>}
      {message && <p role={error ? "alert" : "status"} className="text-sm font-medium" style={{ color: error ? "var(--danger)" : "var(--success)" }}>{message}</p>}
    </div>
  );
}
