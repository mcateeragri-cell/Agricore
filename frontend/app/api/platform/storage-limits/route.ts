import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserContext } from "@/lib/auth/require-permission";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function authorise() {
  const user = await getAuthenticatedUserContext();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  if (user.platformRole !== "super_admin" && user.platformRole !== "platform_admin")
    return NextResponse.json({ error: "Platform administrator required." }, { status: 403 });
  return null;
}

export async function GET() {
  const denied = await authorise();
  if (denied) return denied;
  const admin = createSupabaseAdmin();
  const [plans, overrides] = await Promise.all([
    admin.from("subscription_plans").select("id,slug,name,max_storage_gb,max_users").in("slug", ["starter", "professional", "enterprise"]),
    admin.from("company_storage_overrides").select("company_id,storage_limit_gb,updated_at"),
  ]);
  if (plans.error || overrides.error) return NextResponse.json({ error: plans.error?.message ?? overrides.error?.message }, { status: 500 });
  return NextResponse.json({ plans: plans.data ?? [], overrides: overrides.data ?? [] });
}

export async function PATCH(request: NextRequest) {
  const denied = await authorise();
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  const storageGb = body?.storageGb;
  if (!Number.isSafeInteger(storageGb) || storageGb < 1 || storageGb > 1000000)
    return NextResponse.json({ error: "storageGb must be an integer between 1 and 1000000." }, { status: 400 });
  const admin = createSupabaseAdmin();
  if (body?.scope === "plan" && ["starter", "professional", "enterprise"].includes(body?.planSlug)) {
    const { data, error } = await admin.from("subscription_plans").update({ max_storage_gb: storageGb, updated_at: new Date().toISOString() }).eq("slug", body.planSlug).select("slug,max_storage_gb").single();
    return error ? NextResponse.json({ error: error.message }, { status: 500 }) : NextResponse.json({ plan: data });
  }
  if (body?.scope === "company" && typeof body?.companyId === "string" && /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(body.companyId)) {
    const { data: company, error: companyError } = await admin.from("companies").select("id").eq("id", body.companyId).maybeSingle();
    if (companyError) return NextResponse.json({ error: companyError.message }, { status: 500 });
    if (!company) return NextResponse.json({ error: "Company not found." }, { status: 404 });
    const { error } = await admin.from("company_storage_overrides").upsert({ company_id: body.companyId, storage_limit_gb: storageGb, updated_at: new Date().toISOString() }, { onConflict: "company_id" });
    return error ? NextResponse.json({ error: error.message }, { status: 500 }) : NextResponse.json({ companyId: body.companyId, storageGb });
  }
  return NextResponse.json({ error: "Provide scope=plan with planSlug, or scope=company with companyId." }, { status: 400 });
}

export async function DELETE(request: NextRequest) {
  const denied = await authorise();
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  if (typeof body?.companyId !== "string") return NextResponse.json({ error: "companyId required." }, { status: 400 });
  const admin = createSupabaseAdmin();
  const { error } = await admin.from("company_storage_overrides").delete().eq("company_id", body.companyId);
  return error ? NextResponse.json({ error: error.message }, { status: 500 }) : NextResponse.json({ removed: true });
}
