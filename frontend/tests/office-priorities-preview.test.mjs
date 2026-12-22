import {test} from "node:test";
import assert from "node:assert/strict";
import {serviceOfficeWork,focusWork,invoiceWork,officeScopeMatches,unavailableServiceWork,approvalStatus} from "../lib/assistant/office-work.ts";
const job=(id,patch={})=>({id,branch_id:"depot",job_number:"JOB-"+id,status:"completed",invoice_status:"ready",created_at:"2026-12-20T09:00:00Z",...patch});
const submission=(job_id,status,patch={})=>({id:"review-"+job_id,job_id,status,submitted_at:"2026-12-21T10:00:00Z",...patch});
const find=(groups,kind)=>groups.find(g=>g.kind===kind);
test("actual technician submissions are separated from billing candidates and returned work",()=>{
 const jobs=[job("awaiting"),job("approved"),job("returned",{status:"in_progress"}),job("manual"),job("draft"),job("linked"),job("approvedwrong",{invoice_status:"not_ready"}),job("otherdepot",{branch_id:"other"})];
 const submissions=[submission("awaiting","submitted"),submission("approved","approved"),submission("returned","rejected"),submission("draft","draft"),submission("approvedwrong","approved")];
 const groups=serviceOfficeWork(jobs,submissions,new Set(["linked"]),new Set(["depot"]),true);
 assert.deepEqual(find(groups,"completion_review").rows.map(r=>r.id),["review-awaiting"]);
 assert.deepEqual(find(groups,"completion_correction").rows.map(r=>r.id),["review-returned"]);
 assert.deepEqual(new Set(find(groups,"unbilled_jobs").rows.map(r=>r.id)),new Set(["approved","manual"]));
 assert.deepEqual(new Set(find(groups,"billing_check").rows.map(r=>r.id)),new Set(["draft","approvedwrong","otherdepot"]));
});
test("linked invoices suppress invoice candidates even when job remains marked ready",()=>{
 const jobs=[job("linked"),job("manual"),job("conflict",{status:"in_progress"})];
 const groups=serviceOfficeWork(jobs,[submission("linked","approved"),submission("conflict","submitted")],new Set(["linked","conflict"]),new Set(["depot"]),true);
 assert.deepEqual(find(groups,"unbilled_jobs").rows.map(r=>r.id),["manual"]);
 assert.equal(find(groups,"completion_review").rows[0].attention,true);
});
test("unavailable linked-invoice checks fail closed without hiding submitted completions",()=>{
 const groups=serviceOfficeWork([job("a"),job("b")],[submission("b","submitted")],null,new Set(["depot"]),true);
 assert.equal(find(groups,"unbilled_jobs").count,null);
 assert.equal(find(groups,"billing_check").count,null);
 assert.equal(find(groups,"completion_review").count,1);
});
test("duplicate or unmatchable completion rows fail closed",()=>{
 const jobs=[job("a")];
 for(const subs of [[submission("a","approved"),submission("a","submitted")],[submission("other","approved")]]){
  const groups=serviceOfficeWork(jobs,subs,new Set(),new Set(["depot"]),true);
  assert.ok(groups.every(g=>g.count===null));
 }
 assert.equal(unavailableServiceWork(false).length,2);
});
test("completion reviews remain visible when the invoice module is disabled",()=>{
 const groups=serviceOfficeWork([job("a"),job("b")],[submission("a","submitted")],null,new Set(),false);
 assert.equal(groups.length,2);
 assert.equal(find(groups,"completion_review").count,1);
 assert.equal(find(groups,"unbilled_jobs"),undefined);
});
test("urgent submitted jobs are ordered ahead of older normal jobs",()=>{
 const groups=serviceOfficeWork([job("a"),job("b",{priority:"urgent"})],[submission("a","submitted",{submitted_at:"2026-12-01T09:00:00Z"}),submission("b","submitted")],new Set(),new Set(["depot"]),true);
 assert.equal(find(groups,"completion_review").rows[0].jobId,"b");
});
test("focus tasks mix categories, avoid duplicate invoice record, and respect the visible limit",()=>{
 const rows=(ids)=>ids.map(id=>({id,label:id,detail:"A record",date:"2026-12-22"}));
 const groups=[{kind:"overdue",count:5,rows:rows(["i","i2","i3","i4","i5"]),note:""},{kind:"invoice_review",count:2,rows:rows(["i","j"]),note:""},{kind:"completion_review",count:5,rows:rows(["c1","c2","c3","c4","c5"]),note:""},{kind:"unbilled_jobs",count:1,rows:rows(["job"]),note:""}];
 const focus=focusWork(groups,10);
 assert.equal(focus.length,10);
 assert.equal(focus[0].kind,"completion_review");
 assert.equal(focus.filter(x=>x.row.id==="i").length,1);
 assert.ok(focus.some(x=>x.kind==="unbilled_jobs"));
 assert.ok(focus.some(x=>x.kind==="invoice_review"));
});
test("issued credit notes and unavailable credit verification suppress reminder drafting",()=>{
 const invoices=[{id:"inv",status:"sent",invoice_number:"INV",customer_name:"Customer",total:100,amount_paid:0,due_date:"2026-12-20"}];
 assert.equal(invoiceWork(invoices,"2026-12-22",new Set())[0].rows[0].reminder,true);
 assert.equal(invoiceWork(invoices,"2026-12-22",new Set(["inv"]))[0].rows[0].reminder,false);
 assert.equal(invoiceWork(invoices,"2026-12-22",null)[0].rows[0].reminder,false);
});
test("office scope requests require exact operational and finance depot values, including explicit all",()=>{
 assert.equal(officeScopeMatches(null,null,"",""),true);
 assert.equal(officeScopeMatches(null,null,null,""),false);
 assert.equal(officeScopeMatches("a","b","a","b"),true);
 assert.equal(officeScopeMatches("a","b","a","c"),false);
 assert.equal(officeScopeMatches("a",null,"",""),false);
 assert.equal(approvalStatus("pending","2026-12-22T09:00:00Z",Date.parse("2026-12-22T09:15:00Z")),"expired");
});
