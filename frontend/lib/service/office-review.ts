// Pure office-workflow rules. Database access and authorization stay server-side.
export const reviewStatuses=["submitted","approved","rejected"] as const;
export type ReviewStatus=(typeof reviewStatuses)[number];
export function normaliseOfficeStatus(value:unknown){return String(value??"").trim().toLowerCase().replace(/[\s-]+/g,"_");}
export function reviewStatus(value:unknown):ReviewStatus|null{
 const status=normaliseOfficeStatus(value);return reviewStatuses.includes(status as ReviewStatus)?status as ReviewStatus:null;
}
export function officeRights(role:string,permissions:readonly string[],operationsScope:string){
 const office=["company_admin","administrator","service_manager","office"].includes(role);
 const restricted=["technician","apprentice","read_only"].includes(role)||operationsScope==="own_jobs";
 const canDecide=!restricted&&(office||permissions.includes("jobs.review")||permissions.includes("jobs.edit"));
 const canReview=!["technician","apprentice"].includes(role)&&operationsScope!=="own_jobs"&&(canDecide||permissions.includes("invoices.view")||permissions.includes("invoices.manage"));
 return {canDecide,canReview,canInvoice:!restricted&&(office||permissions.includes("invoices.manage"))};
}
export function officeBranchIds(active:string|null,allowed:readonly string[]){
 return active?(allowed.includes(active)?[active]:[]):[...new Set(allowed.filter(Boolean))];
}
export function reviewStage(completion:unknown,job:unknown,invoice:unknown){
 const status=reviewStatus(completion);
 if(status==="submitted")return "review";
 if(status==="rejected")return "correction";
 if(status==="approved")return normaliseOfficeStatus(job)==="completed"&&normaliseOfficeStatus(invoice)==="ready"?"invoice_ready":"approved_other";
 return "unknown";
}
export function isInvoiceStatusEditable(status:unknown){
 return ["","not_ready","ready"].includes(normaliseOfficeStatus(status));
}
export function reviewDecisionBlock(input:{completion:unknown;job:unknown;invoice:unknown;hasInvoice:boolean;runningLabour:boolean}){
 if(reviewStatus(input.completion)!=="submitted")return "Only submitted completions may be reviewed.";
 if(normaliseOfficeStatus(input.job)!=="completed")return "The job is not recorded as completed. Reconcile the job record before reviewing.";
 if(!isInvoiceStatusEditable(input.invoice)||input.hasInvoice)return "An invoice exists or the job has progressed beyond review. Reconcile it before changing the completion.";
 if(input.runningLabour)return "Stop running labour timers before reviewing the completion.";
 return "";
}
export function invoiceReviewBlock(completion:unknown){
 // null is an explicit verified absence, not an unavailable or unfinished submission.
 return completion===null||reviewStatus(completion)==="approved"?"":"The technician's completion must be approved in Office review before invoicing.";
}
export function sameVersion(current:unknown,expected:unknown){
 if(typeof current!=="string"||typeof expected!=="string")return false;
 // Compare the exact database representation, including fractional seconds.
 return current===expected&&Number.isFinite(Date.parse(current));
}
export function safePhotoPath(path:unknown,companyId:string,jobId:string){
 if(typeof path!=="string")return false;
 const parts=path.split("/");
 return parts.length===3&&parts[0]===companyId&&parts[1]===jobId&&!!parts[2]&&parts[2]!=="."&&parts[2]!==".."&&!/[\\%?#]/.test(parts[2]);
}
export function safeSignatureData(value:unknown){
 return typeof value==="string"&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)?value:"";
}

