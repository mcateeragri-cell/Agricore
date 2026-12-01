import { NextRequest, NextResponse } from 'next/server';
import { requireApiModule } from '@/lib/modules/api-access';
import { getAuthenticatedUserContext } from '@/lib/auth/require-permission';
import { createSupabaseAdmin } from '@/lib/payments/supabase-admin';
import { canManageCompany } from '@/lib/platform/core';
export const dynamic='force-dynamic';
export async function POST(request:NextRequest){
 const gate=await requireApiModule('financial_control'); if(gate)return gate;
 const auth=await getAuthenticatedUserContext(); if(!auth)return NextResponse.json({error:'Authentication required'},{status:401});
 if(!canManageCompany(auth)&&!auth.permissions.includes('finance.manage'))return NextResponse.json({error:'Finance management required'},{status:403});
 if(request.headers.get('origin')!==request.nextUrl.origin)return NextResponse.json({error:'Invalid origin'},{status:403});
 const body=await request.json().catch(()=>({})); const db=createSupabaseAdmin();
 const id=String(body.transaction_id??''); if(!/^[0-9a-f-]{36}$/i.test(id))return NextResponse.json({error:'Invalid transaction'},{status:400});
 const t=await db.from('finance_bank_transactions').select('id,reference,amount,reconciliation_status').eq('company_id',auth.companyId).eq('id',id).maybeSingle();
 if(t.error||!t.data||t.data.reconciliation_status!=='unmatched'||Number(t.data.amount)<=0||!t.data.reference)return NextResponse.json({error:'No eligible receipt'},{status:409});
 const q=await db.from('invoices').select('id,invoice_number,total,amount_paid,status,revolut_order_id').eq('company_id',auth.companyId).eq('invoice_number',t.data.reference.trim()).limit(2);
 const i=q.data?.[0]; if(q.error||q.data?.length!==1||!i||!['sent','overdue','part_paid'].includes(i.status)||Number(i.amount_paid??0)<0||Math.round(Number(t.data.amount)*100)>Math.round(Number(i.total)*100)-Math.round(Number(i.amount_paid??0)*100)||i.revolut_order_id)return NextResponse.json({error:'No unique eligible invoice or receipt exceeds balance. Review manually.'},{status:409});
 const paid=Number(i.amount_paid??0), total=Number(i.total), amount=Number(t.data.amount);
 const remaining=(Math.round(total*100)-Math.round(paid*100)-Math.round(amount*100))/100;
 if(body.confirm!==true)return NextResponse.json({invoice:i.invoice_number,amount,paid,total,remaining,invoice_id:i.id});
 if(body.invoice_id!==i.id||body.paid!==paid||body.total!==total||body.amount!==amount)return NextResponse.json({error:'Match changed'},{status:409});
 const result=await db.rpc('bank_apply_receipt_017e',{p_company:auth.companyId,p_user:auth.userId,p_transaction:id,p_invoice:i.id,p_expected_paid:paid,p_expected_total:total,p_expected_amount:amount});
 if(result.error)return NextResponse.json({error:'Allocation refused: '+result.error.message},{status:409});
 return NextResponse.json({ok:true});
}

const escapeHtml=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]??c));
export async function GET(request:NextRequest){
 const gate=await requireApiModule('financial_control');if(gate)return gate;
 const auth=await getAuthenticatedUserContext();if(!auth)return NextResponse.json({error:'Authentication required'},{status:401});
 if(!canManageCompany(auth)&&!auth.permissions.includes('finance.manage'))return NextResponse.json({error:'Finance management required'},{status:403});
 const id=request.nextUrl.searchParams.get('transaction_id')??'';if(!/^[0-9a-f-]{36}$/i.test(id))return NextResponse.json({error:'Invalid transaction'},{status:400});
 const db=createSupabaseAdmin();const r=await db.from('finance_bank_invoice_receipts').select('invoice_id,amount,recorded_at').eq('company_id',auth.companyId).eq('bank_transaction_id',id).maybeSingle();
 if(r.error||!r.data)return NextResponse.json({error:'No invoice receipt recorded for this transaction'},{status:404});
 const [i,t,c]=await Promise.all([db.from('invoices').select('invoice_number').eq('company_id',auth.companyId).eq('id',r.data.invoice_id).maybeSingle(),db.from('finance_bank_transactions').select('transaction_date,bank_account_id,reference').eq('company_id',auth.companyId).eq('id',id).maybeSingle(),db.from('companies').select('company_name').eq('id',auth.companyId).maybeSingle()]);
 if(i.error||t.error||c.error||!i.data||!t.data||!c.data)return NextResponse.json({error:'Receipt details unavailable'},{status:409});
 const a=await db.from('finance_bank_accounts').select('currency_code').eq('company_id',auth.companyId).eq('id',t.data.bank_account_id).maybeSingle();if(a.error||!a.data)return NextResponse.json({error:'Bank details unavailable'},{status:409});
 const brand=await db.from('company_settings').select('company_name,logo_path,phone,email').eq('company_id',auth.companyId).maybeSingle();
 let logo='';const path=brand.data?.logo_path;
 if(typeof path==='string'&&path.startsWith(`${auth.companyId}/`)){
  const signed=await db.storage.from('company-branding').createSignedUrl(path,300);
  const url=signed.data?.signedUrl;if(url&&url.startsWith('https://'))logo=`<img src="${escapeHtml(url)}" alt="Company logo" style="max-width:180px;max-height:100px;object-fit:contain">`;
 }
 const amount=escapeHtml(a.data.currency_code)+' '+Number(r.data.amount).toFixed(2);
 return new NextResponse(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Payment receipt</title><style>body{font:16px system-ui;margin:60px auto;max-width:650px;padding:24px;color:#103d2e}h1{border-bottom:3px solid;padding-bottom:16px}dt{font-weight:bold}dd{margin:4px 0 20px}</style>${logo}<h2>${escapeHtml(brand.data?.company_name||c.data.company_name)}</h2><p>${escapeHtml(brand.data?.phone)} ${escapeHtml(brand.data?.email)}</p><h1>Payment receipt</h1><dl><dt>Invoice</dt><dd>${escapeHtml(i.data.invoice_number)}</dd><dt>Amount received</dt><dd>${amount}</dd><dt>Bank transaction date</dt><dd>${escapeHtml(t.data.transaction_date)}</dd><dt>Recorded at</dt><dd>${escapeHtml(r.data.recorded_at)}</dd><dt>Receipt reference</dt><dd>${escapeHtml(id)}</dd></dl><p>Bank transfer payment recorded. This receipt does not certify that the invoice is fully paid.</p><p>Print or save as PDF using your browser.</p></html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; img-src https:; frame-ancestors 'none'; base-uri 'none'",'X-Content-Type-Options':'nosniff'}});
}
