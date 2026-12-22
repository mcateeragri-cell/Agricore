import { requireApiModule } from "@/lib/modules/api-access";
import { NextResponse } from "next/server";
import { getAuthenticatedUserContext } from "@/lib/auth/require-permission";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
import { canManageCompany } from "@/lib/platform/core";
import { financeBranchIds } from "@/lib/branches/finance";
import { readAllRows } from "@/lib/stock/read-all";
import { financialYearStart, moneyCents, receivableSummary, summarizeLedger, type JournalSummaryLine } from "@/lib/finance/worklist";
export const dynamic="force-dynamic";
export async function GET(){
 const gate=await requireApiModule("financial_control");if(gate)return gate;
 const auth=await getAuthenticatedUserContext();if(!auth)return NextResponse.json({error:"Authentication required."},{status:401});if(!canManageCompany(auth)&&!auth.permissions.includes("finance.reports"))return NextResponse.json({error:"Finance reporting permission is required."},{status:403});
 if(auth.financeScope==="none"||!auth.accessibleFinanceBranchIds.length)return NextResponse.json({error:"No authorised finance depot."},{status:403});
 try{const admin=createSupabaseAdmin(),ids=financeBranchIds(auth),today=new Date().toISOString().slice(0,10);
 const [profile,settings,inv,credits,lines,issues]=await Promise.all([
  admin.from("finance_profiles").select("base_currency_code,financial_year_start_month,financial_year_start_day").eq("company_id",auth.companyId).maybeSingle(),
  admin.from("company_settings").select("currency_code").eq("company_id",auth.companyId).maybeSingle(),
  readAllRows((f,t)=>admin.from("invoices").select("id,status,total,amount_paid,due_date,issue_date").eq("company_id",auth.companyId).in("branch_id",ids).order("id").range(f,t)),
  readAllRows((f,t)=>admin.from("finance_credit_notes").select("id,total,status,issue_date,currency_code").eq("company_id",auth.companyId).in("branch_id",ids).eq("status","issued").lte("issue_date",today).order("id").range(f,t)),
  readAllRows((f,t)=>admin.from("finance_journal_lines").select("id,debit,credit,finance_accounts!inner(system_key,account_type),finance_journals!inner(journal_date,status,currency_code,exchange_rate)").eq("company_id",auth.companyId).in("finance_journals.branch_id",ids).in("finance_journals.status",["posted","reversed"]).lte("finance_journals.journal_date",today).order("id").range(f,t)),
  auth.financeScope==="company"?admin.from("finance_validation_issues").select("id",{count:"exact",head:true}).eq("company_id",auth.companyId).eq("status","open"):Promise.resolve({count:null,error:null})
 ]);if(profile.error||settings.error||issues.error)throw new Error("Unable to load finance settings or checks.");
 const currency=profile.data?.base_currency_code??null,invoiceCurrency=settings.data?.currency_code??null;
 if(!currency||!invoiceCurrency)return NextResponse.json({error:"Configure finance and regional currency settings before displaying financial totals."},{status:409});
 const start=financialYearStart(today,Number(profile.data?.financial_year_start_month),Number(profile.data?.financial_year_start_day));
 const ledger=summarizeLedger(lines as unknown as JournalSummaryLine[],start,today,currency),receivables=receivableSummary(inv,today);
 const creditAmounts=credits.map(c=>c.currency_code===currency?moneyCents(c.total):null);const creditTotal=creditAmounts.some(v=>v===null)?null:creditAmounts.reduce<number>((sum,v)=>sum+(v??0),0)/100;
 return NextResponse.json({summary:{cashPosition:ledger?.cashPosition??null,revenueYtd:ledger?.revenueYtd??null,expensesYtd:ledger?.expensesYtd??null,profitYtd:ledger?.profitYtd??null,taxLiability:ledger?.taxLiability??null,outstandingInvoices:receivables?.outstandingInvoices??null,overdueReceivables:receivables?.overdueReceivables??null,overdueCount:receivables?.overdueCount??null,creditsIssued:creditTotal,openValidationIssues:issues.count},currency,invoiceCurrency,yearStart:start,asOf:today,scope:auth.activeFinanceBranchId?"Selected finance depot":"Authorised finance depots",ledgerAvailable:ledger!==null}, {headers:{"Cache-Control":"private, no-store"}});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Unable to load finance overview."},{status:500});}
}
