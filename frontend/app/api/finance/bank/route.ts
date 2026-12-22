import { requireApiModule } from "@/lib/modules/api-access";
import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserContext } from "@/lib/auth/require-permission";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
import { writePlatformAudit } from "@/lib/platform/core";

import { canReadCompanyBank, canManageCompanyBank } from "@/lib/finance/bank-access";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
 const gate=await requireApiModule("financial_control");if(gate)return gate;
 const auth=await getAuthenticatedUserContext();if(!auth)return NextResponse.json({error:"Authentication required."},{status:401});if(!canReadCompanyBank(auth))return NextResponse.json({error:"Company-wide finance access is required for bank statements."},{status:403});
 const requested=request.nextUrl.searchParams.get("bank_account_id");const admin=createSupabaseAdmin();
 const [accounts,financeAccounts]=await Promise.all([admin.from("finance_bank_accounts").select("id,finance_account_id,name,bank_name,account_reference,currency_code,opening_balance,is_default,active",{count:"exact"}).eq("company_id",auth.companyId).order("is_default",{ascending:false}).order("name").order("id"),admin.from("finance_accounts").select("id,code,name,account_type,system_key").eq("company_id",auth.companyId).eq("active",true).eq("account_type","asset").order("code")]);
 if(accounts.error||financeAccounts.error)return NextResponse.json({error:"Unable to load bank accounts."},{status:500});
 if(accounts.count!==null&&accounts.count>(accounts.data?.length??0))return NextResponse.json({error:"Bank account list exceeds the supported retrieval limit."},{status:409});
 const bankAccounts=accounts.data??[];const selected=requested?bankAccounts.find(b=>b.id===requested):bankAccounts.find(b=>b.active)??bankAccounts[0];
 if(requested&&!selected)return NextResponse.json({error:"Bank account not found in this company."},{status:404});
 const headers={"Cache-Control":"private, no-store"};const common={bankAccounts,financeAccounts:financeAccounts.data??[],canManage:canManageCompanyBank(auth),selectedBankId:selected?.id??null};
 if(!selected)return NextResponse.json({...common,transactions:[],supplierPayments:[],journals:[],totalTransactions:0,totalPending:0,receiptIds:[]},{headers});
 const [pending,history,payments,journals]=await Promise.all([
  admin.from("finance_bank_transactions").select("id,bank_account_id,transaction_date,transaction_type,description,reference,amount,running_balance,external_id,reconciliation_status,import_batch,created_at",{count:"exact"}).eq("company_id",auth.companyId).eq("bank_account_id",selected.id).in("reconciliation_status",["unmatched","part_matched"]).order("transaction_date",{ascending:false}).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(500),
  admin.from("finance_bank_transactions").select("id,bank_account_id,transaction_date,transaction_type,description,reference,amount,running_balance,external_id,reconciliation_status,import_batch,created_at",{count:"exact"}).eq("company_id",auth.companyId).eq("bank_account_id",selected.id).not("reconciliation_status","in","(unmatched,part_matched)").order("transaction_date",{ascending:false}).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(500),
  admin.from("finance_supplier_payments").select("id,supplier_id,payment_date,amount,reference,bank_account_id,status,currency_code,stock_suppliers(name)").eq("company_id",auth.companyId).eq("bank_account_id",selected.id).eq("status","posted").order("payment_date",{ascending:false}).limit(250),
  admin.from("finance_journals").select("id,journal_date,reference,description,source_type,source_id,source_action,status,currency_code,exchange_rate,finance_journal_lines!inner(account_id,debit,credit)").eq("company_id",auth.companyId).eq("status","posted").eq("finance_journal_lines.account_id",selected.finance_account_id).order("journal_date",{ascending:false}).limit(350)
 ]);
 if(pending.error||history.error||payments.error||journals.error)return NextResponse.json({error:(pending.error||history.error||payments.error||journals.error)!.message},{status:500});
 const transactions=[...(pending.data??[]),...(history.data??[])].slice(0,500).sort((a,b)=>String(b.transaction_date).localeCompare(String(a.transaction_date))||String(b.created_at).localeCompare(String(a.created_at))||String(b.id).localeCompare(String(a.id)));const matchedIds=transactions.filter(t=>t.reconciliation_status==="matched"&&Number(t.amount)>0).map(t=>t.id);let receiptIds:string[]=[];
 if(matchedIds.length&&canManageCompanyBank(auth)){const receipts=await admin.from("finance_bank_invoice_receipts").select("bank_transaction_id").eq("company_id",auth.companyId).in("bank_transaction_id",matchedIds);if(!receipts.error)receiptIds=(receipts.data??[]).map(r=>r.bank_transaction_id);}
 return NextResponse.json({...common,transactions,totalTransactions:pending.count===null||history.count===null?null:pending.count+history.count,totalPending:pending.count,receiptIds,supplierPayments:payments.data??[],journals:journals.data??[]},{headers});
}

export async function POST(request: NextRequest) {
  const moduleGate = await requireApiModule("financial_control");
  if (moduleGate) return moduleGate;

  const auth = await getAuthenticatedUserContext();
  if (!auth) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!canManageCompanyBank(auth)) return NextResponse.json({ error: "Finance management permission is required." }, { status: 403 });

  if(request.headers.get("origin")!==request.nextUrl.origin)return NextResponse.json({error:"Invalid origin."},{status:403});
  const body = await request.json().catch(() => ({}));
  const financeAccountId = String(body.finance_account_id ?? "").trim();
  const name = String(body.name ?? "").trim().slice(0, 120);
  const opening=Number(body.opening_balance??0);const currency=String(body.currency_code??"GBP").trim().toUpperCase();if(!Number.isFinite(opening)||!Number.isSafeInteger(Math.round(opening*100))||Math.abs(opening*100-Math.round(opening*100))>0.0001||!["GBP","EUR"].includes(currency))return NextResponse.json({error:"Enter a valid opening balance and supported currency."},{status:400});
  if (!financeAccountId || !name) return NextResponse.json({ error: "Name and linked finance account are required." }, { status: 400 });

  const admin = createSupabaseAdmin();
  const linked = await admin.from("finance_accounts").select("id").eq("id",financeAccountId).eq("company_id",auth.companyId).eq("account_type","asset").eq("active",true).maybeSingle();
  if(linked.error||!linked.data)return NextResponse.json({error:"Invalid linked finance account."},{status:400});
  const { data, error } = await admin.from("finance_bank_accounts").insert({
    company_id: auth.companyId,
    finance_account_id: financeAccountId,
    name,
    bank_name: String(body.bank_name ?? "").trim().slice(0, 120) || null,
    account_reference: String(body.account_reference ?? "").trim().slice(0, 120) || null,
    currency_code: currency,
    opening_balance: opening,
    is_default: body.is_default === true,
    active: true,
  }).select("id,name,bank_name,currency_code,is_default").single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await writePlatformAudit(admin, { companyId: auth.companyId, userId: auth.userId, entityType: "finance_bank_account", entityId: data.id, entityReference: data.name, action: "finance_bank_account_created" });
  return NextResponse.json({ bankAccount: data }, { status: 201 });
}
