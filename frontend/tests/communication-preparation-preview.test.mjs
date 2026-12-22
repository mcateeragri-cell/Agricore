import {test} from "node:test";
import assert from "node:assert/strict";
import {parseCommunicationRequests,communicationCandidates,communicationKey,extendCommunicationSelection,communicationFresh,makePurchaseFollowup,resolveCommunications,matchesCommunicationResults,quoteWork,makeQuoteFollowup,purchasingWork,invoiceWork,unavailable} from "../lib/assistant/office-work.ts";
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
const req=(kind,n)=>({kind,id:id(n)});
const today="2026-12-22",company="AgriCore test";
const invoice=(n,patch={})=>({id:id(n),invoice_number:"INV-"+n,customer_name:"Test Farm",status:"sent",total:125,amount_paid:25,due_date:"2026-12-19",...patch});
const quote=(n,patch={})=>({id:id(n),quote_number:"Q-"+n,title:"Repair",status:"viewed",expiry_date:"2026-12-29",...patch});
const order=(n,patch={})=>({id:id(n),order_number:"PO-"+n,supplier_name:"Test Supplier",status:"ordered",order_date:"2026-12-01",expected_date:"2026-12-19",...patch});
test("batch accepts only one to ten distinct UUID records from known draft kinds",()=>{
 const valid=[req("invoice",1),req("quote",2),req("purchase",3)];
 assert.deepEqual(parseCommunicationRequests(valid),valid);
 assert.equal(parseCommunicationRequests([]),null);
 assert.equal(parseCommunicationRequests(Array.from({length:11},(_,i)=>req("invoice",i))),null);
 for(const invalid of [[req("invoice",1),req("invoice",1)],[{kind:"send",id:id(1)}],[{kind:"quote",id:"not-an-id"}],[{...req("invoice",1),amount:1}],null])assert.equal(parseCommunicationRequests(invalid),null);
 assert.equal(parseCommunicationRequests([{kind:"quote",id:"ABCDEF00-0000-4000-8000-000000000001"},{kind:"quote",id:"abcdef00-0000-4000-8000-000000000001"}]),null);
});
test("candidate list excludes blocked invoice reminders and expired/invalid quotes; de-duplicates orders",()=>{
 const invoiceGroups=invoiceWork([invoice(1),invoice(2),invoice(3,{status:"approved"})],today,new Set([id(2)]));
 const quoteGroups=quoteWork([quote(4),quote(5,{expiry_date:"2026-12-01"}),quote(6,{expiry_date:"2026-02-30"})],today);
 const purchaseGroups=purchasingWork([order(7),order(8,{expected_date:null}),order(9,{status:"received"})],today);
 const duplicated={...purchaseGroups[1],rows:[...purchaseGroups[1].rows,purchaseGroups[0].rows[0]]};
 const c=communicationCandidates([...invoiceGroups,...quoteGroups,purchaseGroups[0],duplicated,purchaseGroups[2]]);
 assert.deepEqual(c.map(communicationKey),[req("invoice",1),req("quote",4),req("purchase",7),req("purchase",8)].map(communicationKey));
 assert.equal(communicationCandidates([unavailable("overdue")]).length,0);
});
test("selection keeps earlier picks and never exceeds ten",()=>{
 const first=["x","y"],keys=Array.from({length:20},(_,i)=>String(i));
 const selection=extendCommunicationSelection(first,["x",...keys]);
 assert.equal(selection.length,10);assert.deepEqual(selection.slice(0,3),["x","y","0"]);
});
test("supplier drafts only for ordered or part-received orders needing an ETA, do not invent line quantities",()=>{
 const draft=makePurchaseFollowup(order(1),company,today);
 assert.match(draft.body,/PO-1/);assert.match(draft.body,/2026-12-19/);assert.equal(draft.recipientLabel,"Test Supplier");
 assert.match(makePurchaseFollowup(order(1,{status:"part_received",expected_date:null}),company,today).body,/remaining items/);
 assert.doesNotMatch(makePurchaseFollowup(order(1,{expected_date:"bad"}),company,today).body,/bad|expected delivery date of/);
 for(const patch of [{status:"received"},{status:"draft"},{status:"cancelled"},{expected_date:today},{expected_date:"2026-12-23"},{supplier_name:""}])assert.equal(makePurchaseFollowup(order(1,patch),company,today),null);
});
test("rechecks current invoice balance and refuses paid, draft, credited or unverifiable records",()=>{
 const requests=[1,2,3,4,5].map(n=>req("invoice",n));
 const rows=[invoice(1,{amount_paid:100}),invoice(2,{status:"paid"}),invoice(3),invoice(4,{status:"draft"})];
 const result=resolveCommunications(requests,rows,company,"GBP",today,new Set([id(3)]));
 assert.equal(result[0].draft.amount,25);assert.match(result[0].draft.body,/£25\.00/);
 assert.ok(result.slice(1).every(r=>r.draft===null));assert.match(result[2].reason,/credit/);
 assert.equal(resolveCommunications([req("invoice",1)],[invoice(1)],company,"GBP",today,null)[0].draft,null);
});
test("quote and purchase responses remain available independently of invoice credit check; current status wins",()=>{
 const result=resolveCommunications([req("quote",1),req("quote",2),req("quote",3)],[quote(1),quote(2,{status:"accepted"}),quote(3,{expiry_date:"bad"})],company,"",today,null);
 assert.ok(result[0].draft);assert.equal(result[1].draft,null);assert.equal(result[2].draft,null);
 assert.equal(makeQuoteFollowup(quote(1,{expiry_date:"2026-02-30"}),company,today),null);
 assert.ok(resolveCommunications([req("purchase",1)],[order(1)],company,"",today,null)[0].draft);
});
test("unexpected or duplicated result rows fail closed; missing records do not disclose details",()=>{
 const requests=[req("invoice",1)];
 for(const rows of [[invoice(1),invoice(1)],[invoice(99)],[invoice(1),invoice(99)],[]])assert.equal(resolveCommunications(requests,rows,company,"GBP",today,new Set())[0].draft,null);
});
test("response matching requires the exact request identities, order and valid result shapes",()=>{
 const requests=[req("invoice",1),req("invoice",2)],results=resolveCommunications(requests,[invoice(1)],company,"GBP",today,new Set());
 assert.equal(matchesCommunicationResults(requests,results),true);
 assert.equal(matchesCommunicationResults(requests,[...results].reverse()),false);
 assert.equal(matchesCommunicationResults(requests,results.slice(0,1)),false);
 assert.equal(matchesCommunicationResults(requests,[{...results[0],draft:{}},results[1]]),false);
 assert.equal(matchesCommunicationResults(requests,[results[0],{...results[1],reason:""}]),false);
});
test("draft copy window expires exactly after five minutes and rejects invalid or future check times",()=>{
 const time=Date.parse("2026-12-22T10:00:00Z");
 assert.equal(communicationFresh("2026-12-22T10:00:00Z",time+299999),true);
 assert.equal(communicationFresh("2026-12-22T10:00:00Z",time+300000),false);
 assert.equal(communicationFresh("2026-12-22T10:00:01Z",time),false);
 assert.equal(communicationFresh("invalid",time),false);
});
