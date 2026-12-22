import test from "node:test";
import assert from "node:assert/strict";
import {clippedHours,shiftDayKey,matchesPlanner,isUrgent,canReassign,byTechnician} from "../lib/service/planner.ts";
const from=new Date("2026-12-22T00:00:00Z"),to=new Date("2026-12-23T00:00:00Z");
test("calendar and workshop hours are clipped to the selected half-open period",()=>{
 assert.equal(clippedHours("2026-12-21T22:00:00Z","2026-12-22T02:00:00Z",from,to),2);
 assert.equal(clippedHours("2026-12-22T22:00:00Z","2026-12-23T04:00:00Z",from,to),2);
 assert.equal(clippedHours("2026-12-20T00:00:00Z",from.toISOString(),from,to),0);
 assert.equal(clippedHours(to.toISOString(),"2026-12-24T00:00:00Z",from,to),0);
 assert.equal(clippedHours("invalid",to.toISOString(),from,to),0);
 assert.equal(clippedHours(to.toISOString(),from.toISOString(),from,to),0);
});
test("calendar day keys cross month, year and daylight saving boundaries",()=>{
 assert.equal(shiftDayKey("2026-12-31",1),"2027-01-01");
 assert.equal(shiftDayKey("2026-03-29",-1),"2026-03-28");
 assert.equal(shiftDayKey("2028-02-28",1),"2028-02-29");
 assert.equal(shiftDayKey("2026-02-30",1),"2026-02-30");
});
test("planner search matches multiple terms across job fields",()=>{
 assert.equal(matchesPlanner("deere hydraulics","Job 123","John Deere 6150","Hydraulics failed"),true);
 assert.equal(matchesPlanner("deere massey","John Deere"),false);
 assert.equal(matchesPlanner("",null),true);
 assert.equal(isUrgent(" HIGH "),true);
 assert.equal(isUrgent("normal"),false);
});
test("only planned or confirmed work may use quick reassignment",()=>{
 for(const state of ["scheduled","confirmed"])assert.equal(canReassign(state),true);
 for(const state of ["cancelled","completed","in_progress","unknown"])assert.equal(canReassign(state),false);
});
test("grouping keeps all assignments for the same technician in sequence",()=>{
 const a={userId:"a",id:"1"}, b={userId:"b",id:"2"},c={userId:"a",id:"3"};
 const map=byTechnician([a,b,c]);assert.deepEqual(map.get("a"),[a,c]);assert.deepEqual(map.get("b"),[b]);assert.equal(map.has("c"),false);
});
