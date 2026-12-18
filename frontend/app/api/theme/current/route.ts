import { NextResponse } from "next/server";
import { getAuthenticatedUserContext } from "@/lib/auth/require-permission";
import { DEFAULT_COMPANY_THEME } from "@/lib/company-theme";
import { isWorkspacePreset, normaliseWorkspacePreset } from "@/lib/workspace-presets";
import { createSupabaseServerClient } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
const response = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });
const safeColour = (value: unknown, fallback: string) =>
  typeof value === "string" && /^#[0-9A-Fa-f]{6}$/.test(value) ? value.toUpperCase() : fallback;

export async function GET() {
  const context = await getAuthenticatedUserContext();
  if (!context) return response({ error: "Authentication required." }, 401);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("company_settings")
    .select("sidebar_colour,sidebar_colour_secondary,sidebar_text_colour,sidebar_accent_colour,sidebar_style,workspace_preset")
    .eq("company_id", context.companyId).maybeSingle();
  if (error) return response({ error: "Unable to load workspace theme." }, 503);
  return response({
    companyId: context.companyId,
    companyName: context.companyName,
    canManage: context.permissions.includes("settings.manage"),
    hasSettings: Boolean(data),
    preset: normaliseWorkspacePreset(data?.workspace_preset),
    theme: {
      sidebarColour: safeColour(data?.sidebar_colour, DEFAULT_COMPANY_THEME.sidebarColour),
      sidebarColourSecondary: safeColour(data?.sidebar_colour_secondary, DEFAULT_COMPANY_THEME.sidebarColourSecondary),
      sidebarTextColour: safeColour(data?.sidebar_text_colour, DEFAULT_COMPANY_THEME.sidebarTextColour),
      sidebarAccentColour: safeColour(data?.sidebar_accent_colour, DEFAULT_COMPANY_THEME.sidebarAccentColour),
      sidebarStyle: data?.sidebar_style === "solid" ? "solid" : "gradient",
    },
  });
}

export async function PUT(request: Request) {
  const context = await getAuthenticatedUserContext();
  if (!context) return response({ error: "Authentication required." }, 401);
  if (!context.permissions.includes("settings.manage") || (context.mfaRequired && context.assuranceLevel !== "aal2")) {
    return response({ error: "You are not authorised to change the company theme." }, 403);
  }
  if (request.headers.get("origin") !== new URL(request.url).origin ||
      !request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return response({ error: "Invalid request origin or content type." }, 403);
  }
  let body: unknown;
  try { body = await request.json(); } catch { return response({ error: "Invalid JSON." }, 400); }
  if (!body || typeof body !== "object" || !("preset" in body) || !("companyId" in body) ||
      !isWorkspacePreset(body.preset)) return response({ error: "Invalid workspace preset." }, 400);
  if (body.companyId !== context.companyId) return response({ error: "Active company changed. Reload and try again." }, 409);
  const supabase = await createSupabaseServerClient();
  // Only the independent workspace setting is written. No document or sidebar branding is changed.
  const { data, error } = await supabase.from("company_settings")
    .update({ workspace_preset: body.preset })
    .eq("company_id", context.companyId).select("workspace_preset").maybeSingle();
  if (error) return response({ error: "Unable to save workspace theme." }, 503);
  if (!data) return response({ error: "Company settings not found." }, 404);
  return response({ preset: normaliseWorkspacePreset(data.workspace_preset), companyId: context.companyId });
}
