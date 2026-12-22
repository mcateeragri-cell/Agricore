import test from "node:test";
import assert from "node:assert/strict";
import {validNumber,moneyCents,readDraftOptions,prepareLine,preparedTotals,preparationFingerprint,completeVisibleRows,persistedLinesMatch} from "../lib/service/invoice-preparation.ts";
import {invoiceBlockReason} from "../lib/service/workflow.ts";
const defaults={vatRate:23,dueInDays:14};
test("billing defaults retain zero, and explicit terms/charges override defaults",()=>{
 assert.deepEqual(readDraftOptions({},defaults),{vatRate:23,dueInDays:14,travelCharge:0,calloutCharge:0,includeZeroValueWorkDescription:true});
 assert.deepEqual(readDraftOptions({vatRate:0,dueInDays:"0",travelCharge:"15.25",calloutCharge:45,includeZeroValueWorkDescription:false},defaults),{vatRate:0,dueInDays:0,travelCharge:15.25,calloutCharge:45,includeZeroValueWorkDescription:false});
});
test("invalid or negative numbers do not silently become zero charges or tax",()=>{
 for(const value of [null,undefined,""," ","abc",true,[],Infinity,NaN,-1,"0x10"])assert.equal(validNumber(value,100),null);
 for(const input of [{vatRate:""},{vatRate:101},{dueInDays:1.5},{travelCharge:-1},{calloutCharge:12.345},{vatRate:20.1234},{includeZeroValueWorkDescription:"false"}])assert.equal(readDraftOptions(input,defaults),null);
});
test("prepared lines and totals match the displayed rounded unit price",()=>{
 const labour=prepareLine("labour","l","Labour",2.5,45,0);
 const parts=prepareLine("part","p","Part",3,10.075,1);
 const travel=prepareLine("travel",null,"Travel",1,20,2);
 assert.equal(moneyCents(10.075),1008);
 assert.equal(parts.unit_price,10.08);assert.equal(parts.line_total,30.24);
 assert.deepEqual(preparedTotals([labour,parts,travel],20),{subtotal:162.74,vatAmount:32.55,total:195.29});
});
test("missing quantities, missing pricing and negative charges fail closed",()=>{
 for(const [q,r] of [[null,5],[1,null],[0,5],[-1,5],[1,-2],[1,NaN],[1e7,1]])assert.equal(prepareLine("part","p","Part",q,r,0),null);
 assert.equal(prepareLine("other",null,"Description",1,0,0).line_total,0);
 assert.deepEqual(preparedTotals([],20),{subtotal:0,vatAmount:0,total:0});
});
test("preview fingerprint is canonical but changes for amount, source, terms, date or workspace",()=>{
 const p={scope:{companyId:"a",branchId:"b"},lines:[{source_id:"p",quantity:1,unit_price:20}],terms:7,date:"2026-12-22"};
 const token=preparationFingerprint(p);
 assert.equal(token,preparationFingerprint({date:p.date,terms:p.terms,lines:[{unit_price:20,quantity:1,source_id:"p"}],scope:{branchId:"b",companyId:"a"}}));
 for(const patch of [{terms:14},{date:"2026-12-23"},{scope:{...p.scope,branchId:"c"}},{lines:[{...p.lines[0],quantity:2}]},{lines:[{...p.lines[0],source_id:"x"}]}])assert.notEqual(token,preparationFingerprint({...p,...patch}));
});
test("both visible and actual row counts must match loaded records",()=>{
 assert.equal(completeVisibleRows(2,2,2),true);
 assert.equal(completeVisibleRows(0,0,0),true);
 assert.equal(completeVisibleRows(2,2,3),false);
 assert.equal(completeVisibleRows(2,1,2),false);
 assert.equal(completeVisibleRows(null,0,null),false);
});
test("persisted line verification handles numeric strings and ignores response ordering, rejects differences",()=>{
 const lines=[prepareLine("part","a","Part A",2,3,0),prepareLine("labour","b","Labour",1.5,45,1)];
 const rows=[{...lines[1],quantity:"1.5",line_total:"67.50",sort_order:"1"},{...lines[0],unit_price:"3.00"}];
 assert.equal(persistedLinesMatch(lines,rows),true);
 assert.equal(persistedLinesMatch(lines,[rows[0]]),false);
 assert.equal(persistedLinesMatch(lines,[rows[0],rows[0]]),false);
 assert.equal(persistedLinesMatch(lines,[{...rows[0],line_total:68},rows[1]]),false);
});
test("completed job can enter preparation to review additional charges but unsaved work and active timers still block",()=>{
 const job={savedStatus:"completed",draftStatus:"completed",dirty:false,timersRunning:false,labourValue:0,partsValue:0,allowAdditionalCharges:true};
 assert.equal(invoiceBlockReason(job),"");
 assert.notEqual(invoiceBlockReason({...job,dirty:true}),"");
 assert.notEqual(invoiceBlockReason({...job,timersRunning:true}),"");
});
