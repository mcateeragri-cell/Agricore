import { NextRequest } from 'next/server';
import { access, reply } from './access';
export const dynamic='force-dynamic';
export const runtime='nodejs';
const quoteStates=['sent','viewed','accepted','rejected','expired','converted'];
const invoiceStates=['sent','part_paid','paid','overdue'];
export async function GET(req:NextRequest){
 const a=await access(req.nextUrl.searchParams.get('provider')||'');if(!a.ok)return a.response;
 const {db,c,k}=a;
 const [q,i,settings]=await Promise.all([
 db.from('quotes').select('id,quote_number,title,status,quote_date,expiry_date,total,revision_number,updated_at').eq('company_id',c).eq('customer_id',k).in('status',quoteStates).order('quote_date',{ascending:false}).limit(100),
 db.from('invoices').select('id,invoice_number,status,issue_date,due_date,total,amount_paid,payment_provider,revolut_order_id').eq('company_id',c).eq('customer_id',k).in('status',invoiceStates).order('issue_date',{ascending:false}).limit(100),
 db.from('company_settings').select('currency_code').eq('company_id',c).maybeSingle()]);
 if(q.error||i.error||settings.error)return reply({error:'Unable to load financial documents'},500);
 return reply({quotes:q.data??[],invoices:(i.data??[]).map(({payment_provider,revolut_order_id,...row})=>({...row,canPay:payment_provider==='revolut'&&!!revolut_order_id&&['sent','part_paid','overdue'].includes(row.status)&&Number(row.total)>Number(row.amount_paid)})),currency:settings.data?.currency_code||'GBP'});
}
export async function POST(req:NextRequest){
 if(req.headers.get('origin')!==req.nextUrl.origin||!req.headers.get('content-type')?.startsWith('application/json'))return reply({error:'Invalid request'},403);
 let b;try{b=await req.json();}catch{return reply({error:'Invalid request'},400);}
 if(!b||typeof b.provider!=='string'||typeof b.id!=='string'||!/^[0-9a-f-]{36}$/i.test(b.id)||!['accepted','rejected'].includes(b.decision)||typeof b.updatedAt!=='string'||!Number.isInteger(b.revision))return reply({error:'Invalid response'},400);
 const a=await access(b.provider);if(!a.ok)return a.response;
 const r=await a.db.rpc('portal_respond_quote_016',{p_member:a.provider,p_user:a.user.id,p_email:a.user.email!.trim().toLowerCase(),p_quote:b.id,p_decision:b.decision,p_updated:b.updatedAt,p_revision:b.revision});
 if(r.error){console.error('Portal quote response failed',r.error.code);return reply({error:'Unable to record response. Refresh the quotation and try again.'},409);}
 return reply({ok:true});
}
