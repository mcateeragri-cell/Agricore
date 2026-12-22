// Deterministic office review logic. No model call, message delivery or financial writes.
export const approvalWindowMs=15*60*1000;
export function approvalStatus(status:string,createdAt:string,now=Date.now()){
 const created=Date.parse(createdAt);return status==='pending'&&(!Number.isFinite(created)||created+approvalWindowMs<=now)?'expired':status;
}
export function sameActionScope(payload:unknown,ops:string|null,finance:string|null){if(!payload||typeof payload!=='object')return false;const p=payload as Record<string,unknown>;return p.branchId===ops&&p.financeBranchId===finance;}
export function writesAllowed(flag:string|undefined){return flag==='true';}
export function canonicalPreview(value:unknown):string{if(value===null||typeof value!=='object')return JSON.stringify(value)??'null';if(Array.isArray(value))return '['+value.map(canonicalPreview).join(',')+']';return '{'+Object.entries(value as Record<string,unknown>).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([key,v])=>JSON.stringify(key)+':'+canonicalPreview(v)).join(',')+'}';}
export function dayOffset(today:string,days:number){const date=new Date(today+'T00:00:00Z');date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10);}
function dateOnly(value:unknown){const s=String(value??'');if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;const d=new Date(s+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s?s:null;}
function cents(value:unknown){if(value==null||String(value).trim()==='')return null;const n=Number(value),c=Math.round(n*100);return Number.isFinite(n)&&Number.isSafeInteger(c)&&Math.abs(n*100-c)<0.0001?c:null;}
export type RecordRow=Record<string,unknown>;
export type WorkKind='overdue'|'invoice_review'|'unbilled_jobs'|'completion_review'|'completion_correction'|'billing_check'|'quote_followup'|'quote_accepted'|'quote_draft'|'timesheets'|'charge_review'|'stale_jobs'|'waiting_parts'|'waiting_customer'|'late_orders'|'order_followup'|'draft_orders'|'replenishment';
export type WorkRow={id:string;label:string;detail:string;date:string|null;amount?:number;reminder?:boolean;quoteFollowup?:boolean;purchaseFollowup?:boolean;jobId?:string;attention?:boolean;priority?:string};
export type WorkGroup={kind:WorkKind;count:number;rows:WorkRow[];note:string};
export type WorkSection=WorkGroup|{kind:WorkKind;count:null;rows:[];note:string};
const text=(v:unknown,fallback='')=>typeof v==='string'&&v.trim()?v.trim():fallback;
const entityId=(r:RecordRow)=>text(r.id);
const urgent=(value:unknown)=>["emergency","critical","urgent","high"].includes(String(value??"").toLowerCase());
const group=(kind:WorkKind,rows:WorkRow[],note:string):WorkGroup=>({kind,count:rows.length,rows:rows.sort((a,b)=>Number(urgent(b.priority))-Number(urgent(a.priority))||(a.date??'9999').localeCompare(b.date??'9999')||a.id.localeCompare(b.id)).slice(0,50),note});
export function unavailable(kind:WorkKind,note='Review unavailable; no zero count has been assumed.'):WorkSection{return {kind,count:null,rows:[],note};}
export function receivableBalance(row:RecordRow){if(!['approved','sent','part_paid','overdue'].includes(String(row.status)))return null;const total=cents(row.total),paid=cents(row.amount_paid??0);if(total===null||paid===null||total<0||paid<0)return null;return Math.max(0,total-paid)/100;}
export function invoiceWork(rows:RecordRow[],today:string,issuedCredits?:ReadonlySet<string>|null){
 const overdue:WorkRow[]=[],review:WorkRow[]=[];let invalid=false;
 for(const r of rows){const id=entityId(r),status=text(r.status),label=text(r.invoice_number,'Invoice'),detail=text(r.customer_name,'Customer');if(!id)continue;const due=dateOnly(r.due_date),issued=dateOnly(r.issue_date),balance=receivableBalance(r);
  if(['approved','sent','part_paid','overdue'].includes(status)&&balance===null)invalid=true;
  if(balance!==null&&balance>0&&due&&due<today){
   const creditBlocked=issuedCredits===null||issuedCredits?.has(id)===true;
   overdue.push({id,label,detail:detail+(creditBlocked?(issuedCredits===null?' · credit check unavailable':' · issued credit note; review balance'):'')+(status==='approved'?' · approved, delivery unverified':''),date:due,amount:balance,reminder:['sent','part_paid','overdue'].includes(status)&&!creditBlocked,attention:creditBlocked});
  }
  if(['draft','approved'].includes(status))review.push({id,label,detail:`${detail} · ${status}`,date:issued,...(cents(r.total)!==null?{amount:cents(r.total)!/100}:{})});
 }
 return [invalid?unavailable('overdue','Some invoice balances are invalid; overdue review requires checking the ledger.'):group('overdue',overdue,'Invoice ledger balances before separately recorded credits. Reminder drafts are blocked when an issued credit note exists or the credit check is unavailable. Review the customer record before contacting them.'),group('invoice_review',review,'Draft and approved invoices awaiting review. Approved does not establish that an email was sent.')];
}
export function jobWork(jobs:RecordRow[],linkedJobIds:Set<string>){return group('unbilled_jobs',jobs.filter(j=>j.status==='completed'&&entityId(j)&&!linkedJobIds.has(entityId(j))).map(j=>({id:entityId(j),label:text(j.job_number,'Job'),detail:`${text(j.fault_reported,'Completed job')} · ${j.invoice_status==='ready'?'Marked ready':'Check job readiness'}`,date:dateOnly(j.completed_date)??dateOnly(j.created_at&&String(j.created_at).slice(0,10))})), 'Completed jobs without a non-void linked invoice in authorised finance depots. Standalone invoices can still exist; inspect labour, parts and timers before billing.');}
export function quoteWork(rows:RecordRow[],today:string){const follow:WorkRow[]=[],accepted:WorkRow[]=[],drafts:WorkRow[]=[];for(const q of rows){if(!entityId(q))continue;const status=text(q.status),quoteDate=dateOnly(q.quote_date),expiry=dateOnly(q.expiry_date);const item={id:entityId(q),label:text(q.quote_number,'Quote'),detail:text(q.title,'Quote')+(expiry&&expiry<today?' · past expiry date':''),date:quoteDate,...(cents(q.total)!==null?{amount:cents(q.total)!/100}:{})};if(['sent','viewed'].includes(status))follow.push({...item,quoteFollowup:(!q.expiry_date||!!expiry)&&(!expiry||expiry>=today)});if(status==='accepted')accepted.push(item);if(status==='draft')drafts.push(item);}return [group('quote_accepted',accepted,'Accepted quotes to review for conversion or fulfilment.'),group('quote_followup',follow,'Sent or viewed quotes with no recorded acceptance. Check expiry and customer response.'),group('quote_draft',drafts,'Quotes currently marked draft; review before sending.')];}
export function timesheetWork(rows:RecordRow[]){return group('timesheets',rows.filter(r=>!r.invoice_id&&entityId(r)).map(r=>({id:entityId(r),label:text(r.work_date,'Timesheet'),detail:`${text(r.description,'Recorded labour')} · ${String(r.hours??'—')} hours`,date:dateOnly(r.work_date)})),'Company-wide subcontract timesheets without an invoice link. Batch invoicing remains disabled until linking is atomic.');}
export function weeklyInvoices(rows:RecordRow[],today:string){const from=dayOffset(today,-6);let issued=0,issuedCount=0,paid=0,paidCount=0;for(const r of rows){const date=dateOnly(r.issue_date),paidDate=dateOnly(typeof r.paid_at==='string'?r.paid_at.slice(0,10):null),s=String(r.status);if(!['draft','void','approved','sent','part_paid','overdue','paid'].includes(s))return null;if(!['draft','void'].includes(s)&&date&&date>=from&&date<=today){const value=cents(r.total);if(value===null)return null;issued+=value;issuedCount++;}if(s==='paid'&&paidDate&&paidDate>=from&&paidDate<=today){const value=cents(r.amount_paid??r.total);if(value===null)return null;paid+=value;paidCount++;}}
 return {from,to:today,issued:issued/100,issuedCount,paid:paid/100,paidCount,note:'Invoice issue dates and fully-paid dates in the last seven calendar days; not bank receipts, revenue or profit.'};}
export function makeReminder(row:RecordRow,companyName:string,currency:string,today:string){const due=dateOnly(row.due_date),balance=receivableBalance(row);if(!['sent','part_paid','overdue'].includes(String(row.status))||!due||due>=today||balance===null||balance<=0||!text(row.invoice_number)||!text(companyName)||!/^([A-Z]{3})$/.test(currency))return null;let amount:string;try{amount=new Intl.NumberFormat('en-GB',{style:'currency',currency}).format(balance);}catch{return null;}const reference=text(row.invoice_number),customer=text(row.customer_name,'there');return {subject:`Payment reminder – ${reference}`,body:`Hello ${customer},\n\nJust a friendly reminder regarding invoice ${reference}, which was due on ${due}. Our records currently show an outstanding balance of ${amount}.\n\nIf payment has already been made, thank you and please disregard this reminder. Otherwise, we would appreciate an update on when we can expect payment. If there is anything you would like to discuss regarding the invoice, please let us know.\n\nKind regards,\n${companyName}`,amount:balance,dueDate:due,reference};}
export function companyCalendarDay(now:Date,timezone:string|null|undefined){try{const parts=new Intl.DateTimeFormat('en-GB',{timeZone:timezone||'UTC',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);const get=(type:string)=>parts.find(p=>p.type===type)?.value??'';return `${get('year')}-${get('month')}-${get('day')}`;}catch{return now.toISOString().slice(0,10);}}
export function makeQuoteFollowup(row:RecordRow,companyName:string,today:string){const reference=text(row.quote_number),expiry=dateOnly(row.expiry_date);if(!reference||!text(companyName)||!['sent','viewed'].includes(String(row.status))||(row.expiry_date&&!expiry)||(expiry&&expiry<today))return null;return {reference,subject:`Following up on quote ${reference}`,body:`Hello,\n\nI hope you are well. I just wanted to follow up on quote ${reference}${text(row.title)?` (${text(row.title)})`:''} and check whether you have had a chance to review it.\n\nIf you have any questions or need to discuss the work, please get in touch. We would be happy to help.\n\nKind regards,\n${companyName}`};}

const serviceKinds=["completion_review","completion_correction","unbilled_jobs","billing_check"] as const;
export function unavailableServiceWork(invoicesEnabled:boolean,note?:string):WorkSection[]{
  return serviceKinds.filter(k=>invoicesEnabled||k==="completion_review"||k==="completion_correction").map(k=>unavailable(k,note));
}
const norm=(value:unknown)=>String(value??"").trim().toLowerCase().replace(/[\s-]+/g,"_");
export function serviceOfficeWork(jobs:RecordRow[],completions:RecordRow[],linkedJobIds:ReadonlySet<string>|null,financeDepots:ReadonlySet<string>,invoicesEnabled:boolean):WorkSection[]{
 const byJob=new Map<string,RecordRow>();
 const jobIds=new Set(jobs.map(entityId));
 if(jobIds.has("")||jobIds.size!==jobs.length)return unavailableServiceWork(invoicesEnabled,"Job rows are incomplete or duplicated; refresh before reviewing.");
 for(const row of completions){
  const jobId=text(row.job_id);
  if(!jobId||!entityId(row)||!jobIds.has(jobId)||byJob.has(jobId))return unavailableServiceWork(invoicesEnabled,"Completion rows could not be matched uniquely to scoped jobs; review directly.");
  byJob.set(jobId,row);
 }
 const review:WorkRow[]=[],corrections:WorkRow[]=[],ready:WorkRow[]=[],checks:WorkRow[]=[];
 for(const job of jobs){
  const id=entityId(job),completion=byJob.get(id),status=norm(job.status),invoiceStatus=norm(job.invoice_status),completionStatus=norm(completion?.status),linked=linkedJobIds?.has(id)===true,editable=["","not_ready","ready"].includes(invoiceStatus);
  const label=text(job.job_number,"Job"),detail=text(job.fault_reported,"Job record"),priority=text(job.priority);
  const submittedDate=dateOnly(typeof completion?.submitted_at==="string"?completion.submitted_at.slice(0,10):null),jobDate=dateOnly(typeof job.created_at==="string"?job.created_at.slice(0,10):null);
  const base={label,jobId:id,priority,date:submittedDate??jobDate};
  if(completion&&completionStatus==="submitted"){
   const attention=status!=="completed"||linked||!editable;
   review.push({...base,id:entityId(completion),detail:detail+(attention?" · job or invoice state needs reconciliation":" · technician submission awaiting review"),attention});
   continue;
  }
  if(completion&&completionStatus==="rejected"){
   if(!["cancelled","canceled","void","closed","invoiced"].includes(status))corrections.push({...base,id:entityId(completion),detail:detail+" · returned for correction",attention:linked});
   continue;
  }
  if(!invoicesEnabled||linkedJobIds===null||status!=="completed"||linked)continue;
  let reason="";
  if(!financeDepots.has(text(job.branch_id)))reason="Select the matching finance depot";
  else if(!editable)reason="Invoice marker has progressed but no linked invoice found";
  else if(completion&&completionStatus!=="approved")reason="Completion not approved; check the submission";
  else if(completion&&invoiceStatus!=="ready")reason="Approved completion and invoice-ready marker disagree";
  if(reason)checks.push({...base,id,detail:detail+" · "+reason,attention:true});
  else ready.push({...base,id,detail:detail+(completion?" · approved and marked ready":" · no technician submission; manual job"),attention:false});
 }
 const result:WorkSection[]=[
  group("completion_review",review,"Technician submissions awaiting a decision. Open the review to inspect evidence, labour and parts; approval is never automatic."),
  group("completion_correction",corrections,"Returned submissions still on active jobs. Follow up with the engineer; nothing is rescheduled automatically.")
 ];
 if(invoicesEnabled){
  result.push(linkedJobIds===null?unavailable("unbilled_jobs","Linked invoices could not be verified; no billing candidates assumed."):group("unbilled_jobs",ready,"Approved invoice-ready submissions or manually completed jobs with a verified absence of a submission and no non-void linked invoice anywhere in the company. Invoice preparation rechecks customer, timers, charges and permissions; this is not a guaranteed billable amount."));
  result.push(linkedJobIds===null?unavailable("billing_check","Linked invoices could not be verified."):group("billing_check",checks,"Completed jobs requiring a depot, submission or invoice-marker check. Open the job card rather than creating an invoice."));
 }
 return result;
}

// Proactive checks use recorded states only. They are not write instructions or estimates of lost revenue.
const distinctIds=(rows:readonly RecordRow[])=>rows.every(r=>!!entityId(r))&&new Set(rows.map(entityId)).size===rows.length;
export const jobAttentionKinds=["stale_jobs","waiting_parts","waiting_customer"] as const;
export const purchasingKinds=["late_orders","order_followup","draft_orders"] as const;
export function jobAttentionWork(jobs:RecordRow[],today:string,timezone?:string|null):WorkSection[]{
 const cutoff=dayOffset(today,-7),stale:WorkRow[]=[],parts:WorkRow[]=[],customers:WorkRow[]=[];
 if(!distinctIds(jobs))return jobAttentionKinds.map(k=>unavailable(k,"Job rows could not be verified uniquely."));
 let undated=false;
 for(const j of jobs){
  const status=norm(j.status);
  if(!["open","in_progress","waiting_parts","waiting_customer"].includes(status))continue;
  const updated=typeof j.updated_at==="string"&&Number.isFinite(Date.parse(j.updated_at))&&dateOnly(j.updated_at.slice(0,10))?companyCalendarDay(new Date(j.updated_at),timezone):null;
  const base={id:entityId(j),jobId:entityId(j),label:text(j.job_number,"Job"),priority:text(j.priority),date:updated,detail:text(j.fault_reported,"Job record")};
  if(status==="waiting_parts")parts.push({...base,detail:base.detail+" · Waiting for parts"});
  else if(status==="waiting_customer")customers.push({...base,detail:base.detail+" · Waiting for customer"});
  else if(!updated||updated>today)undated=true;
  else if(updated<=cutoff)stale.push({...base,detail:base.detail+" · "+status.replaceAll("_"," ")+" · No recorded job-card update in 7+ calendar days"});
 }
 return [
  undated?unavailable("stale_jobs","One or more open or in-progress jobs lack a valid update date. Review the register."):group("stale_jobs",stale,"Open or in-progress jobs whose job card was last updated at least seven calendar days ago. Other records such as labour may have changed; this is not a missed appointment or a measure of technician activity."),
  group("waiting_parts",parts,"Jobs currently recorded as waiting for parts. Check orders and availability before rescheduling."),
  group("waiting_customer",customers,"Jobs currently recorded as waiting for a customer decision or response.")
 ];
}
export function purchasingWork(orders:RecordRow[],today:string):WorkSection[]{
 if(!distinctIds(orders))return purchasingKinds.map(k=>unavailable(k,"Purchase order rows could not be verified uniquely."));
 const late:WorkRow[]=[],follow:WorkRow[]=[],draft:WorkRow[]=[];
 for(const po of orders){
  const status=norm(po.status),expected=dateOnly(po.expected_date),ordered=dateOnly(po.order_date);
  const base={id:entityId(po),label:text(po.order_number,"Purchase order"),detail:text(po.supplier_name,"Supplier")+" · "+status.replaceAll("_"," ")};
  if(status==="draft")draft.push({...base,date:ordered});
  else if(["ordered","part_received"].includes(status)){
   if(expected&&expected<today)late.push({...base,date:expected,attention:true,purchaseFollowup:!!text(po.order_number)&&!!text(po.supplier_name)});
   else if(!expected)follow.push({...base,date:ordered,detail:base.detail+" · No valid expected delivery date",attention:true,purchaseFollowup:!!text(po.order_number)&&!!text(po.supplier_name)});
  }
 }
 return [
  group("late_orders",late,"Ordered or part-received orders past their recorded expected delivery date. Confirm with the supplier; no receipt or order is changed."),
  group("order_followup",follow,"Ordered or part-received orders without a valid expected delivery date. Confirm an ETA."),
  group("draft_orders",draft,"Purchase orders recorded as draft; review whether they are still needed before placing an order.")
 ];
}
function nonnegative(value:unknown){
 if(typeof value!=="number"&&typeof value!=="string"||typeof value==="string"&&!/^\d+(?:\.\d+)?$/.test(value.trim()))return null;
 const n=Number(value);return Number.isFinite(n)&&n>=0?n:null;
}
export function chargeReview(candidates:WorkSection,labour:RecordRow[],parts:RecordRow[]):WorkSection{
 if(candidates.kind!=="unbilled_jobs"||candidates.count===null||candidates.count!==candidates.rows.length)
  return unavailable("charge_review","All billing candidates must be loaded and verified; narrow the operational and finance depot scope.");
 const ids=new Set(candidates.rows.map(r=>r.id));
 if(ids.size!==candidates.rows.length||!distinctIds(labour)||!distinctIds(parts)||[...labour,...parts].some(r=>!ids.has(text(r.job_id))))
  return unavailable("charge_review","Charge rows could not be matched uniquely to scoped billing candidates.");
 const byJob=new Map<string,{labour:RecordRow[];parts:RecordRow[]}>();
 for(const id of ids)byJob.set(id,{labour:[],parts:[]});
 for(const r of labour)byJob.get(text(r.job_id))!.labour.push(r);
 for(const r of parts)byJob.get(text(r.job_id))!.parts.push(r);
 const checks:WorkRow[]=[];
 for(const row of candidates.rows){
  const entries=byJob.get(row.id)!;
  const reasons:string[]=[];
  if(!entries.labour.length&&!entries.parts.length)reasons.push("No recorded labour or parts");
  if(entries.labour.some(r=>norm(r.entry_status)==="running"))reasons.push("Running labour timer");
  if(entries.labour.some(r=>norm(r.entry_status)!=="running"&&(norm(r.entry_status)!=="completed"||nonnegative(r.hours)===null||nonnegative(r.hourly_rate)===null)))reasons.push("Incomplete or invalid labour");
  if(entries.labour.some(r=>norm(r.entry_status)==="completed"&&(nonnegative(r.hours)===0||nonnegative(r.hourly_rate)===0)))reasons.push("Zero hours or labour rate");
  if(entries.parts.some(r=>nonnegative(r.quantity)===null||nonnegative(r.unit_price)===null))reasons.push("Incomplete or invalid part charge");
  if(entries.parts.some(r=>nonnegative(r.quantity)===0||nonnegative(r.unit_price)===0))reasons.push("Zero part quantity or selling price");
  if(reasons.length)checks.push({...row,detail:reasons.join(" · "),attention:true});
 }
 return group("charge_review",checks,"Checks recorded labour and parts on verified invoice-preparation candidates only. Warranty, goodwill and other no-charge work can be intentional. Review the job and travel/callout separately; no lost revenue amount or extra charge is assumed.");
}
export type ReplenishmentBalance={itemId:string;depot:string;available:number;minimum:number;valid:boolean};
export function replenishmentWork(items:RecordRow[],balances:ReplenishmentBalance[]):WorkSection{
 if(!distinctIds(items))return unavailable("replenishment","Stock records could not be verified.");
 const byItem=new Map<string,ReplenishmentBalance[]>();
 for(const b of balances){
  const rows=byItem.get(b.itemId)??[];
  rows.push(b);byItem.set(b.itemId,rows);
 }
 const needs:WorkRow[]=[];
 for(const r of items){
  const id=entityId(r),bs=byItem.get(id)??[];
  if(bs.some(b=>!b.valid||!Number.isFinite(b.available)||b.available<0||!Number.isFinite(b.minimum)||b.minimum<0))return unavailable("replenishment","At least one active stock item has an invalid depot balance. Inspect the inventory.");
  const short=bs.filter(b=>b.minimum>0&&b.available<b.minimum);
  if(short.length)needs.push({id,label:text(r.part_number,"Stock item"),detail:text(r.description,"Part")+" · "+short.map(b=>`${b.depot}: ${b.available} available / ${b.minimum} minimum`).join(" · "),date:null,attention:true});
 }
 return group("replenishment",needs,"Active stock items below a positive configured minimum in at least one authorised depot, after reservations. Incoming purchase orders are not included. Review stock and existing orders before buying; this is not a suggested order quantity.");
}

export const workOrder:readonly WorkKind[]=["completion_review","overdue","charge_review","unbilled_jobs","late_orders","invoice_review","quote_accepted","billing_check","completion_correction","waiting_parts","waiting_customer","stale_jobs","order_followup","replenishment","quote_followup","draft_orders","quote_draft","timesheets"];
export type FocusWork={kind:WorkKind;row:WorkRow};
// Distinct records in the suggested list; categories can still overlap (e.g. an approved overdue invoice).
export function focusWork(groups:readonly WorkSection[],limit=10):FocusWork[]{
 const byKind=new Map(groups.map(g=>[g.kind,g]));
 const chargeIds=new Set((byKind.get("charge_review")?.rows??[]).map(row=>row.id));
 const candidates=workOrder.flatMap(kind=>(byKind.get(kind)?.rows??[]).filter(row=>kind!=="unbilled_jobs"||!chargeIds.has(row.id)).map(row=>({kind,row})));
 const seen=new Set<string>(),counts=new Map<WorkKind,number>(),selected:FocusWork[]=[];
 const key=(item:FocusWork)=>["overdue","invoice_review"].includes(item.kind)?"invoice:"+item.row.id:item.row.jobId?"job:"+item.row.jobId:item.kind+":"+item.row.id;
 function take(item:FocusWork,cap:number){
  const k=key(item);if(selected.length>=limit||seen.has(k)||(counts.get(item.kind)??0)>=cap)return;
  seen.add(k);counts.set(item.kind,(counts.get(item.kind)??0)+1);selected.push(item);
 }
 candidates.forEach(item=>take(item,1));
 candidates.forEach(item=>take(item,3));
 candidates.forEach(item=>take(item,limit));
 return selected;
}
export function officeScopeMatches(branchId:string|null,financeBranchId:string|null,requestedBranch:string|null,requestedFinance:string|null){
 return requestedBranch!==null&&requestedFinance!==null&&requestedBranch===(branchId??"")&&requestedFinance===(financeBranchId??"");
}

// Copy-only administrative preparation. No recipients are addressed automatically.
export const communicationBatchLimit=10;
export const communicationLifetimeMs=5*60*1000;
export type CommunicationKind="invoice"|"quote"|"purchase";
export type CommunicationRequest={kind:CommunicationKind;id:string};
export type CommunicationDraft={reference:string;subject:string;body:string;recipientLabel:string;amount?:number;dueDate?:string};
export type CommunicationResult=CommunicationRequest&({draft:CommunicationDraft;reason?:never}|{draft:null;reason:string});
export type CommunicationCandidate=CommunicationRequest&{label:string;detail:string};
export const communicationKey=(r:CommunicationRequest)=>r.kind+":"+r.id;
export function parseCommunicationRequests(value:unknown):CommunicationRequest[]|null{
 if(!Array.isArray(value)||value.length===0||value.length>communicationBatchLimit)return null;
 const rows:CommunicationRequest[]=[];
 for(const item of value){
  if(!item||typeof item!=="object"||Array.isArray(item)||Object.keys(item).some(k=>k!=="kind"&&k!=="id"))return null;
  const {kind,id}=item as Record<string,unknown>;
  if((kind!=="invoice"&&kind!=="quote"&&kind!=="purchase")||typeof id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))return null;
  rows.push({kind,id:id.toLowerCase()});
 }
 return new Set(rows.map(communicationKey)).size===rows.length?rows:null;
}
export function communicationCandidates(groups:readonly WorkSection[]):CommunicationCandidate[]{
 const result:CommunicationCandidate[]=[],seen=new Set<string>();
 for(const kind of ["overdue","quote_followup","late_orders","order_followup"] as const){
  const section=groups.find(g=>g.kind===kind);
  if(!section||section.count===null)continue;
  for(const row of section.rows){
   const type:CommunicationKind=kind==="overdue"?"invoice":kind==="quote_followup"?"quote":"purchase";
   if(type==="invoice"&&!row.reminder||type==="quote"&&!row.quoteFollowup||type==="purchase"&&!row.purchaseFollowup)continue;
   const candidate:CommunicationCandidate={kind:type,id:row.id,label:row.label,detail:row.detail};
   const key=communicationKey(candidate);
   if(!seen.has(key)){seen.add(key);result.push(candidate);}
  }
 }
 return result;
}
export function extendCommunicationSelection(selected:readonly string[],keys:readonly string[]){
 return [...new Set([...selected,...keys])].slice(0,communicationBatchLimit);
}
export function communicationFresh(asOf:string,now=Date.now()){
 const age=now-Date.parse(asOf);return Number.isFinite(age)&&age>=0&&age<communicationLifetimeMs;
}
export function makePurchaseFollowup(po:RecordRow,companyName:string,today:string):CommunicationDraft|null{
 const expected=dateOnly(po.expected_date),reference=text(po.order_number),supplier=text(po.supplier_name);
 if(!reference||!supplier||!text(companyName)||!["ordered","part_received"].includes(text(po.status))||expected&&expected>=today)return null;
 return {reference,recipientLabel:supplier,subject:`Delivery update – purchase order ${reference}`,body:`Hello,

Could you please provide an update on the remaining items for purchase order ${reference}?${expected? ` Our records show an expected delivery date of ${expected}.`:""}

Please confirm the current estimated delivery date and let us know if any items are delayed.

Many thanks,
${companyName}`};
}
export function blockedCommunication(request:CommunicationRequest,reason="The record is unavailable or no longer eligible for this draft. Review it manually."):CommunicationResult{return {...request,draft:null,reason};}
export function resolveCommunications(requests:readonly CommunicationRequest[],rows:readonly RecordRow[],companyName:string,currency:string,today:string,issuedCredits:ReadonlySet<string>|null):CommunicationResult[]{
 if(!requests.length)return [];
 const kind=requests[0].kind,ids=new Set(requests.map(r=>r.id));
 if(requests.some(r=>r.kind!==kind)||!distinctIds(rows)||rows.some(row=>!ids.has(entityId(row))))return requests.map(r=>blockedCommunication(r,"Record matching could not be verified."));
 const byId=new Map(rows.map(r=>[entityId(r),r]));
 return requests.map(request=>{
  const row=byId.get(request.id);
  if(!row)return blockedCommunication(request);
  let draft:CommunicationDraft|null=null;
  if(kind==="invoice"){
   if(issuedCredits===null||issuedCredits.has(request.id))return blockedCommunication(request,"Issued credit note exists or credit verification is unavailable. Review the account manually.");
   const message=makeReminder(row,companyName,currency,today);
   if(message)draft={...message,recipientLabel:text(row.customer_name,"Customer on invoice")};
  }else if(kind==="quote"){
   const message=makeQuoteFollowup(row,companyName,today);
   if(message)draft={...message,recipientLabel:"Customer on quote"};
  }else draft=makePurchaseFollowup(row,companyName,today);
  return draft?{...request,draft}:blockedCommunication(request);
 });
}
// The client accepts only a complete one-to-one response for its exact request.
export function matchesCommunicationResults(requests:readonly CommunicationRequest[],value:unknown):value is CommunicationResult[]{
 if(!Array.isArray(value)||value.length!==requests.length)return false;
 return value.every((row,i)=>{
  if(!row||typeof row!=="object"||row.kind!==requests[i].kind||row.id!==requests[i].id)return false;
  if(row.draft===null)return typeof row.reason==="string"&&!!row.reason;
  const d=row.draft;return d&&["reference","subject","body","recipientLabel"].every(k=>typeof d[k]==="string"&&d[k].trim());
 });
}
