import 'server-only';
import type { AuthenticatedUserContext } from '@/lib/auth/require-permission';
import { createSupabaseAdmin } from '@/lib/payments/supabase-admin';
import { createSupabaseServerClient } from '@/lib/supabase-server';
import { loadEffectiveFeatures } from '@/lib/platform/effective-features';
import { financeBranchIds } from '@/lib/branches/finance';
import { summarizeInvoices } from './ledger';
const specs = {
 customers:['id,business_name,contact_name','business_name,contact_name'],
 machines:['id,customer_id,make,model,registration,serial_number','make,model,registration,serial_number'],
 jobs:['id,customer_id,machine_id,job_number,status,fault_reported','job_number,fault_reported,status'],
 invoices:['id,customer_id,customer_name,invoice_number,status,total,amount_paid,due_date,issue_date,job_id','customer_name,invoice_number,status'],
 quotes:['id,customer_id,quote_number,title,status,total','quote_number,title,status'],
 assistant_timesheets:['id,customer_id,work_date,hours,hourly_rate,description,invoice_id','description,work_date'],
 assistant_labour_rates:['customer_id,hourly_rate','']
} as const;
type Table=keyof typeof specs;
export async function retrieve(a:AuthenticatedUserContext, plan:unknown){
 const admin=createSupabaseAdmin(), db=await createSupabaseServerClient();
 const features=new Set((await loadEffectiveFeatures(admin,a.companyId)).enabledFeatures);
 const p=plan && typeof plan==='object'?plan as Record<string,unknown>:{};
 const requests=Array.isArray(p.requests)?p.requests.slice(0,8):[];
 const result:Record<string,unknown>={scope:'Active authorised depots; subcontract records are company-wide',asOf:new Date().toISOString()};
 const ops=a.activeBranchId?[a.activeBranchId]:a.accessibleOperationalBranchIds;
 const fin=financeBranchIds(a);
 async function rows(table:Table){
  const special=table.startsWith('assistant_');
  if(!features.has(special?'invoices':table))throw new Error('Feature unavailable');
  const branches=table==='invoices'?fin:ops;
  if(!special&&!branches.length)throw new Error('No authorised depot');
  const all:Record<string,unknown>[]=[];
  for(let offset=0;;offset+=200){
   let q=(special?admin:db).from(table).select(specs[table][0]).eq('company_id',a.companyId);
   if(!special)q=q.in('branch_id',branches);
   const r=await q.order(table==='assistant_labour_rates'?'customer_id':'id').range(offset,offset+199);
   if(r.error)throw new Error('Query failed: '+table);
   const batch=(r.data??[]) as unknown as Record<string,unknown>[];all.push(...batch);
   if(!batch.length)break;
   if(all.length>50000)throw new Error('Report exceeds safe processing limit');
   offset+=batch.length-200;
  }
  return all;
 }
 const cache=new Map<Table,Promise<Record<string,unknown>[]>>();
 function load(t:Table){let r=cache.get(t);if(!r){r=rows(t);cache.set(t,r);}return r;}
 for(const req of requests){
  if(!req||typeof req!=='object')continue;
  const {kind,query,customerId,machineId}=req as Record<string,unknown>;
  if(typeof kind!=='string')continue;
  try{
   if(kind==='ledger'){result.ledger=summarizeInvoices(await load('invoices'),new Date().toISOString().slice(0,10));continue;}
   if(kind==='unbilled_jobs'){
    const invoices=await load('invoices'), jobs=await load('jobs');
    const linked=new Set(invoices.filter(x=>x.status!=='void').map(x=>x.job_id));
    const candidates=jobs.filter(x=>x.status==='completed'&&!linked.has(x.id));
    result.unbilled_jobs={count:candidates.length,rows:candidates.slice(0,50),note:'Potential only; invoice links outside selected finance depots or standalone invoices may exist.'};continue;
   }
   if(!Object.prototype.hasOwnProperty.call(specs,kind))continue;
   const table=kind as Table;let data=await load(table);
   if(typeof customerId==='string')data=data.filter(x=>x.customer_id===customerId||table==='customers'&&x.id===customerId);
   if(typeof machineId==='string')data=data.filter(x=>x.machine_id===machineId||table==='machines'&&x.id===machineId);
   const terms=typeof query==='string'?query.toLowerCase().trim().split(/\s+/).filter(Boolean):[];
   const fields=specs[table][1].split(',');
   if(terms.length)data=data.filter(x=>terms.every(t=>fields.some(f=>String(x[f]??'').toLowerCase().includes(t))));
   if(table==='invoices')data.sort((x,y)=>String(y.issue_date??'').localeCompare(String(x.issue_date??''))||String(y.id).localeCompare(String(x.id)));
   if(table==='assistant_timesheets')data.sort((x,y)=>String(y.work_date).localeCompare(String(x.work_date)));
   result[`${kind}_${Object.keys(result).length}`]={count:data.length,rows:data.slice(0,50),truncated:data.length>50,...(table==='invoices'?{summary:summarizeInvoices(data,new Date().toISOString().slice(0,10))}:{})};
  }catch{result[`${kind}_error`]='Unavailable or incomplete; do not infer zero.';}
 }
 return result;
}
