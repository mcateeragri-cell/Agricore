// Shared, deterministic helpers for customer/machine workspaces.
import type { BranchAccessState, UserNavigationState } from "@/Components/navigation/navigation-types";

export const DIRECTORY_CAP=2000;
export const DIRECTORY_BATCH=250;
export type Scope = string[] | null; // null is company-wide; [] is denied
export function selectedBranches(active:string|null|undefined, access:BranchAccessState|null|undefined, area:"operations"|"finance"):Scope {
  if(!access)return [];
  const scope=area==="finance"?access.financeScope:access.operationsScope;
  const ids=area==="finance"?access.accessibleFinanceBranchIds:access.accessibleOperationalBranchIds;
  if(scope==="none")return [];
  if(active)return ids.includes(active)?[active]:[];
  if(scope==="company")return null;
  return [...new Set(ids)];
}
export function hasScope(scope:Scope){return scope===null||scope.length>0;}
export function inScope(branch:string|null|undefined, scope:Scope){return scope===null||!!branch&&scope.includes(branch);}
export function workspaceKey(user:UserNavigationState) {
  return JSON.stringify([user.activeCompany?.id,user.email,user.role,user.platformRole,user.activeBranchId,user.activeFinanceBranchId,user.branchAccess,user.permissions,user.enabledFeatures]);
}
export function customerName(business:string|null|undefined,contact:string|null|undefined){return business?.trim()||contact?.trim()||"Unnamed customer";}
export function missingCustomer(c:{phone:string;address:string;postcode:string}) {
  return (["phone","address","postcode"] as const).filter(key=>!c[key].trim());
}
export function missingMachine(m:{year:string;registration:string;serialNumber:string;hours:string}){
  return [...(!m.year.trim()?["year"]:[]),...(!m.registration.trim()&&!m.serialNumber.trim()?["reg / serial"]:[]),...(finiteNonNegative(m.hours)===null?["hours"]:[])];
}
export function searchRecords(query:string,values:(string|null|undefined)[]){
  const terms=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const haystack=values.filter(Boolean).join(" ").toLowerCase();
  return terms.every(term=>haystack.includes(term));
}
export function finiteNonNegative(value:unknown):number|null {
  if(value===null||value===undefined||typeof value==="string"&&!value.trim()||!["number","string"].includes(typeof value))return null;
  const n=Number(value);return Number.isFinite(n)&&n>=0?n:null;
}
export function hourLabel(value:string|number|null|undefined){
  const n=finiteNonNegative(value);return n===null?"—":n.toLocaleString("en-GB")+" hrs";
}
export function validMachineFields(year:string,hours:string,weekly:string){
  if(year.trim()&&(!/^\d{4}$/.test(year.trim())||Number(year)<1800||Number(year)>new Date().getFullYear()+1))return "Enter a valid four-digit machine year.";
  if(hours.trim()&&finiteNonNegative(hours)===null)return "Enter valid non-negative machine hours.";
  const perWeek=finiteNonNegative(weekly);if(perWeek===null||perWeek>168)return "Estimated weekly hours must be between 0 and 168.";
  return "";
}
export function validDay(value:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const d=new Date(value+"T12:00:00Z");return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;
}
export function validateHourReading(input:{hours:string;date:string;currentHours:string|number|null;latest:{hours:number;date:string}|null;today:string}){
  const n=finiteNonNegative(input.hours),current=finiteNonNegative(input.currentHours);
  if(n===null)return "Enter valid non-negative meter hours.";
  if(!validDay(input.date)||input.date>input.today)return "Enter a valid reading date no later than today.";
  if(input.latest&&(!validDay(input.latest.date)||finiteNonNegative(input.latest.hours)===null))return "Latest history is invalid. Review it before recording hours.";
  if(input.latest&&input.date<input.latest.date)return "Backdated readings need office review; select a date on or after the latest reading.";
  if(n<Math.max(current??0,input.latest?.hours??0))return "This reading is lower than the recorded meter. Review the machine history before changing it.";
  if(input.latest&&input.date===input.latest.date&&n===input.latest.hours)return "This date and meter reading are already recorded.";
  return "";
}
export function normaliseStatus(value:string|null|undefined){return (value??"").trim().toLowerCase().replace(/[\s-]+/g,"_");}
export function jobState(status:string|null|undefined){
  const v=normaliseStatus(status);
  if(["cancelled","canceled","void"].includes(v))return "cancelled";
  if(["completed","closed","invoiced"].includes(v))return "completed";
  return ["open","in_progress","waiting_parts","waiting_customer"].includes(v)?"active":"unknown";
}
export function displayStatus(status:string|null|undefined){return normaliseStatus(status).replace(/_/g," ")||"Unknown";}
export async function loadBoundedRecords<T>(read:(start:number,end:number,first:boolean)=>PromiseLike<{data:T[]|null;error:{message:string}|null;count:number|null}>, cap=DIRECTORY_CAP, batch=DIRECTORY_BATCH){
  const rows:T[]=[];let total:number|null=null;
  for(let start=0;start<cap;start+=batch){
    const size=Math.min(batch,cap-start);
    const res=await read(start,start+size-1,start===0);
    if(res.error)throw new Error(res.error.message);
    if(start===0)total=res.count;
    rows.push(...(res.data??[]));
    if(!res.data||res.data.length<size||total!==null&&rows.length>=total)break;
  }
  return {rows,total,limited:total===null?rows.length>=cap:total>rows.length};
}
