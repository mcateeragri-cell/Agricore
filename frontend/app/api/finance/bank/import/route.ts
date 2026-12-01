import { parseStatement } from "@/lib/finance/statement-csv";
import { requireApiModule } from "@/lib/modules/api-access";
import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserContext } from "@/lib/auth/require-permission";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
import { canManageCompany, writePlatformAudit } from "@/lib/platform/core";

export const dynamic = "force-dynamic";

function allowed(auth: NonNullable<Awaited<ReturnType<typeof getAuthenticatedUserContext>>>) {
  return canManageCompany(auth) || auth.permissions.includes("settings.manage") || auth.permissions.includes("finance.manage");
}
export async function POST(request: NextRequest) {
  const moduleGate = await requireApiModule("financial_control");
  if (moduleGate) return moduleGate;

  const auth = await getAuthenticatedUserContext();
  if (!auth) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!allowed(auth)) return NextResponse.json({ error: "Finance management permission is required." }, { status: 403 });

  const body = await request.json().catch(() => ({})); const bankAccountId = String(body.bank_account_id ?? "").trim(); const csv = String(body.csv ?? "");
  if (!bankAccountId || !csv.trim()) return NextResponse.json({ error: "Bank account and CSV data are required." }, { status: 400 });
  const admin = createSupabaseAdmin(); const { data: account, error: accountError } = await admin.from("finance_bank_accounts").select("id,currency_code").eq("company_id", auth.companyId).eq("id", bankAccountId).eq("active", true).maybeSingle();
  if (accountError) return NextResponse.json({ error: accountError.message }, { status: 500 }); if (!account) return NextResponse.json({ error: "Bank account was not found." }, { status: 400 });
  let parsed: ReturnType<typeof parseStatement>;
  try { parsed = parseStatement(csv, account.currency_code); } catch(e) { return NextResponse.json({error:e instanceof Error?e.message:"Invalid CSV"},{status:400}); }
  if(body.preview===true) return NextResponse.json({count:parsed.valid.length, rows:parsed.valid.slice(0,20), errors:parsed.errors.slice(0,20), rejected:parsed.errors.length, duplicates:parsed.duplicates,currency:account.currency_code});
  if(parsed.errors.length || parsed.duplicates) return NextResponse.json({error:"Resolve invalid or repeated rows before importing."},{status:400});
  const batch = `BANK-${crypto.randomUUID()}`;
  const rejected=parsed.errors.length;
  const payload=parsed.valid.map(row=>({...row,company_id:auth.companyId,bank_account_id:bankAccountId,reconciliation_status:"unmatched",import_batch:batch,imported_by:auth.userId}));
  if (!payload.length) return NextResponse.json({ error: "No valid transactions were found in the CSV." }, { status: 400 });
  const { data, error } = await admin.from("finance_bank_transactions").upsert(payload, { onConflict: "company_id,bank_account_id,external_id", ignoreDuplicates: true }).select("id"); if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await writePlatformAudit(admin, { companyId: auth.companyId, userId: auth.userId, entityType: "finance_bank_import", entityId: batch, entityReference: batch, action: "finance_bank_csv_imported", metadata: { bank_account_id: bankAccountId, accepted: data?.length ?? 0, rejected } });
  return NextResponse.json({ batch, imported: data?.length ?? 0, rejected, duplicates:payload.length-(data?.length??0) });
}
