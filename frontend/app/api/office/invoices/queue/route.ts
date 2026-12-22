import { NextRequest, NextResponse } from "next/server";
import { getOfficeAuth } from "../../_shared";
import { loadEffectiveFeatures } from "@/lib/platform/effective-features";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
import { readAllRows } from "@/lib/stock/read-all";
import { classifyInvoiceQueue, invoiceQueueDepots, invoiceQueueScopeMatches, type InvoiceQueueJob } from "@/lib/service/office-review";

export const dynamic="force-dynamic";
export const runtime="nodejs";
const headers={"Cache-Control":"private, no-store"};
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers});
const cap=5000;
type Related={company_id?:string;business_name?:string;contact_name?:string;make?:string;model?:string;registration?:string};
function related(value:unknown,companyId:string):Related|null{
 const r=Array.isArray(value)?value.length===1?value[0]:null:value;
 return r&&typeof r==="object"&&r.company_id===companyId?r as Related:null;
}

export async function GET(request:NextRequest){
 try{
  const auth=await getOfficeAuth();
  if(!auth.user)return reply({error:"Sign in to review completed jobs."},401);
  if(!auth.canInvoice)return reply({error:"You do not have permission to prepare invoices."},403);
  const scope={companyId:auth.companyId,branchId:auth.branchId,financeBranchId:auth.financeBranchId};
  const params=request.nextUrl.searchParams;
  if(!invoiceQueueScopeMatches(scope,{companyId:params.get("companyId"),branchId:params.get("branchId"),financeBranchId:params.get("financeBranchId")}))return reply({error:"The company or depot changed. Reopen the invoice queue."},409);
  const depots=invoiceQueueDepots(auth.branchIds,auth.financeBranchIds);
  if(!depots.length)return reply({error:"Select matching authorised operational and finance depots to prepare invoices."},403);
  const admin=createSupabaseAdmin(),company=auth.companyId,asOf=new Date().toISOString();
  const features=await loadEffectiveFeatures(admin,company);
  if(!features.enabledFeatures.includes("invoices")||!features.enabledFeatures.includes("jobs"))return reply({error:"Jobs and Invoices must both be enabled."},403);
  // A scoped exact count stops an oversized or incomplete history becoming a misleading queue.
  const actualJobs=await admin.from("jobs").select("id",{head:true,count:"exact"}).eq("company_id",company).eq("status","completed").in("branch_id",depots);
  if(actualJobs.error||actualJobs.count===null)return reply({error:"Unable to verify the completed-job count."},409);
  if(actualJobs.count>cap)return reply({error:"More than 5,000 completed jobs in this scope. Select a specific depot or use the individual job invoice workflow."},409);
  const jobs=await readAllRows((from,to)=>auth.supabase.from("jobs").select("id,branch_id,job_number,status,invoice_status,priority,fault_reported,completed_date,opened_date,created_at,customer_id,customers(company_id,business_name,contact_name),machines(company_id,make,model,registration)").eq("company_id",company).eq("status","completed").in("branch_id",depots).order("id").range(from,to),cap,500);
  if(actualJobs.count!==jobs.length)return reply({error:"Completed jobs could not be verified in full. Refresh after checking access."},409);
  const rows:InvoiceQueueJob[]=jobs.map(job=>{
   const customer=related(job.customers,company),machine=related(job.machines,company);
   return {...job,customerName:customer?.business_name||customer?.contact_name||"",machineName:machine?[machine.make,machine.model,machine.registration].filter(Boolean).join(" · "):""} as InvoiceQueueJob;
  });
  const ids=new Set(rows.map(j=>j.id));
  const [completions,actualCompletions]=await Promise.all([
   readAllRows((from,to)=>auth.supabase.from("job_completions").select("id,job_id,status,jobs!inner(id,company_id,branch_id,status)").eq("company_id",company).eq("jobs.company_id",company).eq("jobs.status","completed").in("jobs.branch_id",depots).order("id").range(from,to),cap,500),
   admin.from("job_completions").select("id,jobs!inner(id)",{head:true,count:"exact"}).eq("company_id",company).eq("jobs.company_id",company).eq("jobs.status","completed").in("jobs.branch_id",depots)
  ]);
  if(actualCompletions.error||actualCompletions.count!==completions.length)return reply({error:"Completion records could not be verified in full."},409);
  // Only the presence of a non-void linked invoice matters. Check even if
  // its depot differs from the job; never return the other invoice details.
  // Batch IDs to keep request URLs bounded rather than scanning every invoice.
  const chunks:string[][]=[];const allIds=[...ids];
  for(let i=0;i<allIds.length;i+=100)chunks.push(allIds.slice(i,i+100));
  const linked=new Set<string>();
  for(let i=0;i<chunks.length;i+=4){
   const batch=await Promise.all(chunks.slice(i,i+4).map(async chunk=>{
    const [found,count]=await Promise.all([
     readAllRows((from,to)=>admin.from("invoices").select("id,job_id").eq("company_id",company).in("job_id",chunk).or("status.is.null,status.neq.void").order("id").range(from,to),cap,500),
     admin.from("invoices").select("id",{head:true,count:"exact"}).eq("company_id",company).in("job_id",chunk).or("status.is.null,status.neq.void")
    ]);
    if(count.error||count.count!==found.length||new Set(found.map(r=>r.id)).size!==found.length||found.some(r=>!chunk.includes(String(r.job_id))))throw new Error("Incomplete linked-invoice check");
    return found.map(r=>String(r.job_id));
   }));
   for(const id of batch.flat())linked.add(id);
  }
  const queue=classifyInvoiceQueue(rows,completions,linked,depots);
  if(!queue)return reply({error:"Jobs, reviews or invoice links could not be matched reliably. Refresh the queue."},409);
  return reply({scope,asOf,...queue});
 }catch{return reply({error:"Invoice preparation queue is unavailable. Narrow the scope or review an individual job."},409);}
}
