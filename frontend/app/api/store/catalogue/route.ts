import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { createSupabaseAdmin } from '@/lib/payments/supabase-admin';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  const token = process.env.STORE_INTEGRATION_TOKEN || '';
  const company = process.env.STORE_INTEGRATION_COMPANY_ID || '';
  const branch = process.env.STORE_INTEGRATION_BRANCH_ID || '';
  const supplied = Buffer.from(request.headers.get('authorization') || '');
  const expected = Buffer.from(`Bearer ${token}`);
  if (token.length < 32 || !company || !branch || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return NextResponse.json({error:'Unavailable'}, {status:401});
  try {
    const db = createSupabaseAdmin();
    const {data: depot,error: de} = await db.from('company_branches').select('id').eq('company_id',company).eq('id',branch).maybeSingle();
    if(de || !depot) throw new Error('Invalid depot');
    const {data: items,error: ie} = await db.from('stock_items').select('id,part_number,description,category,manufacturer,online_price').eq('company_id',company).eq('active',true).eq('online_enabled',true).gt('online_price',0).order('id').limit(1000);
    if(ie) throw ie;
    const {data: balances,error: be} = await db.from('stock_branch_balances').select('stock_item_id,quantity_in_stock,quantity_reserved').eq('company_id',company).eq('branch_id',branch).in('stock_item_id',(items||[]).map(i=>i.id).concat('00000000-0000-0000-0000-000000000000'));
    if(be) throw be;
    const map = new Map((balances||[]).map(b=>[b.stock_item_id,Math.max(0,Math.floor(Number(b.quantity_in_stock)-Number(b.quantity_reserved)))]));
    return NextResponse.json((items||[]).map(i=>({id:i.id,sku:i.part_number||'',name:i.description,category:i.category||'Other',manufacturer:i.manufacturer||'',compatibility:'',description:'',image:'',stock:map.get(i.id)||0,price:Math.round(Number(i.online_price)*100)})),{headers:{'Cache-Control':'no-store'}});
  } catch { return NextResponse.json({error:'Catalogue unavailable'},{status:503}); }
}
