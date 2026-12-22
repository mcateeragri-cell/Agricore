import {test} from "node:test";
import assert from "node:assert/strict";
import {invoiceQueueDepots,invoiceQueueScopeMatches,classifyInvoiceQueue,orderedInvoiceQueue,nextInvoiceCandidate,verifiedInvoiceQueueResponse} from "../lib/service/office-review.ts";
const job=(id,patch={})=>({id,branch_id:"depot",job_number:"JOB-"+id,status:"completed",invoice_status:"ready",priority:"normal",fault_reported:"Repair",completed_date:"2026-12-15",opened_date:"2026-12-10",created_at:"2026-12-10T14:00:00Z",customer_id:"customer",customerName:"Test Farm",machineName:"Tractor",...patch});
const completion=(job_id,status,patch={})=>({id:"review-"+job_id,job_id,status,...patch});
test("queue depots are the intersection of authorised operational and finance scopes",()=>{
 assert.deepEqual(invoiceQueueDepots(["a","b","b",""],["b","c"]),["b"]);
 assert.deepEqual(invoiceQueueDepots(["a"],["b"]),[]);
 const scope={companyId:"c",branchId:null,financeBranchId:"b"};
 assert.equal(invoiceQueueScopeMatches(scope,{companyId:"c",branchId:"",financeBranchId:"b"}),true);
 assert.equal(invoiceQueueScopeMatches(scope,{companyId:"c",branchId:null,financeBranchId:"b"}),false);
 assert.equal(invoiceQueueScopeMatches(scope,{companyId:"other",branchId:"",financeBranchId:"b"}),false);
 assert.equal(invoiceQueueScopeMatches(scope,{companyId:"c",branchId:"",financeBranchId:"a"}),false);
});
test("queue separates approved and manual candidates, actual review problems, and already linked jobs",()=>{
 const jobs=[job("approved"),job("manual",{invoice_status:null}),job("submitted"),job("rejected"),job("badmarker",{invoice_status:"not_ready"}),job("progressed",{invoice_status:"draft"}),job("nocustomer",{customer_id:null}),job("linked")];
 const completions=[completion("approved","approved"),completion("submitted","submitted"),completion("rejected","rejected"),completion("badmarker","approved")];
 const q=classifyInvoiceQueue(jobs,completions,new Set(["linked"]),["depot"]);
 assert.deepEqual(q.counts,{ready:2,exception:5,linked:1});
 assert.equal(q.checked,8);
 assert.deepEqual(q.entries.filter(e=>e.kind==="ready").map(e=>e.id),["approved","manual"]);
 assert.match(q.entries.find(e=>e.id==="submitted").reason,/awaiting approval/);
 assert.match(q.entries.find(e=>e.id==="badmarker").reason,/disagree/);
 assert.match(q.entries.find(e=>e.id==="nocustomer").reason,/Customer/);
 assert.equal(q.entries.some(e=>e.id==="linked"),false);
});
test("a non-void linked invoice suppresses even an apparently invoice-ready job",()=>{
 const q=classifyInvoiceQueue([job("a"),job("b",{invoice_status:"draft"})],[completion("a","approved")],new Set(["a","b"]),["depot"]);
 assert.deepEqual(q.entries,[]);assert.equal(q.counts.linked,2);
});
test("null, duplicate, unmatchable, out-of-scope or non-completed input fails closed",()=>{
 const jobs=[job("a")];
 for(const q of [
  classifyInvoiceQueue(jobs,[],null,["depot"]),
  classifyInvoiceQueue(jobs,[],new Set(),[]),
  classifyInvoiceQueue([job("a"),job("a")],[],new Set(),["depot"]),
  classifyInvoiceQueue(jobs,[completion("other","approved")],new Set(),["depot"]),
  classifyInvoiceQueue(jobs,[completion("a","approved"),completion("a","submitted")],new Set(),["depot"]),
  classifyInvoiceQueue(jobs,[],new Set(["other"]),["depot"]),
  classifyInvoiceQueue([job("a",{status:"open"})],[],new Set(),["depot"]),
  classifyInvoiceQueue([job("a",{branch_id:"other"})],[],new Set(),["depot"])
 ])assert.equal(q,null);
 assert.equal(classifyInvoiceQueue(jobs,[completion("a",null)],new Set(),["depot"]).entries[0].kind,"exception");
});
test("queue ordering uses actual completion date, priority and known fallback dates",()=>{
 const q=classifyInvoiceQueue([job("a",{completed_date:"2026-12-01"}),job("b",{priority:"urgent",completed_date:"2026-12-20"}),job("c",{completed_date:null,opened_date:"2026-12-10"}),job("d",{completed_date:"bad",opened_date:null,created_at:"bad"})],[],new Set(),["depot"]);
 assert.deepEqual(orderedInvoiceQueue(q.entries).map(r=>r.id),["b","a","c","d"]);
 assert.deepEqual(orderedInvoiceQueue(q.entries,"oldest").map(r=>r.id),["a","c","b","d"]);
 assert.deepEqual(orderedInvoiceQueue(q.entries,"newest").map(r=>r.id),["b","c","a","d"]);
 assert.equal(q.entries.find(r=>r.id==="c").completedDate,null);
});
test("next job excludes current, exceptions and session saved/deferred/uncertain records",()=>{
 const q=classifyInvoiceQueue([job("a"),job("b"),job("c"),job("d",{invoice_status:"draft"})],[],new Set(),["depot"]);
 assert.equal(nextInvoiceCandidate(q.entries,null,new Set()),"a");
 assert.equal(nextInvoiceCandidate(q.entries,"a",new Set(["b"])),"c");
 assert.equal(nextInvoiceCandidate(q.entries,"c",new Set(["c","b"])),"a");
 assert.equal(nextInvoiceCandidate(q.entries,"c",new Set(["a","b","c"])),null);
});
test("client accepts only a complete scoped queue response",()=>{
 const scope={companyId:"company",branchId:"depot",financeBranchId:"depot"};
 const q=classifyInvoiceQueue([job("a"),job("b",{invoice_status:"draft"}),job("c")],[],new Set(["c"]),["depot"]);
 const response={...q,scope,asOf:"2026-12-22T10:00:00Z"};
 assert.equal(verifiedInvoiceQueueResponse(response,scope),true);
 assert.equal(verifiedInvoiceQueueResponse({...response,checked:4},scope),false);
 assert.equal(verifiedInvoiceQueueResponse({...response,scope:{...scope,financeBranchId:"other"}},scope),false);
 assert.equal(verifiedInvoiceQueueResponse({...response,entries:[response.entries[0],response.entries[0]]},scope),false);
 assert.equal(verifiedInvoiceQueueResponse({...response,entries:[{...response.entries[0],branchId:"other"},response.entries[1]]},scope),false);
 assert.equal(verifiedInvoiceQueueResponse({...response,entries:[]},scope),false);
});
