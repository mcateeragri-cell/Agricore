import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { createSupabaseAdmin } from '@/lib/payments/supabase-admin';
export const dynamic = 'force-dynamic';
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const fail = (status: number, error: string) => NextResponse.json({error}, {status});
export async function POST(request: Request) {
  const token = process.env.STORE_INTEGRATION_TOKEN || '';
  const company = process.env.STORE_INTEGRATION_COMPANY_ID;
  const branch = process.env.STORE_INTEGRATION_BRANCH_ID;
  const supplied = Buffer.from(request.headers.get('authorization') || '');
  const expected = Buffer.from(`Bearer ${token}`);
  if (token.length < 32 || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return fail(401,'Unavailable');
  if (process.env.STORE_TRANSACTIONS_ENABLED !== 'true' || !uuid(company) || !uuid(branch)) return fail(503,'Transactions disabled');
  try {
    const raw = await request.text();
    if (raw.length > 32768) return fail(413,'Request too large');
    const b = JSON.parse(raw);
    if (!b || !uuid(b.order_id)) return fail(400,'Invalid order');
    const db = createSupabaseAdmin();
    const {data: depot,error: de} = await db.from('company_branches').select('id').eq('company_id',company).eq('id',branch).maybeSingle();
    if (de || !depot) return fail(503,'Depot unavailable');
    if (b.action === 'settle') {
      if (process.env.STORE_HOSTED_SANDBOX !== 'true' || !b.payload || typeof b.session !== 'string' || !b.session.startsWith('cs_test_') || typeof b.intent !== 'string' || !b.intent.startsWith('pi_') || typeof b.email !== 'string' || typeof b.review !== 'boolean') return fail(400,'Invalid sandbox settlement');
      const {data,error} = await db.rpc('hosted_web_invoice',{p_company:company,p_branch:branch,p_payload:b.payload,p_order:b.order_id,p_session:b.session,p_intent:b.intent,p_name:b.name,p_email:b.email,p_billing:b.billing,p_shipping:b.shipping??null,p_review:b.review});
      if(error || !uuid(data)) return fail(409,'Settlement requires reconciliation');
      return NextResponse.json({ok:true,invoice_id:data});
    } else if (b.action === 'reserve') {
      if (!Array.isArray(b.lines) || b.lines.length < 1 || b.lines.length > 50) return fail(400,'Invalid lines');
      const seen = new Set<string>();
      for (const line of b.lines) {
        if (!line || !uuid(line.stock_item_id) || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 100 || seen.has(line.stock_item_id)) return fail(400,'Invalid lines');
        seen.add(line.stock_item_id);
      }
      const {error} = await db.rpc('agricore_online_reserve',{p_company:company,p_branch:branch,p_order:b.order_id,p_lines:b.lines.map((line: {stock_item_id:string;quantity:number})=>({stock_item_id:line.stock_item_id,quantity:line.quantity}))});
      if(error) return fail(409,'Reservation failed; reconcile order before retrying');
    } else if (b.action === 'issue' || b.action === 'release') {
      const {error} = await db.rpc('agricore_online_finish',{p_company:company,p_order:b.order_id,p_paid:b.action==='issue'});
      if(error) return fail(409,'Order outcome requires reconciliation');
    } else return fail(400,'Invalid action');
    return NextResponse.json({ok:true});
  } catch { return fail(400,'Invalid request or unavailable service'); }
}
