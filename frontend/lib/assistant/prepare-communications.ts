import "server-only";
import type { AuthenticatedUserContext } from "@/lib/auth/require-permission";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { loadEffectiveFeatures } from "@/lib/platform/effective-features";
import { officeBranchIds } from "@/lib/service/office-review";
import { readAllRows } from "@/lib/stock/read-all";
import { blockedCommunication, companyCalendarDay, communicationKey, resolveCommunications, type CommunicationKind, type CommunicationRequest, type CommunicationResult } from "./office-work";

const specs={
 invoice:{table:"invoices",feature:"invoices",columns:"id,invoice_number,customer_name,status,total,amount_paid,due_date"},
 quote:{table:"quotes",feature:"quotes",columns:"id,quote_number,title,status,expiry_date"},
 purchase:{table:"purchase_orders",feature:"stock",columns:"id,order_number,supplier_name,status,expected_date"}
} as const;

// Called only after the Assistant's existing company-wide admin, feature, MFA
// and exact-scope checks. The records themselves must be signed-in-visible.
export async function prepareCommunications(auth:AuthenticatedUserContext,requests:readonly CommunicationRequest[]){
 const asOf=new Date().toISOString(),admin=createSupabaseAdmin(),db=await createSupabaseServerClient();
 const [features,settings]=await Promise.all([
  loadEffectiveFeatures(admin,auth.companyId),
  admin.from("company_settings").select("timezone,currency_code").eq("company_id",auth.companyId).maybeSingle()
 ]);
 if(settings.error||!settings.data)return {asOf,results:requests.map(r=>blockedCommunication(r,"Company settings could not be verified."))};
 const today=companyCalendarDay(new Date(asOf),settings.data.timezone),currency=String(settings.data.currency_code??"");
 const ops=officeBranchIds(auth.activeBranchId,auth.accessibleOperationalBranchIds),fin=officeBranchIds(auth.activeFinanceBranchId,auth.accessibleFinanceBranchIds);
 const results=await Promise.all((["invoice","quote","purchase"] as const).map(async(kind:CommunicationKind):Promise<CommunicationResult[]>=>{
  const selected=requests.filter(r=>r.kind===kind);
  if(!selected.length)return [];
  const spec=specs[kind],branches=kind==="invoice"?fin:ops,ids=selected.map(r=>r.id);
  if(!features.enabledFeatures.includes(spec.feature)||!branches.length)return selected.map(r=>blockedCommunication(r,"This module or an authorised depot is unavailable."));
  try{
   const rows=await db.from(spec.table).select(spec.columns).eq("company_id",auth.companyId).in("branch_id",branches).in("id",ids);
   if(rows.error)return selected.map(r=>blockedCommunication(r,"Unable to verify the selected records."));
   let credits:ReadonlySet<string>|null=null;
   if(kind==="invoice"){
    try{
     // No credit-note values or records from another company are exposed.
     const [visible,actual]=await Promise.all([
      readAllRows((from,to)=>admin.from("finance_credit_notes").select("id,invoice_id").eq("company_id",auth.companyId).eq("status","issued").in("invoice_id",ids).order("id").range(from,to)),
      admin.from("finance_credit_notes").select("id",{head:true,count:"exact"}).eq("company_id",auth.companyId).eq("status","issued").in("invoice_id",ids)
     ]);
     if(!actual.error&&actual.count===visible.length&&new Set(visible.map(r=>r.id)).size===visible.length&&visible.every(r=>ids.includes(String(r.invoice_id))))credits=new Set(visible.map(r=>String(r.invoice_id)));
    }catch{/* Leave invoice drafts blocked if credit-note retrieval is incomplete. */}
   }
   return resolveCommunications(selected,(rows.data??[]) as unknown as Record<string,unknown>[],auth.companyName,currency,today,credits);
  }catch{return selected.map(r=>blockedCommunication(r,"Unable to recheck the record."));}
 }));
 const byKey=new Map(results.flat().map(r=>[communicationKey(r),r]));
 return {asOf,results:requests.map(r=>byKey.get(communicationKey(r))??blockedCommunication(r))};
}
