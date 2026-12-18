import { NextResponse } from "next/server";
import { getAuthenticatedUserContext } from "@/lib/auth/require-permission";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
import { canViewWebsiteEnquiries, websiteEnquiryBranchScope } from "@/lib/website-enquiries/access";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

export async function GET() {
  try {
    const auth = await getAuthenticatedUserContext();
    if (!auth?.companyId) return NextResponse.json({ error: "Unauthorised" }, { status: 401, headers });
    if (!canViewWebsiteEnquiries(auth)) return NextResponse.json({ error: "Forbidden" }, { status: 403, headers });
    const branches = websiteEnquiryBranchScope(auth);
    const scope = { companyId: auth.companyId, branchId: auth.activeBranchId ?? null };
    if (branches !== null && !branches.length) return NextResponse.json({ ...scope, newCount: 0 }, { headers });
    let query = createSupabaseAdmin().from("website_enquiries")
      .select("id", { count: "exact", head: true }).eq("company_id", auth.companyId).eq("status", "new");
    if (branches !== null) query = query.in("branch_id", branches);
    const { count, error } = await query;
    if (error || count === null) return NextResponse.json({ error: "Enquiry count unavailable" }, { status: 503, headers });
    return NextResponse.json({ ...scope, newCount: count }, { headers });
  } catch {
    return NextResponse.json({ error: "Enquiry count unavailable" }, { status: 503, headers });
  }
}
