// Deterministic dispatch rules shared by UI and API. Server permission/RLS checks are separate.
export type BookingState = "unallocated" | "booked" | "unknown";
export function isOpenDispatchJob(status: unknown) {
  return !["closed","completed","cancelled","canceled","invoiced","void"].includes(String(status??"").trim().toLowerCase().replace(/[\s-]+/g,"_"));
}
export function isPlannedBooking(status: unknown) {
  return ["scheduled","confirmed"].includes(String(status??"").trim().toLowerCase());
}
export function isActiveBooking(status: unknown) {
  // Unknown states are conservatively treated as potentially active.
  return !["completed","cancelled","canceled"].includes(String(status??"").trim().toLowerCase());
}
export function bookingStates(ids: readonly string[], rows: readonly {job_id:string}[], exactCount: number|null): Record<string,BookingState> {
  const found = new Set(rows.map(row=>row.job_id));
  const complete = exactCount!==null && exactCount===rows.length;
  return Object.fromEntries(ids.map(id=>[id,found.has(id)?"booked":complete?"unallocated":"unknown"]));
}
export function validDateKey(value: string) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(value+"T12:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===value;
}
export function validBookingWindow(start: string,end: string) {
  const a=Date.parse(start),b=Date.parse(end);
  return Number.isFinite(a)&&Number.isFinite(b)&&b>a&&b-a<=7*24*3600_000;
}
export function dateTimeLocal(date:string,time:string) {
  if(!validDateKey(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return null;
  const value=new Date(date+"T"+time+":00");
  if(!Number.isFinite(value.getTime()))return null;
  // Reject non-existent local time at a spring-forward transition instead of silently moving it.
  if(value.getHours()!==Number(time.slice(0,2))||value.getMinutes()!==Number(time.slice(3)))return null;
  return value.toISOString();
}
export function canReceiveJob(branch:string, scope:{operations_scope?:string|null;home_branch_id?:string|null}|null, extras:readonly string[]) {
  if(!branch||!scope||!["company","selected","branch","own_jobs"].includes(scope.operations_scope??""))return false;
  return scope.operations_scope==="company"||scope.home_branch_id===branch||(scope.operations_scope==="selected"&&extras.includes(branch));
}
export type BookingVersion={userId:string;start:string;end:string;status:string;updatedAt:string|null};
export function sameBookingVersion(row:{user_id:string;scheduled_start:string;scheduled_end:string;assignment_status:string;updated_at:string|null}, expected:BookingVersion) {
  const localStart=Date.parse(row.scheduled_start), localEnd=Date.parse(row.scheduled_end);
  return row.user_id===expected.userId&&Number.isFinite(localStart)&&Number.isFinite(localEnd)&&
    localStart===Date.parse(expected.start)&&localEnd===Date.parse(expected.end)&&row.assignment_status===expected.status&&
    (row.updated_at===null&&expected.updatedAt===null||row.updated_at!==null&&expected.updatedAt!==null&&Number.isFinite(Date.parse(row.updated_at))&&Date.parse(row.updated_at)===Date.parse(expected.updatedAt));
}

// Accept explicit browser-local midnight bounds, including 23/25-hour UK DST days.
export function validDispatchDayRange(date:string,start:string,end:string){
  if(!validDateKey(date)||!start||!end)return false;
  const utc=Date.parse(date+"T00:00:00Z"),a=Date.parse(start),b=Date.parse(end);
  return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-utc)<=14*3600_000&&
    Math.abs(b-(utc+24*3600_000))<=14*3600_000&&b-a>=22*3600_000&&b-a<=26*3600_000;
}
