import {test} from "node:test";
import assert from "node:assert/strict";
import {jobAttentionWork,purchasingWork,chargeReview,replenishmentWork,focusWork,unavailable} from "../lib/assistant/office-work.ts";
const today="2026-12-22",find=(groups,kind)=>groups.find(g=>g.kind===kind);
const job=(id,status,updated_at="2026-12-15T10:00:00Z")=>({id,job_number:"JOB-"+id,status,updated_at});
const ids=g=>g.rows.map(r=>r.id);
test("stale jobs use a seven-calendar-day cutoff and do not misclassify waiting or closed jobs",()=>{
 const groups=jobAttentionWork([job("old","open"),job("current","in_progress","2026-12-16T00:00:00Z"),job("parts","waiting_parts"),job("customer","waiting_customer"),job("done","completed"),job("cancel","cancelled")],today,"Europe/London");
 assert.deepEqual(ids(find(groups,"stale_jobs")),["old"]);
 assert.deepEqual(ids(find(groups,"waiting_parts")),["parts"]);
 assert.deepEqual(ids(find(groups,"waiting_customer")),["customer"]);
});
test("ageing observes company calendar and invalid dates do not become zero counts",()=>{
 const date="2026-06-15T23:30:00Z";
 const group=jobAttentionWork([job("a","open",date)],"2026-06-22","Europe/London");
 assert.equal(find(group,"stale_jobs").count,0);
 const bad=jobAttentionWork([job("bad","open","2026-02-30T00:00:00Z"),job("waiting","waiting_parts",null)],today);
 assert.equal(find(bad,"stale_jobs").count,null);
 assert.equal(find(bad,"waiting_parts").count,1);
 assert.ok(jobAttentionWork([job("d","open"),job("d","open")],today).every(g=>g.count===null));
});
test("orders use expected date, partial receipts and actual statuses; missing or invalid due dates need ETA",()=>{
 const order=(id,status,expected_date)=>({id,order_number:id,status,expected_date,order_date:"2026-12-01"});
 const groups=purchasingWork([order("late","ordered","2026-12-21"),order("part","part_received","2026-12-20"),order("today","ordered",today),order("received","received","2026-12-01"),order("cancelled","cancelled",null),order("draft","draft",null),order("missing","ordered",null),order("invalid","part_received","2026-02-30")],today);
 assert.deepEqual(ids(find(groups,"late_orders")),["part","late"]);
 assert.deepEqual(ids(find(groups,"order_followup")),["invalid","missing"]);
 assert.deepEqual(ids(find(groups,"draft_orders")),["draft"]);
});
const row=id=>({id,jobId:id,label:"JOB-"+id,detail:"Eligible",date:today});
const candidates=names=>({kind:"unbilled_jobs",count:names.length,rows:names.map(row),note:""});
test("charge checks flag absence, zero rates, invalid prices and running timers, not priced work",()=>{
 const jobs=candidates(["none","zero","invalid","running","priced","part"]);
 const labour=[
  {id:"l1",job_id:"zero",entry_status:"completed",hours:2,hourly_rate:0},
  {id:"l2",job_id:"running",entry_status:"running",hours:null,hourly_rate:45},
  {id:"l3",job_id:"priced",entry_status:"completed",hours:2,hourly_rate:45}
 ];
 const parts=[
  {id:"p1",job_id:"invalid",quantity:1,unit_price:null},
  {id:"p2",job_id:"part",quantity:1,unit_price:0}
 ];
 const g=chargeReview(jobs,labour,parts);
 assert.deepEqual(ids(g),["invalid","none","part","running","zero"]);
 assert.match(g.rows.find(r=>r.id==="none").detail,/No recorded labour or parts/);
 assert.match(g.rows.find(r=>r.id==="zero").detail,/Zero hours or labour rate/);
 assert.match(g.rows.find(r=>r.id==="running").detail,/Running labour timer/);
 assert.match(g.note,/Warranty/);
 assert.ok(g.rows.every(r=>r.amount===undefined));
});
test("charge review refuses truncated, duplicate or unmatched source rows",()=>{
 const c=candidates(["a"]);
 assert.equal(chargeReview({...c,count:51},[],[]).count,null);
 assert.equal(chargeReview(unavailable("unbilled_jobs"),[],[]).count,null);
 assert.equal(chargeReview(c,[{id:"x",job_id:"other"}],[]).count,null);
 assert.equal(chargeReview(c,[{id:"x",job_id:"a"},{id:"x",job_id:"a"}],[]).count,null);
 assert.equal(chargeReview(candidates([]),[],[]).count,0);
});
test("replenishment uses per-depot available stock and positive configured minima, not company totals",()=>{
 const items=[{id:"loom",part_number:"LOOM",description:"Harness"},{id:"unstocked"},{id:"zero"},{id:"at-minimum"}];
 const b=(itemId,depot,available,minimum,valid=true)=>({itemId,depot,available,minimum,valid});
 const rows=[b("loom","NI",1,5),b("loom","England",100,5),b("zero","NI",0,0),b("at-minimum","NI",2,2)];
 const g=replenishmentWork(items,rows);
 assert.deepEqual(ids(g),["loom"]);
 assert.match(g.rows[0].detail,/NI: 1 available \/ 5 minimum/);
 assert.doesNotMatch(g.rows[0].detail,/England/);
 assert.equal(replenishmentWork(items,[...rows,b("zero","Other",0,0,false)]).count,null);
});
test("suggestions show charge exception rather than duplicate normal invoice preparation for the same job",()=>{
 const g=candidates(["a","b"]),charges=chargeReview(g,[],[]);
 const focus=focusWork([g,charges],10);
 assert.equal(focus.length,2);
 assert.ok(focus.every(r=>r.kind==="charge_review"));
});
