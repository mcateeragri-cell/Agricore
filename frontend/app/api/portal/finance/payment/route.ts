import { NextRequest,NextResponse } from 'next/server';
import { access,reply } from '../access';
import { loadCompanyRevolutCredentials } from '@/lib/payments/company-settings';
import { retrieveRevolutOrder } from '@/lib/payments/revolut';
import { toMinorUnits } from '@/lib/payments/utils';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export async function GET(req:NextRequest){
 const a=await access(req.nextUrl.searchParams.get('provider')||'');if(!a.ok)return a.response;
 const id=req.nextUrl.searchParams.get('id')||'';if(!/^[0-9a-f-]{36}$/i.test(id))return reply({error:'Invalid invoice'},400);
 const r=await a.db.from('invoices').select('total,amount_paid,payment_provider,revolut_order_id,payment_url').eq('id',id).eq('company_id',a.c).eq('customer_id',a.k).in('status',['sent','part_paid','overdue']).maybeSingle();
 if(r.error||!r.data)return reply({error:'Invoice unavailable'},404);
 const i=r.data;const balance=Number(i.total)-Number(i.amount_paid||0);
 if(!(balance>0)||i.payment_provider!=='revolut'||!i.revolut_order_id)return reply({error:'Contact your service provider for payment'},409);
 try{
 const config=await loadCompanyRevolutCredentials(a.db,a.c);
 const order=await retrieveRevolutOrder(config,i.revolut_order_id);
 const settings=await a.db.from('company_settings').select('currency_code').eq('company_id',a.c).single();
 if(settings.error||order.state!=='PENDING'||order.order_amount?.value!==toMinorUnits(balance)||order.order_amount?.currency!==settings.data.currency_code)return reply({error:'Payment link unavailable or balance changed. Contact your service provider.'},409);
 const url=new URL(order.checkout_url||i.payment_url||'');if(url.protocol!=='https:'||url.username||url.password||!(url.hostname==='revolut.com'||url.hostname.endsWith('.revolut.com')))return reply({error:'Payment link unavailable'},409);
 return NextResponse.redirect(url,303);
 }catch{return reply({error:'Unable to verify payment link. Contact your service provider.'},409);}
}
