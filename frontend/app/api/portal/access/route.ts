import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserContext } from "@/lib/auth/require-permission";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) => NextResponse.json(data, {status, headers:{"Cache-Control":"no-store"}});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function handle(req: NextRequest, write: boolean) {
 const ctx = await getAuthenticatedUserContext();
 if (!ctx || !ctx.permissions.includes("settings.manage") || !ctx.permissions.includes("customers.edit")) return reply({error:"Administrator access required"},403);
 const customerId = req.nextUrl.searchParams.get("customerId") || "";
 if (!uuid.test(customerId)) return reply({error:"Invalid customer"},400);
 const staff = await createSupabaseServerClient();
 const customer = await staff.from("customers").select("id").eq("id",customerId).eq("company_id",ctx.companyId).maybeSingle();
 if (customer.error || !customer.data) return reply({error:"Customer not available"},404);
 const admin = createSupabaseAdmin();
 if (write) {
  if (req.headers.get("origin") !== req.nextUrl.origin && req.headers.get("origin") !== "https://app.getagricore.com") return reply({error:"Invalid origin"},403);
  const body = await req.json().catch(()=>null);
  if (!body) return reply({error:"Invalid request"},400);
  if (body.action === "company" && typeof body.enabled === "boolean") {
   const result = await admin.from("customer_portal_settings").upsert({company_id:ctx.companyId,enabled:body.enabled});
   if(result.error) return reply({error:"Unable to update portal settings"},500);
  } else if (body.action === "invite") {
   const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
   if(email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({error:"Enter a valid email"},400);
   const existing = await admin.from("customer_portal_members").select("id,user_id,enabled").eq("company_id",ctx.companyId).eq("customer_id",customerId).eq("email",email).maybeSingle();
   if(existing.error) return reply({error:"Unable to check invitation"},500);
   if(existing.data?.user_id && existing.data.enabled) return reply({error:"Contact already has access"},409);
   const values = {enabled:true,user_id:null,invited_by:ctx.userId,invited_at:new Date().toISOString(),expires_at:new Date(Date.now()+7*86400000).toISOString()};
   const result = existing.data ? await admin.from("customer_portal_members").update(values).eq("id",existing.data.id).eq("company_id",ctx.companyId).eq("customer_id",customerId) : await admin.from("customer_portal_members").insert({...values,company_id:ctx.companyId,customer_id:customerId,email});
   if(result.error) return reply({error:"Unable to save invitation"},500);
  } else if(body.action === "revoke" && typeof body.id === "string" && uuid.test(body.id)) {
   const result = await admin.from("customer_portal_members").update({enabled:false}).eq("id",body.id).eq("company_id",ctx.companyId).eq("customer_id",customerId);
   if(result.error) return reply({error:"Unable to revoke access"},500);
  } else return reply({error:"Invalid action"},400);
 }
 const [settings,members] = await Promise.all([
  admin.from("customer_portal_settings").select("enabled").eq("company_id",ctx.companyId).maybeSingle(),
  admin.from("customer_portal_members").select("id,email,user_id,enabled,expires_at").eq("company_id",ctx.companyId).eq("customer_id",customerId).order("invited_at",{ascending:false})
 ]);
 if(settings.error || members.error) return reply({error:"Unable to load portal access"},500);
 return reply({enabled:settings.data?.enabled===true,members:members.data??[]});
}
export async function GET(req:NextRequest){return handle(req,false);}
export async function POST(req:NextRequest){return handle(req,true);}
