import { NextRequest, NextResponse } from "next/server";
import { requireApiModule } from "@/lib/modules/api-access";
import { getAuthenticatedUserContext } from "@/lib/auth/require-permission";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
import { canManageCompanyBank } from "@/lib/finance/bank-access";
import { receiptCandidate, moneyCents } from "@/lib/finance/worklist";
export const dynamic="force-dynamic";
const reply=(data:object,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
// Read-only review of selected imported transactions. Confirmation is still the
// existing single-receipt RPC with its own locking and revalidation.
export async function POST(req:NextRequest){
 const gate=await requireApiModule("financial_control");if(gate)return gate;const auth=await getAuthenticatedUserContext();if(!auth||!canManageCompanyBank(auth))return reply({error:"Company-wide finance management is required."},403);
 if(req.headers.get("origin")!==req.nextUrl.origin)return reply({error:"Invalid origin."},403);
 const body=await req.json().catch(()=>null);const validId=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
 if(!body||!validId(body.bankId)||!Array.isArray(body.ids)||body.ids.length>50||!body.ids.every(validId))return reply({error:"Select a bank account and up to 50 transactions."},400);
 const ids=[...new Set<string>(body.ids)];if(!ids.length)return reply({candidates:[],scanned:0});
 const db=createSupabaseAdmin(),company=auth.companyId;
 const [bank,profile,settings,tx]=await Promise.all([
  db.from("finance_bank_accounts").select("currency_code,finance_account_id").eq("company_id",company).eq("id",body.bankId).eq("active",true).maybeSingle(),
  db.from("finance_profiles").select("base_currency_code").eq("company_id",company).maybeSingle(),
  db.from("company_settings").select("currency_code").eq("company_id",company).maybeSingle(),
  db.from("finance_bank_transactions").select("id,reference,amount,reconciliation_status").eq("company_id",company).eq("bank_account_id",body.bankId).in("id",ids)
 ]);
 if(bank.error||profile.error||settings.error||tx.error)return reply({error:"Unable to scan receipt candidates."},500);
 if(!bank.data||bank.data.currency_code!==profile.data?.base_currency_code||bank.data.currency_code!==settings.data?.currency_code)return reply({error:"Bank account and finance currencies must match for invoice receipt review."},409);
 const ledger=await db.from("finance_accounts").select("id").eq("company_id",company).eq("id",bank.data.finance_account_id).eq("active",true).eq("system_key","bank").maybeSingle();if(ledger.error||!ledger.data)return reply({error:"Invoice receipt allocation requires the default bank ledger."},409);
 const rows=tx.data??[];const refs=[...new Set(rows.map(t=>t.reference?.trim()).filter((r):r is string=>Boolean(r)))];if(!refs.length)return reply({candidates:[],scanned:rows.length});
 const q=await db.from("invoices").select("id,invoice_number,total,amount_paid,status,revolut_order_id",{count:"exact"}).eq("company_id",company).in("invoice_number",refs);
 if(q.error||q.count===null||q.count>(q.data?.length??0))return reply({error:"Invoice references could not be verified within the retrieval limit."},409);
 const initial=rows.map(t=>receiptCandidate(t,q.data??[])).filter((v):v is NonNullable<typeof v>=>v!==null);if(!initial.length)return reply({candidates:[],scanned:rows.length});
 const invoiceIds=[...new Set(initial.map(c=>c.invoice_id))];
 const [credit,previous,matches]=await Promise.all([
  db.from("finance_credit_notes").select("invoice_id",{count:"exact"}).eq("company_id",company).eq("status","issued").in("invoice_id",invoiceIds),
  db.from("finance_bank_invoice_receipts").select("invoice_id,amount",{count:"exact"}).eq("company_id",company).in("invoice_id",invoiceIds),
  db.from("finance_bank_reconciliation_matches").select("bank_transaction_id",{count:"exact"}).eq("company_id",company).in("bank_transaction_id",ids)
 ]);if([credit,previous,matches].some(r=>r.error||r.count===null||r.count>(r.data?.length??0)))return reply({error:"Existing payments or credits could not be verified."},409);
 const seen=new Set<string>();const candidates=initial.filter(c=>{if(seen.has(c.invoice_id)||credit.data?.some(r=>r.invoice_id===c.invoice_id)||matches.data?.some(r=>r.bank_transaction_id===c.id))return false;const paid=(previous.data??[]).filter(r=>r.invoice_id===c.invoice_id).map(r=>moneyCents(r.amount));if(paid.some(v=>v===null)||paid.reduce<number>((sum,v)=>sum+(v??0),0)!==moneyCents(c.paid))return false;seen.add(c.invoice_id);return true;});
 return reply({candidates,scanned:rows.length});
}
