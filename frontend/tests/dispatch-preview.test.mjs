import test from "node:test";
import assert from "node:assert/strict";
import {bookingStates,canReceiveJob,isOpenDispatchJob,isActiveBooking,isPlannedBooking,sameBookingVersion,validDateKey,validBookingWindow,validDispatchDayRange,dateTimeLocal} from "../lib/service/dispatch.ts";
test("unallocated status requires a complete all-date lookup",()=>{
 assert.deepEqual(bookingStates(["a","b"],[{job_id:"a"},{job_id:"a"}],2),{a:"booked",b:"unallocated"});
 assert.deepEqual(bookingStates(["a","b"],[{job_id:"a"}],2),{a:"booked",b:"unknown"});
 assert.deepEqual(bookingStates(["a"],[],null),{a:"unknown"});
 assert.deepEqual(bookingStates(["a"],[],0),{a:"unallocated"});
});
test("booking lifecycle does not move active or completed work",()=>{
 for(const status of ["scheduled","confirmed"])assert.equal(isPlannedBooking(status),true);
 for(const status of ["travelling","in_progress","completed","cancelled","unknown"])assert.equal(isPlannedBooking(status),false);
 assert.equal(isActiveBooking("unknown"),true);
 assert.equal(isActiveBooking("cancelled"),false);
 assert.equal(isActiveBooking("completed"),false);
 for(const status of ["closed","completed","cancelled","invoiced","void"])assert.equal(isOpenDispatchJob(status),false);
});
test("receiving engineer is checked against the actual job depot",()=>{
 const scope={operations_scope:"selected",home_branch_id:"a"};
 assert.equal(canReceiveJob("a",scope,[]),true);
 assert.equal(canReceiveJob("b",scope,["b"]),true);
 assert.equal(canReceiveJob("c",scope,["b"]),false);
 assert.equal(canReceiveJob("b",{operations_scope:"branch",home_branch_id:"a"},["b"]),false);
 assert.equal(canReceiveJob("b",{operations_scope:"company"},[]),true);
 assert.equal(canReceiveJob("b",null,["b"]),false);
 assert.equal(canReceiveJob("a",{operations_scope:"unknown",home_branch_id:"a"},[]),false);
});
test("stale assignment snapshots reject changed status, user, time or update timestamp",()=>{
 const row={user_id:"u",scheduled_start:"2026-12-22T08:00:00Z",scheduled_end:"2026-12-22T10:00:00Z",assignment_status:"confirmed",updated_at:"2026-12-20T12:00:00Z"};
 const version={userId:"u",start:row.scheduled_start,end:row.scheduled_end,status:"confirmed",updatedAt:row.updated_at};
 assert.equal(sameBookingVersion(row,version),true);
 for(const patch of [{userId:"v"},{start:"2026-12-22T09:00:00Z"},{end:"2026-12-22T11:00:00Z"},{status:"scheduled"},{updatedAt:"2026-12-20T12:01:00Z"}])assert.equal(sameBookingVersion(row,{...version,...patch}),false);
 assert.equal(sameBookingVersion({...row,updated_at:null},{...version,updatedAt:null}),true);
});
test("booking dates validate actual calendar dates and multi-day windows",()=>{
 assert.equal(validDateKey("2028-02-29"),true);assert.equal(validDateKey("2026-02-29"),false);
 assert.equal(validBookingWindow("2026-12-22T08:00Z","2026-12-22T10:00Z"),true);
 assert.equal(validBookingWindow("2026-12-22T08:00Z","2026-12-30T10:00Z"),false);
 assert.equal(validBookingWindow("2026-12-22T08:00Z","2026-12-22T07:00Z"),false);
 assert.equal(dateTimeLocal("2026-02-30","08:00"),null);assert.equal(dateTimeLocal("2026-12-22","24:00"),null);
});
test("dispatch day ranges respect browser-local UK summer and DST transition boundaries",()=>{
 assert.equal(validDispatchDayRange("2026-07-01","2026-06-30T23:00:00Z","2026-07-01T23:00:00Z"),true);
 assert.equal(validDispatchDayRange("2026-03-29","2026-03-29T00:00:00Z","2026-03-29T23:00:00Z"),true);
 assert.equal(validDispatchDayRange("2026-10-25","2026-10-24T23:00:00Z","2026-10-26T00:00:00Z"),true);
 assert.equal(validDispatchDayRange("2026-12-22","2026-12-21T00:00:00Z","2026-12-22T00:00:00Z"),false);
 assert.equal(validDispatchDayRange("2026-12-22","2026-12-22T00:00:00Z","2026-12-24T00:00:00Z"),false);
});
