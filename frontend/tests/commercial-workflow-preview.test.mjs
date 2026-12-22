import {test} from "node:test";
import assert from "node:assert/strict";
import {quoteRegisterScope, quoteMatchesView, matchesRegisterSearch, pageWindow, invoiceBalance, invoiceIsOverdue, invoiceRegisterTotals, invoiceMatchesView, resolveQuoteContext, scopedRegisterHref} from "../lib/commercial/worklist.ts";

test("department selection cannot override a restricted role",()=>{
  assert.equal(quoteRegisterScope("service_manager","parts"),"service");
  assert.equal(quoteRegisterScope("salesperson","service"),"machinery_sale");
  assert.equal(quoteRegisterScope("parts_advisor","general"),"parts");
  assert.equal(quoteRegisterScope("company_admin","parts"),"parts");
  assert.equal(quoteRegisterScope("company_admin","bogus"),"all");
  assert.equal(quoteRegisterScope("technician","service"),"none");
  assert.equal(scopedRegisterHref("/quotes","parts"),"/quotes?scope=parts");
  assert.equal(scopedRegisterHref("/quotes","all"),"/quotes");
});
test("quote worklist status groups and multi-term search",()=>{
  assert.equal(quoteMatchesView("sent","awaiting"),true);
  assert.equal(quoteMatchesView("viewed","awaiting"),true);
  assert.equal(quoteMatchesView("accepted","active"),true);
  assert.equal(quoteMatchesView("converted","active"),false);
  assert.equal(matchesRegisterSearch("hill kuhn",["Kuhn baler","Hill Farm"]),true);
  assert.equal(matchesRegisterSearch("hill ford",["Kuhn baler","Hill Farm"]),false);
});
test("pagination clamps current page when a filter reduces results",()=>{
  const rows=Array.from({length:55},(_,i)=>i+1);
  const result=pageWindow(rows,3,25);
  assert.deepEqual(result.rows,[51,52,53,54,55]);
  assert.equal(result.first,51);
  assert.equal(result.last,55);
  assert.equal(pageWindow([1],3,25).currentPage,1);
  assert.equal(pageWindow([],1,25).first,0);
});
const fixture=(status, extra={})=>({status,total:100,amount_paid:0,due_date:"2026-12-10",issue_date:"2026-12-01",paid_at:null,...extra});
test("debt views exclude drafts, void and paid; part-paid balances do not double count",()=>{
  for(const state of ["draft","void","paid"]) assert.equal(invoiceBalance(fixture(state)),0);
  assert.equal(invoiceBalance(fixture("part_paid",{amount_paid:25})),75);
  assert.equal(invoiceBalance(fixture("unknown")),null);
  assert.equal(invoiceBalance(fixture("sent",{total:"invalid"})),null);
  assert.equal(invoiceBalance(fixture("sent",{total:"0.3",amount_paid:"0.1"})),0.2);
  assert.equal(invoiceBalance(fixture("sent",{amount_paid:120})),0);
});
test("overdue is based on due date and positive balance rather than stale stored status",()=>{
  const today="2026-12-19";
  assert.equal(invoiceIsOverdue(fixture("sent"),today),true);
  assert.equal(invoiceIsOverdue(fixture("sent",{due_date:today}),today),false);
  assert.equal(invoiceIsOverdue(fixture("overdue",{due_date:"2027-01-01"}),today),false);
  assert.equal(invoiceIsOverdue(fixture("sent",{due_date:"2026-02-31"}),today),false);
  assert.equal(invoiceIsOverdue(fixture("draft"),today),false);
  assert.equal(invoiceMatchesView(fixture("sent"),"due",today),true);
  assert.equal(invoiceMatchesView(fixture("sent"),"overdue",today),false);
});
test("invoice reporting excludes drafts and void from approved/issued value",()=>{
  const paid=fixture("paid",{amount_paid:100,paid_at:"2026-12-16"});
  assert.deepEqual(invoiceRegisterTotals([fixture("draft"),fixture("void"),fixture("sent"),fixture("part_paid",{amount_paid:50}),paid],[paid]),
    {totalInvoiced:300,outstanding:150,paid:100,drafts:1,incomplete:false});
  assert.equal(invoiceRegisterTotals([fixture("unknown")],[]).incomplete,true);
  assert.equal(invoiceRegisterTotals([fixture("approved",{amount_paid:null})],[]).outstanding,100);
});
test("quote prefill validates customer and optional machine relationship",()=>{
  const customers=[{id:"a"},{id:"b"}],machines=[{id:"m",customer_id:"a"}];
  assert.deepEqual(resolveQuoteContext(customers,machines,"a","m"),{customerId:"a",machineId:"m",unavailable:false});
  assert.deepEqual(resolveQuoteContext(customers,machines,"b","m"),{customerId:"b",machineId:"",unavailable:true});
  assert.deepEqual(resolveQuoteContext(customers,machines,"foreign","m"),{customerId:"",machineId:"",unavailable:true});
  assert.deepEqual(resolveQuoteContext(customers,machines,"a",""),{customerId:"a",machineId:"",unavailable:false});
});
