import { test } from "node:test";
import assert from "node:assert/strict";
import { filterJobs, matchesJobView, resolveJobContext, invoiceBlockReason } from "../lib/service/workflow.ts";

const fixture = (id, fields = {}) => ({ id, jobNumber: "JOB-" + id, status: "open", priority: "normal", customerName: "Hill Farm", machineName: "Kuhn", engineerName: "James", faultReported: "Electrical fault", openedDate: "2026-12-19", registration: "AB123", ...fields });
test("active work includes waiting jobs, not completed, cancelled or unknown states", () => {
  for (const state of ["open", "in_progress", "waiting_parts", "waiting_customer"]) assert.equal(matchesJobView(state, "active"), true);
  for (const state of ["completed", "cancelled", "unknown"]) assert.equal(matchesJobView(state, "active"), false);
  assert.equal(matchesJobView("unknown", "all"), true);
});
test("worklist applies search, status, priority and ordering without mutating input", () => {
  const rows = [fixture("3", {status: "waiting_parts", priority: "urgent"}), fixture("2", {status: "completed", priority: "urgent"}), fixture("1", {customerName: "Abbey Farm", priority: "urgent"})];
  assert.deepEqual(filterJobs(rows, "active", "urgent", "  kuhn  ", "newest").map(x=>x.id), ["3", "1"]);
  assert.deepEqual(filterJobs(rows, "all", "all", "AB123", "oldest").map(x=>x.id), ["1", "2", "3"]);
  assert.deepEqual(filterJobs(rows, "all", "all", "", "customer").map(x=>x.id), ["1", "3", "2"]);
  assert.deepEqual(rows.map(x=>x.id), ["3", "2", "1"]);
});
test("context is accepted only when both records are in scope and related", () => {
  const customers = [{id:"customer-a"}, {id:"customer-b"}];
  const machines = [{id:"machine-a", customerId:"customer-a", hours:0}, {id:"machine-b", customerId:"customer-b", hours:200}];
  assert.deepEqual(resolveJobContext(customers,machines,"customer-a","machine-a"), {customerId:"customer-a",machineId:"machine-a",hours:"0",unavailable:false});
  assert.deepEqual(resolveJobContext(customers,machines,"customer-a",""), {customerId:"customer-a",machineId:"",hours:"",unavailable:false});
  assert.deepEqual(resolveJobContext(customers,machines,"customer-a","machine-b"), {customerId:"customer-a",machineId:"",hours:"",unavailable:true});
  assert.deepEqual(resolveJobContext(customers,machines,"foreign","machine-a"), {customerId:"",machineId:"",hours:"",unavailable:true});
});
test("invoice readiness requires saved completion, stopped timers and billable items", () => {
  const ready = {savedStatus:"completed", draftStatus:"completed", dirty:false,timersRunning:false,labourValue:50,partsValue:0};
  assert.equal(invoiceBlockReason(ready),"");
  for (const blocked of [{savedStatus:"open"}, {draftStatus:"open"}, {dirty:true}, {timersRunning:true}, {labourValue:0}]) assert.notEqual(invoiceBlockReason({...ready,...blocked}),"");
  assert.equal(invoiceBlockReason({...ready,labourValue:0,partsValue:10}),"");
});