// Shared invoice queue: a candidate is permission-scoped and unlinked, not yet
// a confirmed billable invoice. Final preview/create still rechecks everything.
export type InvoiceQueueScope={companyId:string;branchId:string|null;financeBranchId:string|null};
export type InvoiceQueueJob={id:string;branch_id:string;job_number:string|null;status:string;invoice_status:string|null;priority:string|null;fault_reported:string|null;completed_date:string|null;opened_date:string|null;created_at:string;customerName?:string;machineName?:string;customer_id:string|null};
export type InvoiceQueueCompletion={id:string;job_id:string;status:string|null};
export type InvoiceQueueEntry={id:string;branchId:string;jobNumber:string;customerName:string;machineName:string;fault:string;priority:string;completedDate:string|null;sortDate:string|null;kind:"ready"|"exception";reason:string;completionId:string|null};
export type InvoiceQueueData={entries:InvoiceQueueEntry[];counts:{ready:number;exception:number;linked:number};checked:number};
export type InvoiceQueueResponse=InvoiceQueueData&{scope:InvoiceQueueScope;asOf:string};
export function invoiceQueueDepots(operational:readonly string[],finance:readonly string[]){
 const allowed=new Set(finance);return [...new Set(operational.filter(id=>!!id&&allowed.has(id)))];
}
export function invoiceQueueScopeMatches(scope:InvoiceQueueScope,requested:{companyId:string|null;branchId:string|null;financeBranchId:string|null}){
 return requested.companyId===scope.companyId&&requested.branchId!==null&&requested.financeBranchId!==null&&requested.branchId===(scope.branchId??"")&&requested.financeBranchId===(scope.financeBranchId??"");
}
function queueDate(value:string|null|undefined){
 const date=value?.slice(0,10)??"",d=new Date(date+"T00:00:00Z");
 return /^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===date?date:null;
}
export function classifyInvoiceQueue(jobs:readonly InvoiceQueueJob[],completions:readonly InvoiceQueueCompletion[],linkedJobIds:ReadonlySet<string>|null,depots:readonly string[]):InvoiceQueueData|null{
 if(linkedJobIds===null||!depots.length)return null;
 const allowed=new Set(depots),ids=new Set(jobs.map(job=>job.id));
 if(ids.has("")||ids.size!==jobs.length||jobs.some(job=>!allowed.has(job.branch_id)||normaliseOfficeStatus(job.status)!=="completed"))return null;
 if([...linkedJobIds].some(id=>!ids.has(id)))return null;
 const byJob=new Map<string,InvoiceQueueCompletion>(),completionIds=new Set<string>();
 for(const c of completions){
  if(!c.id||completionIds.has(c.id)||!ids.has(c.job_id)||byJob.has(c.job_id))return null;
  byJob.set(c.job_id,c);completionIds.add(c.id);
 }
 const entries:InvoiceQueueEntry[]=[],counts={ready:0,exception:0,linked:0};
 for(const job of jobs){
  if(linkedJobIds.has(job.id)){counts.linked++;continue;}
  const completion=byJob.get(job.id),stage=reviewStatus(completion?.status);
  let reason="";
  if(!isInvoiceStatusEditable(job.invoice_status))reason="Invoice marker has progressed; no non-void linked invoice found.";
  else if(completion&&stage!=="approved")reason=stage==="submitted"?"Technician completion awaiting approval.":stage==="rejected"?"Technician completion returned for correction.":"Completion status needs reconciliation.";
  else if(completion&&normaliseOfficeStatus(job.invoice_status)!=="ready")reason="Approved completion and invoice-ready marker disagree.";
  else if(!job.customer_id)reason="Customer is not linked to this job.";
  const kind=reason?"exception":"ready";counts[kind]++;
  entries.push({id:job.id,branchId:job.branch_id,jobNumber:job.job_number?.trim()||"Job",customerName:job.customerName?.trim()||"Customer not available",machineName:job.machineName?.trim()||"",fault:job.fault_reported?.trim()||"",priority:normaliseOfficeStatus(job.priority),completedDate:queueDate(job.completed_date),sortDate:queueDate(job.completed_date)??queueDate(job.opened_date)??queueDate(job.created_at),kind,reason:reason||(completion?"Approved completion · invoice-ready marker":"Manually completed job · no technician submission"),completionId:completion?.id??null});
 }
 return {entries,counts,checked:jobs.length};
}
const urgentInvoice=(priority:string)=>["emergency","critical","urgent","high"].includes(priority);
export function orderedInvoiceQueue(entries:readonly InvoiceQueueEntry[],sort:"priority"|"oldest"|"newest"="priority"){
 return [...entries].sort((a,b)=>(sort==="priority"?Number(urgentInvoice(b.priority))-Number(urgentInvoice(a.priority)):0)||((a.sortDate===null)!==(b.sortDate===null)?a.sortDate===null?1:-1:sort==="newest"?(b.sortDate??"").localeCompare(a.sortDate??""):(a.sortDate??"").localeCompare(b.sortDate??""))||a.id.localeCompare(b.id));
}
export function nextInvoiceCandidate(entries:readonly InvoiceQueueEntry[],currentId:string|null,excluded:ReadonlySet<string>){
 const index=entries.findIndex(e=>e.id===currentId);
 const order=index<0?entries:[...entries.slice(index+1),...entries.slice(0,index)];
 return order.find(e=>e.kind==="ready"&&!excluded.has(e.id))?.id??null;
}
// A queue response is only accepted when its scope, count and row identities agree.
export function verifiedInvoiceQueueResponse(value:unknown,scope:InvoiceQueueScope):value is InvoiceQueueResponse{
 if(!value||typeof value!=="object")return false;
 const r=value as InvoiceQueueResponse;
 if(!r.scope||r.scope.companyId!==scope.companyId||r.scope.branchId!==scope.branchId||r.scope.financeBranchId!==scope.financeBranchId||!Array.isArray(r.entries)||!r.counts||typeof r.asOf!=="string"||!Number.isFinite(Date.parse(r.asOf)))return false;
 if(![r.checked,r.counts.ready,r.counts.exception,r.counts.linked].every(n=>Number.isSafeInteger(n)&&n>=0)||r.checked!==r.counts.ready+r.counts.exception+r.counts.linked||r.entries.length!==r.counts.ready+r.counts.exception)return false;
 return r.entries.every(e=>e&&typeof e.id==="string"&&!!e.id&&(e.kind==="ready"||e.kind==="exception")&&(!scope.branchId||e.branchId===scope.branchId)&&(!scope.financeBranchId||e.branchId===scope.financeBranchId)&&[e.branchId,e.jobNumber,e.customerName,e.machineName,e.fault,e.priority,e.reason].every(s=>typeof s==="string")&&(e.completedDate===null||typeof e.completedDate==="string")&&(e.sortDate===null||typeof e.sortDate==="string")&&(e.completionId===null||typeof e.completionId==="string"))&&new Set(r.entries.map(e=>e.id)).size===r.entries.length&&r.entries.filter(e=>e.kind==="ready").length===r.counts.ready;
}
