"use client";
import Link from "next/link";
import { useEffect,useState } from "react";
import { ChevronRight } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { selectedBranches,hasScope,displayStatus,jobState,searchRecords } from "@/lib/customer-machine-workspace";
import { canViewFinancialInformation,isFieldRole,type UserNavigationState } from "@/Components/navigation/navigation-types";
import { roleCommercialScope } from "@/lib/commercial/department-scope";
import { SearchBox,recordControl,recordPanel } from "./RecordDirectory";
type Kind="jobs"|"quotes"|"invoices";
type Row={id:string;reference:string;detail:string;status:string;date:string};
const permitted=(u:UserNavigationState,p:string[])=>p.some(v=>u.permissions.includes(v));
const admin=(u:UserNavigationState)=>["platform_admin","super_admin"].includes(u.platformRole??"")||["company_admin","administrator"].includes(u.role??"");
function effectiveRole(u:UserNavigationState){return ["platform_admin","super_admin"].includes(u.platformRole??"")?"company_admin":u.role??"";}
function scopeFor(u:UserNavigationState,kind:Kind){return kind==="invoices"?selectedBranches(u.activeFinanceBranchId,u.branchAccess,"finance"):selectedBranches(u.activeBranchId,u.branchAccess,"operations");}
export function canHistory(u:UserNavigationState,kind:Kind){
 if(!u.enabledFeatures.includes(kind)||isFieldRole(u.role)||!hasScope(scopeFor(u,kind)))return false;
 if(kind==="jobs")return u.branchAccess?.operationsScope!=="own_jobs"&&(admin(u)||permitted(u,["jobs.view","jobs.edit","jobs.manage"]));
 return canViewFinancialInformation(u)&&roleCommercialScope(effectiveRole(u))!=="none"&&(admin(u)||permitted(u,[kind+".view",kind+".manage"]));
}
export default function RecordHistory({user,customerId,machineId,kind}:{user:UserNavigationState;customerId:string;machineId?:string;kind:Kind}){
 const [rows,setRows]=useState<Row[]>([]),[total,setTotal]=useState<number|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[search,setSearch]=useState(""),[filter,setFilter]=useState("all"),[retry,setRetry]=useState(0);
 useEffect(()=>{
  let live=true;
  async function load(){
   setLoading(true);setError("");setRows([]);setTotal(null);
   try {
    if(!canHistory(user,kind)||!user.activeCompany)throw new Error("This history is unavailable in your current workspace.");
    const company=user.activeCompany.id,scope=scopeFor(user,kind);
    let result: {data:Row[];count:number|null};
    if(kind==="jobs"){
     let q=supabase.from("jobs").select("id,job_number,status,fault_reported,opened_date",{count:"exact"}).eq("company_id",company).eq("customer_id",customerId);
     if(scope!==null)q=q.in("branch_id",scope);
     if(machineId)q=q.eq("machine_id",machineId);
     const r=await q.order("created_at",{ascending:false}).order("id",{ascending:false}).limit(100);
     if(r.error)throw r.error;
     result={data:(r.data??[]).map(x=>({id:x.id,reference:x.job_number||"Job",detail:x.fault_reported||"",status:x.status||"",date:x.opened_date||""})),count:r.count};
    }else{
     const dept=roleCommercialScope(effectiveRole(user));
     let ownId:string|null=null;
     if(effectiveRole(user)==="salesperson"){
      const {data,error}=await supabase.auth.getUser();
      if(error||!data.user)throw new Error("Unable to verify your sales account.");
      ownId=data.user.id;
     }
     if(kind==="quotes"){
      let q=supabase.from("quotes").select("id,quote_number,title,status,quote_date",{count:"exact"}).eq("company_id",company).eq("customer_id",customerId);
      if(scope!==null)q=q.in("branch_id",scope);
      if(dept!=="all")q=q.eq("commercial_type",dept);
      if(ownId)q=q.eq("created_by",ownId);
      if(machineId)q=q.eq("machine_id",machineId);
      const r=await q.order("created_at",{ascending:false}).order("id",{ascending:false}).limit(100);
      if(r.error)throw r.error;
      result={data:(r.data??[]).map(x=>({id:x.id,reference:x.quote_number||"Quote",detail:x.title||"",status:x.status||"",date:x.quote_date||""})),count:r.count};
     }else{
      let q=supabase.from("invoices").select("id,invoice_number,status,issue_date,due_date",{count:"exact"}).eq("company_id",company).eq("customer_id",customerId);
      if(scope!==null)q=q.in("branch_id",scope);
      if(dept!=="all")q=q.eq("commercial_type",dept);
      if(ownId)q=q.eq("created_by",ownId);
      const r=await q.order("created_at",{ascending:false}).order("id",{ascending:false}).limit(100);
      if(r.error)throw r.error;
      result={data:(r.data??[]).map(x=>({id:x.id,reference:x.invoice_number||"Invoice",detail:x.due_date?"Due "+x.due_date.slice(0,10):"",status:x.status||"",date:x.issue_date||""})),count:r.count};
     }
    }
    if(live){setRows(result.data);setTotal(result.count);}
   }catch(e){if(live)setError(e&&typeof e==="object"&&"message" in e?String(e.message):"Unable to load history.");}finally{if(live)setLoading(false);}
  }
  void load();return()=>{live=false;};
 },[user,customerId,machineId,kind,retry]);
 const filtered=rows.filter(r=>(filter==="all"||jobState(r.status)===filter)&&searchRecords(search,[r.reference,r.detail,r.status,r.date]));
 return <section className={recordPanel+" overflow-hidden"}><header className="space-y-3 border-b border-[var(--border)] p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-bold capitalize">{kind}</h2><button className={recordControl} onClick={()=>setRetry(n=>n+1)}>Refresh</button></div><div className="flex flex-wrap gap-2"><SearchBox value={search} onChange={setSearch} placeholder={"Search recent "+kind}/>{kind==="jobs"&&<select aria-label="Job status" className={recordControl} value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All statuses</option><option value="active">Active</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option><option value="unknown">Unknown</option></select>}</div></header>
 {loading?<p role="status" className="p-6">Loading {kind}…</p>:error?<p role="alert" className="p-4 text-red-700 dark:text-red-300">{error}</p>:<><p className="px-4 py-3 text-sm text-[var(--text-secondary)]">Showing {filtered.length} matching of {rows.length} recent records{total!==null?` · ${total} visible in this scope`:""}. {total!==null&&total>rows.length?"Older records are in the main register.":""}</p>{filtered.length===0?<p className="p-6 text-[var(--text-secondary)]">No matching records.</p>:<ul className="divide-y divide-[var(--border)]">{filtered.map(r=><li key={r.id}><Link prefetch={false} href={`/${kind}/${r.id}`} className="flex items-center justify-between gap-3 p-4 hover:bg-[var(--surface-muted)]"><div className="min-w-0"><p className="font-semibold">{r.reference}</p><p className="truncate text-sm text-[var(--text-secondary)]">{r.detail||"—"}</p><p className="text-xs text-[var(--text-secondary)]">{r.date.slice(0,10)||"Date not recorded"}</p></div><span className="flex shrink-0 items-center gap-2 text-sm capitalize">{displayStatus(r.status)}<ChevronRight size={16}/></span></Link></li>)}</ul>}</>}
 </section>;
}
