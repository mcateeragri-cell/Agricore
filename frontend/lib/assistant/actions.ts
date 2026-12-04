import "server-only";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { isCompanyFeatureEnabled } from "@/lib/platform/effective-features";
import type { AuthenticatedUserContext } from "@/lib/auth/require-permission";
import { NextRequest } from "next/server";
import { POST as createInvoice } from "@/app/api/invoices/route";
export type Action = { kind: string; customerId?: string; machineId?: string; name?: string; description?: string; make?: string; model?: string; hours?: number; rate?: number; vat?: number; date?: string; timesheetIds?: string[] };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validId(v: unknown): v is string { return typeof v === 'string' && uuid.test(v); }
function str(v: unknown, max=500) { if(typeof v !== 'string' || !v.trim() || v.length>max) throw new Error('Missing or invalid text'); return v.trim(); }
function num(v: unknown,min:number,max:number) { if(typeof v !== 'number'||!Number.isFinite(v)||v<min||v>max||Math.abs(v*100-Math.round(v*100))>0.000001) throw new Error('Invalid number (maximum two decimals)'); return v; }
function date(v: unknown) { const s=str(v,10); if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||new Date(s).toISOString().slice(0,10)!==s) throw new Error('Invalid date'); return s; }
export async function prepare(auth:AuthenticatedUserContext, raw:Action) {
 const admin=createSupabaseAdmin(); const db=await createSupabaseServerClient(); const c=auth.companyId;
 const kind=raw.kind; if(kind==='timesheet_invoice') throw new Error('Batch timesheet invoicing is not enabled until atomic linking is implemented'); const feature=({customer:'customers',machine:'machines',job:'jobs',invoice:'invoices',quote:'quotes',rate:'invoices',timesheet:'invoices',timesheet_invoice:'invoices'} as Record<string,string>)[kind];
 if(!feature || !await isCompanyFeatureEnabled(admin,c,feature)) throw new Error('Action unavailable');
 const a:Action={kind}; let customerName=''; let machineName='';
 if(kind!=='customer') { if(!validId(raw.customerId)) throw new Error('Select a customer'); const {data,error}=await db.from('customers').select('id,business_name,contact_name').eq('company_id',c).eq('id',raw.customerId).single(); if(error||!data) throw new Error('Customer not available'); a.customerId=data.id; customerName=data.business_name||data.contact_name; }
 if(kind==='job') { if(!validId(raw.machineId)) throw new Error('Select a machine'); const {data,error}=await db.from('machines').select('id,make,model').eq('company_id',c).eq('customer_id',a.customerId!).eq('id',raw.machineId).single(); if(error||!data) throw new Error('Machine not available for customer'); a.machineId=data.id; machineName=`${data.make} ${data.model}`; }
 if(['customer','machine','job'].includes(kind)&&!auth.activeBranchId) throw new Error('Select a specific depot first');
 if(kind==='customer') a.name=str(raw.name,150);
 if(kind==='machine'){a.make=str(raw.make,100);a.model=str(raw.model,100);}
 if(['job','invoice','quote','timesheet'].includes(kind)) a.description=str(raw.description,2000);
 if(['invoice','quote','timesheet'].includes(kind)) a.hours=num(raw.hours,0.01,kind==='timesheet'?24:10000);
 if(['invoice','quote','rate','timesheet'].includes(kind)) { let rate=raw.rate; if(rate==null&&kind!=='rate'){const r=await admin.from('assistant_labour_rates').select('hourly_rate').eq('company_id',c).eq('customer_id',a.customerId!).maybeSingle(); if(r.error) throw new Error('Rate lookup failed'); rate=r.data?Number(r.data.hourly_rate):undefined;} a.rate=num(rate,0.01,100000); }
 if(['invoice','quote','timesheet_invoice'].includes(kind)) a.vat=num(raw.vat,0,100);
 if(kind==='timesheet') a.date=date(raw.date);
 let sheets: {id:string;work_date:string;hours:number;hourly_rate:number;description:string}[]=[];
 if(kind==='timesheet_invoice'){if(!Array.isArray(raw.timesheetIds)||!raw.timesheetIds.length||raw.timesheetIds.length>50||!raw.timesheetIds.every(validId)||new Set(raw.timesheetIds).size!==raw.timesheetIds.length) throw new Error('Select unique timesheets'); a.timesheetIds=raw.timesheetIds; const r=await admin.from('assistant_timesheets').select('id,work_date,hours,hourly_rate,description').eq('company_id',c).eq('customer_id',a.customerId!).is('invoice_id',null).in('id',a.timesheetIds); if(r.error||r.data?.length!==a.timesheetIds.length) throw new Error('Timesheets unavailable or already invoiced'); sheets=r.data!; }
 return {action:a,preview:{...a,customerName,machineName,branchId:auth.activeBranchId,sheets}};
}
export async function execute(auth:AuthenticatedUserContext, raw:Action, request:NextRequest) {
 const {action:a,preview}=await prepare(auth,raw); const db=await createSupabaseServerClient(); const admin=createSupabaseAdmin(); const c=auth.companyId; const base={company_id:c};
 const checked=async (q:PromiseLike<{data:unknown;error:unknown}>)=>{const r=await q;if(r.error)throw new Error('Record operation failed');return r.data;};
 if(a.kind==='customer') return checked(db.from('customers').insert({...base,branch_id:auth.activeBranchId,business_name:a.name,contact_name:'',customer_type:'Farm',phone:'',email:'',address:'',postcode:'',vat_number:'',notes:''}).select('id,business_name').single());
 if(a.kind==='machine') return checked(db.from('machines').insert({...base,branch_id:auth.activeBranchId,customer_id:a.customerId,make:a.make,model:a.model,machine_type:'Other',registration:'',serial_number:'',usage_profile:'medium',estimated_hours_per_week:0,notes:''}).select('id,make,model').single());
 if(a.kind==='job') return checked(db.from('jobs').insert({...base,branch_id:auth.activeBranchId,customer_id:a.customerId,machine_id:a.machineId,status:'open',priority:'normal',fault_reported:a.description}).select('id,job_number').single());
 if(a.kind==='rate') return checked(admin.from('assistant_labour_rates').upsert({...base,customer_id:a.customerId,hourly_rate:a.rate}).select().single());
 if(a.kind==='timesheet') return checked(admin.from('assistant_timesheets').insert({...base,customer_id:a.customerId,user_id:auth.userId,work_date:a.date,hours:a.hours,hourly_rate:a.rate,description:a.description}).select().single());
 if(a.kind==='invoice'||a.kind==='timesheet_invoice') {
 const customer=await db.from('customers').select('business_name,contact_name,email,phone,address,postcode').eq('company_id',c).eq('id',a.customerId!).single(); if(customer.error||!customer.data)throw new Error('Customer unavailable'); const x=customer.data;
 const items=a.kind==='invoice'?[{itemType:'labour',description:a.description,quantity:a.hours,unitPrice:a.rate}]:preview.sheets.map(s=>({itemType:'labour',description:`${s.work_date}: ${s.description}`,quantity:Number(s.hours),unitPrice:Number(s.hourly_rate)}));
 const res=await createInvoice(new NextRequest(new URL('/api/invoices',request.url),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({customerId:a.customerId,customerName:x.business_name||x.contact_name,customerEmail:x.email,customerPhone:x.phone,billingAddress:[x.address,x.postcode].filter(Boolean).join(', '),vatRate:a.vat,items,commercialType:'service'})})); const out=await res.json(); if(!res.ok||!out.invoice?.id)throw new Error('Invoice creation failed; inspect invoices before retrying');
 if(a.kind==='timesheet_invoice'){const r=await admin.from('assistant_timesheets').update({invoice_id:out.invoice.id}).eq('company_id',c).eq('customer_id',a.customerId!).is('invoice_id',null).in('id',a.timesheetIds!).select('id');if(r.error||r.data?.length!==a.timesheetIds!.length)throw new Error('Invoice may exist; manually reconcile timesheets before retrying');}
 return {id:out.invoice.id,invoice_number:out.invoice.invoice_number,total:out.invoice.total,status:'draft'};
 }
 if(a.kind==='quote'){const q=await db.from('quotes').insert({...base,customer_id:a.customerId,commercial_type:'service',status:'draft',title:a.description!.slice(0,150),description:a.description,quote_date:new Date().toISOString().slice(0,10),discount_value:0,vat_rate:a.vat,created_by:auth.userId}).select('id').single();if(q.error||!q.data)throw new Error('Quote creation failed');const r=await db.from('quote_items').insert({...base,quote_id:q.data.id,item_type:'labour',description:a.description,quantity:a.hours,unit_cost:0,unit_price:a.rate,sort_order:0});if(r.error){await db.from('quotes').delete().eq('company_id',c).eq('id',q.data.id);throw new Error('Quote line failed; inspect quotes before retrying');}return {id:q.data.id,status:'draft'};}
 throw new Error('Unsupported action');
}
