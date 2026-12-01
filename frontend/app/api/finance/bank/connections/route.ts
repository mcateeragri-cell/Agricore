import { NextRequest, NextResponse } from "next/server";
import { requireApiModule } from "@/lib/modules/api-access";
import { getAuthenticatedUserContext } from "@/lib/auth/require-permission";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
import { canManageCompany } from "@/lib/platform/core";
export const dynamic = "force-dynamic";
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:NextRequest){
 const gate=await requireApiModule("financial_control");if(gate)return gate;
 const auth=await getAuthenticatedUserContext();if(!auth)return reply({error:"Authentication required"},401);
 if(!canManageCompany(auth)&&!auth.permissions.includes("finance.manage"))return reply({error:"Finance management required"},403);
 if(req.headers.get("origin")!==req.nextUrl.origin)return reply({error:"Invalid origin"},403);
 const b=await req.json().catch(()=>null);if(!b||typeof b.bank_account_id!=="string"||! /^[0-9a-f-]{36}$/i.test(b.bank_account_id))return reply({error:"Select a bank account"},400);
 const admin=createSupabaseAdmin();
 const a=await admin.from("finance_bank_accounts").select("id").eq("company_id",auth.companyId).eq("id",b.bank_account_id).eq("active",true).maybeSingle();
 if(a.error||!a.data)return reply({error:"Bank account unavailable"},404);
 const q=admin.from("finance_bank_connection_preferences");
 if(b.action==="view"){
 const r=await q.select("provider,updated_at").eq("company_id",auth.companyId).eq("bank_account_id",a.data.id).maybeSingle();
 return r.error?reply({error:"Unable to load preference"},500):reply({preference:r.data});
 }
 if(b.action!=="save"||!["manual","revolut","open_banking"].includes(b.provider))return reply({error:"Invalid connection preference"},400);
 const r=await q.upsert({company_id:auth.companyId,bank_account_id:a.data.id,provider:b.provider,updated_by:auth.userId,updated_at:new Date().toISOString()},{onConflict:"company_id,bank_account_id"});
 return r.error?reply({error:"Unable to save preference"},500):reply({saved:true});
}
