import { NextResponse } from "next/server";
import { getOfficeAuth } from "../_shared";
import { reviewStatuses, reviewStatus } from "@/lib/service/office-review";
import { requireApiModule } from "@/lib/modules/api-access";

export const dynamic="force-dynamic";
export const runtime="nodejs";
const CAP=200;
const headers={"Cache-Control":"no-store"};
type Customer={id:string;company_id:string;business_name:string|null;contact_name:string|null;phone:string|null;email:string|null};
type Machine={id:string;company_id:string;make:string|null;model:string|null;registration:string|null;serial_number:string|null;machine_hours:number|null};
type Job={id:string;company_id:string;branch_id:string;job_number:string;status:string;priority:string;fault_reported:string|null;invoice_status:string|null;customers:Customer|Customer[]|null;machines:Machine|Machine[]|null};
const related=<T,>(item:T|T[]|null)=>Array.isArray(item)?item[0]??null:item;

export async function GET(){
 const gate=await requireApiModule("jobs");if(gate)return gate;
 try{
  const auth=await getOfficeAuth();
  if(!auth.user)return NextResponse.json({error:auth.error},{status:401});
  if(!auth.canReview)return NextResponse.json({error:"You do not have permission to view the completion queue."},{status:403});
  const counts={submitted:0,approved:0,rejected:0},loadedCounts={...counts};
  const base={companyId:auth.companyId,branchId:auth.branchId,canDecide:auth.canDecide,reviewer:{id:auth.user.id,fullName:auth.fullName,email:auth.email,role:auth.role}};
  if(!auth.branchIds.length)return NextResponse.json({...base,counts,loadedCounts,completions:[]},{headers});
  // Exact per-state counts; bounded rows and embedded, inner-joined scoped job records.
  const results=await Promise.all(reviewStatuses.map(status=>auth.supabase.from("job_completions")
   .select(`id,job_id,technician_name,status,submitted_at,jobs!inner(id,company_id,branch_id,job_number,status,priority,fault_reported,invoice_status,customers(id,company_id,business_name,contact_name,phone,email),machines(id,company_id,make,model,registration,serial_number,machine_hours))`,{count:"exact"})
   .eq("company_id",auth.companyId).eq("jobs.company_id",auth.companyId).in("jobs.branch_id",auth.branchIds).eq("status",status)
   .order("submitted_at",{ascending:status==="submitted",nullsFirst:false}).order("id").limit(CAP)));
  const completions=[];
  for(let i=0;i<reviewStatuses.length;i++){
   const state=reviewStatuses[i],res=results[i];
   if(res.error||res.count===null)throw new Error("Unable to verify completion queue counts.");
   counts[state]=res.count;
   for(const row of res.data??[]){
    const job=related(row.jobs) as unknown as Job|null;
    if(!job||job.company_id!==auth.companyId||!auth.branchIds.includes(job.branch_id)||reviewStatus(row.status)!==state)continue;
    const c=related(job.customers),m=related(job.machines);
    const customer=c?.company_id===auth.companyId?{id:c.id,name:c.business_name||c.contact_name||"Unnamed customer",contactName:c.contact_name??"",phone:c.phone??"",email:c.email??""}:null;
    const machine=m?.company_id===auth.companyId?{id:m.id,displayName:[m.make,m.model].filter(Boolean).join(" ")||"Machine",registration:m.registration??"",serialNumber:m.serial_number??"",machineHours:m.machine_hours}:null;
    completions.push({completionId:row.id,completionStatus:state,jobId:job.id,jobNumber:job.job_number,jobStatus:job.status,priority:job.priority,faultReported:job.fault_reported??"",invoiceStatus:job.invoice_status??"",technicianName:row.technician_name??"",submittedAt:row.submitted_at,customer,machine});
    loadedCounts[state]++;
   }
  }
  return NextResponse.json({...base,counts,loadedCounts,completions},{headers});
 }catch(error){console.error("Completion queue failed:",error);return NextResponse.json({error:"Unable to load the completion queue. Refresh or check company permissions."},{status:500});}
}
