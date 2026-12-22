import 'server-only';
import type { AuthenticatedUserContext } from '@/lib/auth/require-permission';
import { createSupabaseAdmin } from '@/lib/payments/supabase-admin';
import { createSupabaseServerClient } from '@/lib/supabase-server';
import { loadEffectiveFeatures } from '@/lib/platform/effective-features';
import { summarizeInvoices } from './ledger';
import { companyCalendarDay, invoiceWork, serviceOfficeWork, unavailableServiceWork, quoteWork, timesheetWork, unavailable, weeklyInvoices, jobAttentionWork, jobAttentionKinds, purchasingWork, purchasingKinds, chargeReview, replenishmentWork, type WorkSection } from './office-work';
import { readAllRows } from '@/lib/stock/read-all';
import { availability } from '@/lib/stock/worklist';
import { officeBranchIds } from '@/lib/service/office-review';
const specs = {
 customers:['id,business_name,contact_name','business_name,contact_name'],
 machines:['id,customer_id,make,model,registration,serial_number','make,model,registration,serial_number'],
 jobs:['id,branch_id,customer_id,machine_id,job_number,status,priority,fault_reported,invoice_status,created_at,updated_at','job_number,fault_reported,status'],
 invoices:['id,customer_id,customer_name,invoice_number,status,total,amount_paid,due_date,issue_date,paid_at,job_id','customer_name,invoice_number,status'],
 quotes:['id,customer_id,quote_number,title,status,total,quote_date,expiry_date','quote_number,title,status'],
 assistant_timesheets:['id,customer_id,work_date,hours,hourly_rate,description,invoice_id','description,work_date'],
 assistant_labour_rates:['customer_id,hourly_rate','']
} as const;
type Table=keyof typeof specs;
export async function retrieve(a:AuthenticatedUserContext, plan:unknown){
 const admin=createSupabaseAdmin(), db=await createSupabaseServerClient();
 const features=new Set((await loadEffectiveFeatures(admin,a.companyId)).enabledFeatures);
 const p=plan && typeof plan==='object'?plan as Record<string,unknown>:{};
 const requests=Array.isArray(p.requests)?p.requests.slice(0,8):[];
 const result:Record<string,unknown>={scope:'Selected operational and finance depots; subcontract records are company-wide',asOf:new Date().toISOString()};
 const settings=await admin.from('company_settings').select('timezone').eq('company_id',a.companyId).maybeSingle();const today=companyCalendarDay(new Date(),settings.data?.timezone);
 const ops=officeBranchIds(a.activeBranchId,a.accessibleOperationalBranchIds);
 const fin=officeBranchIds(a.activeFinanceBranchId,a.accessibleFinanceBranchIds);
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
 const invoicesEnabled=features.has("invoices");
 let verifiedJobs:Promise<Record<string,unknown>[]>|undefined;
 function loadVerifiedJobs(){return verifiedJobs??=(async()=>{
  if(!features.has("jobs")||!ops.length)throw new Error("Jobs or depot unavailable");
  const [jobs,actual]=await Promise.all([load("jobs"),admin.from("jobs").select("id",{head:true,count:"exact"}).eq("company_id",a.companyId).in("branch_id",ops)]);
  if(actual.error||actual.count!==jobs.length)throw new Error("Incomplete scoped jobs");
  return jobs;
 })();}

 let serviceReview:Promise<WorkSection[]>|undefined;
 function loadServiceReview(){return serviceReview??=(async()=>{
  if(!features.has("jobs")||!ops.length)return unavailableServiceWork(invoicesEnabled,"No authorised operational depot or Jobs feature.");
  try{
   // Only scoped, signed-in-visible jobs and completion rows are exposed.
   const [jobs,completions,actualCompletions]=await Promise.all([
    loadVerifiedJobs(),
    readAllRows((from,to)=>db.from("job_completions").select("id,job_id,status,submitted_at,jobs!inner(id,company_id,branch_id)").eq("company_id",a.companyId).eq("jobs.company_id",a.companyId).in("jobs.branch_id",ops).order("id").range(from,to)),
    admin.from("job_completions").select("id,jobs!inner(id)",{head:true,count:"exact"}).eq("company_id",a.companyId).eq("jobs.company_id",a.companyId).in("jobs.branch_id",ops)
   ]);
   if(actualCompletions.error||actualCompletions.count!==completions.length)return unavailableServiceWork(invoicesEnabled,"Scoped job or completion records are incomplete; no billing or review candidates assumed.");
   let links:Set<string>|null=null;
   if(invoicesEnabled){
    // Existing invoices elsewhere in the company must prevent duplicate billing.
    // Only membership of the authorised job ID is used; no invoice IDs or other-depot amounts are returned.
    try{
     const rows=await readAllRows((from,to)=>admin.from("invoices").select("id,job_id").eq("company_id",a.companyId).or("status.is.null,status.neq.void").not("job_id","is",null).order("id").range(from,to));
     links=new Set(rows.map(r=>String(r.job_id)));
    }catch{/* billing candidates unavailable; completion reviews remain available */}
   }
   return serviceOfficeWork(jobs,completions,links,new Set(fin),invoicesEnabled);
  }catch{return unavailableServiceWork(invoicesEnabled);}
 })();}
 async function loadJobAttention(){
  try{
   if(settings.error)return jobAttentionKinds.map(k=>unavailable(k,"Company calendar could not be verified."));
   return jobAttentionWork(await loadVerifiedJobs(),today,settings.data?.timezone);
  }catch{return jobAttentionKinds.map(k=>unavailable(k));}
 }
 async function loadChargeReview(){
  try{
   const candidates=(await loadServiceReview()).find(g=>g.kind==="unbilled_jobs");
   if(!candidates)return unavailable("charge_review","Billing candidates unavailable.");
   if(candidates.count===null||candidates.count!==candidates.rows.length)return chargeReview(candidates,[],[]);
   const ids=candidates.rows.map(r=>r.id);
   if(!ids.length)return chargeReview(candidates,[],[]);
   // Candidate IDs have been checked against authorised operational + finance depots and company-wide invoice links.
   const [labour,parts,actualLabour,actualParts]=await Promise.all([
    readAllRows((from,to)=>db.from("job_labour_entries").select("id,job_id,hours,hourly_rate,entry_status").eq("company_id",a.companyId).in("job_id",ids).order("id").range(from,to)),
    readAllRows((from,to)=>db.from("job_parts_used").select("id,job_id,quantity,unit_price").eq("company_id",a.companyId).in("job_id",ids).order("id").range(from,to)),
    admin.from("job_labour_entries").select("id",{head:true,count:"exact"}).eq("company_id",a.companyId).in("job_id",ids),
    admin.from("job_parts_used").select("id",{head:true,count:"exact"}).eq("company_id",a.companyId).in("job_id",ids)
   ]);
   if(actualLabour.error||actualParts.error||actualLabour.count!==labour.length||actualParts.count!==parts.length)return unavailable("charge_review","Recorded labour or parts could not be verified in full.");
   return chargeReview(candidates,labour,parts);
  }catch{return unavailable("charge_review");}
 }
 async function loadPurchasing(){
  if(!ops.length||settings.error)return purchasingKinds.map(k=>unavailable(k,"Depot or company calendar unavailable."));
  try{
   const [orders,actual]=await Promise.all([
    readAllRows((from,to)=>db.from("purchase_orders").select("id,order_number,supplier_name,status,order_date,expected_date").eq("company_id",a.companyId).in("branch_id",ops).order("id").range(from,to)),
    admin.from("purchase_orders").select("id",{head:true,count:"exact"}).eq("company_id",a.companyId).in("branch_id",ops)
   ]);
   if(actual.error||actual.count!==orders.length)return purchasingKinds.map(k=>unavailable(k,"Purchase order records could not be verified in full."));
   return purchasingWork(orders,today);
  }catch{return purchasingKinds.map(k=>unavailable(k));}
 }
 async function loadReplenishment(){
  if(!ops.length)return unavailable("replenishment","No authorised operational depot.");
  try{
   // Match the existing inventory API: the active catalogue is company-wide; quantities remain depot-scoped.
   const [items,balances,branches,actualItems,actualBalances]=await Promise.all([
    readAllRows((from,to)=>db.from("stock_items").select("id,part_number,description").eq("company_id",a.companyId).eq("active",true).order("id").range(from,to)),
    readAllRows((from,to)=>db.from("stock_branch_balances").select("id,stock_item_id,branch_id,quantity_in_stock,quantity_reserved,minimum_stock").eq("company_id",a.companyId).in("branch_id",ops).order("id").range(from,to)),
    readAllRows((from,to)=>db.from("company_branches").select("id,name").eq("company_id",a.companyId).in("id",ops).order("id").range(from,to)),
    admin.from("stock_items").select("id",{head:true,count:"exact"}).eq("company_id",a.companyId).eq("active",true),
    admin.from("stock_branch_balances").select("id",{head:true,count:"exact"}).eq("company_id",a.companyId).in("branch_id",ops)
   ]);
   const names=new Map(branches.map(b=>[String(b.id),String(b.name||"Depot")]));
   if(actualItems.error||actualBalances.error||actualItems.count!==items.length||actualBalances.count!==balances.length||names.size!==ops.length||ops.some(id=>!names.has(id))||
    new Set(balances.map(b=>b.stock_item_id+":"+b.branch_id)).size!==balances.length||balances.some(b=>!names.has(String(b.branch_id))))return unavailable("replenishment","Stock or depot balances could not be verified in full.");
   return replenishmentWork(items,balances.map(b=>{const v=availability([b]);return {itemId:String(b.stock_item_id),depot:names.get(String(b.branch_id))!,available:v.available,minimum:v.minimum,valid:v.status!=="unknown"};}));
  }catch{return unavailable("replenishment");}
 }
 let creditCheck:Promise<Set<string>|null>|undefined;
 function loadIssuedCredits(){return creditCheck??=(async()=>{
  try{const rows=await readAllRows((from,to)=>admin.from("finance_credit_notes").select("id,invoice_id").eq("company_id",a.companyId).eq("status","issued").not("invoice_id","is",null).order("id").range(from,to));return new Set(rows.map(r=>String(r.invoice_id)));}
  catch{return null;}
 })();}
 for(const req of requests){
  if(!req||typeof req!=='object')continue;
  const {kind,query,customerId,machineId}=req as Record<string,unknown>;
  if(typeof kind!=='string')continue;
  try{
   if(kind==='ledger'){result.ledger=summarizeInvoices(await load('invoices'),today);continue;}
   if(kind==='unbilled_jobs'){
    const g=(await loadServiceReview()).find(g=>g.kind==='unbilled_jobs')??unavailable('unbilled_jobs','Invoices unavailable.');result.unbilled_jobs={count:g.count,rows:g.rows.map(r=>({id:r.id,job_number:r.label,fault_reported:r.detail})),note:g.note};continue;
   }
   if(kind==='office_work'){
    const [invoiceGroups,jobs,quotes,timesheets,weekly,jobAttention,charges,purchasing,replenishment]=await Promise.all([
      features.has('invoices')?Promise.all([load('invoices'),loadIssuedCredits()]).then(([rows,credits])=>invoiceWork(rows,today,credits)).catch(()=>[unavailable('overdue'),unavailable('invoice_review')]):Promise.resolve([]),
      features.has('jobs')?loadServiceReview():Promise.resolve([]),
      features.has('quotes')?load('quotes').then(rows=>quoteWork(rows,today)).catch(()=>[unavailable('quote_accepted'),unavailable('quote_followup'),unavailable('quote_draft')]):Promise.resolve([]),
      features.has('invoices')?load('assistant_timesheets').then(timesheetWork).catch(()=>unavailable('timesheets')):Promise.resolve(null),
      features.has('invoices')?load('invoices').then(rows=>weeklyInvoices(rows,today)).catch(()=>null):Promise.resolve(null),
      features.has('jobs')?loadJobAttention():Promise.resolve([]),
      features.has('jobs')&&invoicesEnabled?loadChargeReview():Promise.resolve(null),
      features.has('stock')?loadPurchasing():Promise.resolve([]),
      features.has('stock')?loadReplenishment():Promise.resolve(null)
    ]);
    result.office_work={groups:[...invoiceGroups,...jobs,...quotes,...jobAttention,...purchasing,...(charges?[charges]:[]),...(replenishment?[replenishment]:[]),...(timesheets?[timesheets]:[])],weekly};continue;
   }
   if(!Object.prototype.hasOwnProperty.call(specs,kind))continue;
   const table=kind as Table;let data=await load(table);
   if(typeof customerId==='string')data=data.filter(x=>x.customer_id===customerId||table==='customers'&&x.id===customerId);
   if(typeof machineId==='string')data=data.filter(x=>x.machine_id===machineId||table==='machines'&&x.id===machineId);
   const terms=typeof query==='string'?query.toLowerCase().trim().split(/\s+/).filter(Boolean):[];
   const fields=specs[table][1].split(',');
   if(terms.length)data=data.filter(x=>terms.every(t=>fields.some(f=>String(x[f]??'').toLowerCase().includes(t))));
   if(table==='assistant_timesheets'&&req&&typeof req==='object'&&(req as Record<string,unknown>).unlinked===true)data=data.filter(x=>!x.invoice_id);
   data=[...data];
   if(table==='invoices')data.sort((x,y)=>String(y.issue_date??'').localeCompare(String(x.issue_date??''))||String(y.id).localeCompare(String(x.id)));
   if(table==='assistant_timesheets')data.sort((x,y)=>String(y.work_date).localeCompare(String(x.work_date)));
   result[`${kind}_${Object.keys(result).length}`]={count:data.length,rows:data.slice(0,50),truncated:data.length>50,...(table==='invoices'?{summary:summarizeInvoices(data,today)}:{})};
  }catch{result[`${kind}_error`]='Unavailable or incomplete; do not infer zero.';}
 }
 return result;
}
