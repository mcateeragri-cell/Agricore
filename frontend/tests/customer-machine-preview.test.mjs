import test from "node:test";
import assert from "node:assert/strict";
import { selectedBranches,hasScope,inScope,workspaceKey,customerName,missingCustomer,missingMachine,searchRecords,finiteNonNegative,validMachineFields,validDay,validateHourReading,jobState,loadBoundedRecords } from "../lib/customer-machine-workspace.ts";
const access={operationsScope:"company",financeScope:"branch",accessibleOperationalBranchIds:["a","b"],accessibleFinanceBranchIds:["a"],homeBranchId:"a"};
test("customer and machine scopes fail closed and separate finances",()=>{
 assert.deepEqual(selectedBranches("b",access,"operations"),["b"]);
 assert.deepEqual(selectedBranches("b",access,"finance"),[]);
 assert.equal(selectedBranches(null,access,"operations"),null);
 assert.deepEqual(selectedBranches(null,access,"finance"),["a"]);
 assert.deepEqual(selectedBranches(null,null,"operations"),[]);
 assert.equal(hasScope([]),false);assert.equal(inScope("b",["a"]),false);
});
test("customer fallback and multi-field search",()=>{
 assert.equal(customerName(" "," Contact "),"Contact");
 assert.equal(searchRecords("deere 6130",["John Deere","6130R"]),true);
 assert.equal(searchRecords("deere wrong",["John Deere","6130R"]),false);
 assert.deepEqual(missingCustomer({phone:"",address:"x",postcode:""}),["phone","postcode"]);
});
test("meter zero is recorded and invalid values are not",()=>{
 assert.equal(finiteNonNegative("0"),0);
 for(const x of ["",null,Infinity,-1,"NaN",false])assert.equal(finiteNonNegative(x),null);
 assert.deepEqual(missingMachine({year:"2005",registration:"",serialNumber:"ABC",hours:"0"}),[]);
 assert.ok(validMachineFields("9999","","40"));
 assert.ok(validMachineFields("2000","-1","40"));
 assert.ok(validMachineFields("2000","0","169"));
 assert.equal(validMachineFields("2000","0","0"),"");
});
test("meter validation rejects backdated, future, invalid, duplicate and regressing readings",()=>{
 const base={hours:"120",date:"2026-12-19",currentHours:110,latest:{hours:100,date:"2026-12-18"},today:"2026-12-19"};
 assert.equal(validateHourReading(base),"");
 for(const patch of [{hours:"109"},{hours:"100",date:"2026-12-18",currentHours:100},{date:"2026-12-17"},{date:"2026-12-20"},{date:"2026-02-30"}])assert.ok(validateHourReading({...base,...patch}));
 assert.equal(validDay("2024-02-29"),true);
});
test("unknown job statuses are not counted as active",()=>{
 assert.equal(jobState("IN PROGRESS"),"active");assert.equal(jobState("cancelled"),"cancelled");assert.equal(jobState("invoiced"),"completed");assert.equal(jobState("unknown"),"unknown");
});
test("bounded paging distinguishes cap from a complete result and fails on query errors",async()=>{
 const rows=[1,2,3,4,5];const read=async(s,e,first)=>({data:rows.slice(s,e+1),count:first?rows.length:null,error:null});
 assert.deepEqual(await loadBoundedRecords(read,4,2),{rows:[1,2,3,4],total:5,limited:true});
 assert.deepEqual(await loadBoundedRecords(read,6,2),{rows,total:5,limited:false});
 await assert.rejects(loadBoundedRecords(async()=>({data:null,count:null,error:{message:"denied"}})),/denied/);
});
