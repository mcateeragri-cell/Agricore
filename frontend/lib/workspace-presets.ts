export const WORKSPACE_PRESETS = {
  custom: { name: "Custom", description: "Your existing company sidebar and device preference", mode: null, background: "#f7fbf9", surface: "#ffffff", sidebar: "#0b4331", sidebarEnd: "#073023", text: "#102019", accent: "#116149", action: "#116149" },
  "industrial-pro": { name: "Industrial Pro", description: "Deep navy, electric blue and crisp instruments", mode: "dark", background: "#0b1220", surface: "#142135", sidebar: "#101b2d", sidebarEnd: "#0b1323", text: "#edf5ff", accent: "#60aaff", action: "#1d5fbe" },
  "classic-light": { name: "Classic Light", description: "White surfaces, slate text and a clean blue accent", mode: "light", background: "#f4f6f9", surface: "#ffffff", sidebar: "#263448", sidebarEnd: "#182437", text: "#172339", accent: "#225db3", action: "#225db3" },
  midnight: { name: "Midnight", description: "A dark violet workspace", mode: "dark", background: "#151022", surface: "#221b34", sidebar: "#1c1530", sidebarEnd: "#100c1d", text: "#f4efff", accent: "#c4a5ff", action: "#6941a5" },
  "field-green": { name: "Field Green", description: "Deep forest, fresh green and warm neutral surfaces", mode: "dark", background: "#0c1b15", surface: "#172b21", sidebar: "#122a1e", sidebarEnd: "#0b1c13", text: "#edf9ef", accent: "#79dcaa", action: "#197247" },
  graphite: { name: "Graphite", description: "Charcoal steel with amber accents", mode: "dark", background: "#151719", surface: "#23272b", sidebar: "#202326", sidebarEnd: "#151719", text: "#f7f4ee", accent: "#f5c167", action: "#915900" },
  executive: { name: "Executive", description: "Navy navigation and bright, refined white panels", mode: "light", background: "#eaf0f7", surface: "#ffffff", sidebar: "#14283e", sidebarEnd: "#0c1c30", text: "#14283e", accent: "#1c6299", action: "#1c6299" },
} as const;

export type WorkspacePreset = keyof typeof WORKSPACE_PRESETS;
export type WorkspaceMode = "light" | "dark" | null;
export function isWorkspacePreset(value: unknown): value is WorkspacePreset {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(WORKSPACE_PRESETS, value);
}
export function normaliseWorkspacePreset(value: unknown): WorkspacePreset {
  return isWorkspacePreset(value) ? value : "custom";
}
export const WORKSPACE_THEME_EVENT = "agricore:workspace-theme-updated";
