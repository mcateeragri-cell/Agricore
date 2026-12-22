"use client";
import Link from "next/link";
import { useEffect,useMemo,useRef,useState } from "react";
import { ArrowRight, ClipboardCheck, RefreshCw, Search, Wrench } from "lucide-react";
import WorkspaceHeader from "@/Components/ui/WorkspaceHeader";
import {useNavigationUser} from "@/Components/navigation/use-navigation-user";
import {workspaceKey,searchRecords} from "@/lib/customer-machine-workspace";
import {reviewStage,officeRights} from "@/lib/service/office-review";
import {useRegionalFormatters} from "@/lib/client/use-regional-formatters";
import type {OfficeReviewQueueResponse,OfficeReviewQueueItem} from "@/types/office-review";
type Filter="review"|"invoice_ready"|"correction"|"approved_other"|"all";
const panel="rounded-xl border border-[var(--border)] bg-[var(--surface-raised)]";
const btn="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold hover:bg-[var(--surface-muted)] disabled:opacity-50";
const mainBtn="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#103d2e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#18543f]";
const stages:Record<Filter,string>={review:"Awaiting review",invoice_ready:"Invoice-ready markers",correction:"Returned for correction",approved_other:"Other approved",all:"All submissions"};
const stageLabel=(item:OfficeReviewQueueItem)=>stages[reviewStage(item.completionStatus,item.jobStatus,item.invoiceStatus) as Filter]??"Unknown";
export default function Page(){
 const {userState,loading,switchingCompany,switchingBranch}=useNavigationUser();
 if(loading||switchingCompany||switchingBranch)return <p className="p-6 text-sm">Loading completion reviews…</p>;
 if(!userState.activeCompany)return <p className="p-6">Select a company first.</p>;
 return <Queue key={workspaceKey(userState)} companyId={userState.activeCompany.id} branchId={userState.activeBranchId} canPrepare={!!userState.branchAccess&&officeRights(userState.role??"",userState.permissions,userState.branchAccess.operationsScope).canInvoice&&userState.enabledFeatures.includes("invoices")}/>;
}
function Queue({companyId,branchId,canPrepare}:{companyId:string;branchId:string|null;canPrepare:boolean}){
 const {dateTime}=useRegionalFormatters();
 const [data,setData]=useState<OfficeReviewQueueResponse|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(true),[refresh,setRefresh]=useState(0);
 const [filter,setFilter]=useState<Filter>("review"),[search,setSearch]=useState(""),[sort,setSort]=useState("oldest"),[page,setPage]=useState(1);
 const seq=useRef(0);
 useEffect(()=>{const value=new URLSearchParams(window.location.search).get("job");if(value){setSearch(value);setFilter("all");}},[]);
 useEffect(()=>{
  const controller=new AbortController();const request=++seq.current;setLoading(true);setError("");
  void (async()=>{try{const res=await fetch("/api/office/completions",{cache:"no-store",signal:controller.signal});const body=await res.json();if(!res.ok)throw new Error(body.error||"Unable to load the review queue.");
   if(body.companyId!==companyId||body.branchId!==branchId||!Array.isArray(body.completions)||!body.counts||!body.loadedCounts)throw new Error("Workspace changed. Refresh.");
   if(request===seq.current&&!controller.signal.aborted)setData(body);
  }catch(e){if(request===seq.current&&!controller.signal.aborted){setData(null);setError(e instanceof Error?e.message:"Unable to load reviews.");}}
  finally{if(request===seq.current&&!controller.signal.aborted)setLoading(false);}})();
  return()=>{controller.abort();seq.current++;};
 },[companyId,branchId,refresh]);
 const rows=data?.completions??[];
 const counts=useMemo(()=>({review:data?.counts.submitted??0,correction:data?.counts.rejected??0,invoice_ready:rows.filter(r=>reviewStage(r.completionStatus,r.jobStatus,r.invoiceStatus)==="invoice_ready").length,approved_other:rows.filter(r=>reviewStage(r.completionStatus,r.jobStatus,r.invoiceStatus)==="approved_other").length,all:data?Object.values(data.counts).reduce((a,b)=>a+b,0):0}),[data,rows]);
 const filtered=rows.filter(r=>(filter==="all"||reviewStage(r.completionStatus,r.jobStatus,r.invoiceStatus)===filter)&&searchRecords(search,[r.jobNumber,r.customer?.name,r.technicianName,r.machine?.displayName,r.machine?.registration,r.machine?.serialNumber,r.faultReported,r.priority,r.invoiceStatus])).sort((a,b)=>{
 const aDate=Date.parse(a.submittedAt??""),bDate=Date.parse(b.submittedAt??"");
 if(!Number.isFinite(aDate))return Number.isFinite(bDate)?1:0;
 if(!Number.isFinite(bDate))return -1;
 return sort==="oldest"?aDate-bDate:bDate-aDate;
 });
 const limit=Object.entries(data?.counts??{}).some(([key,total])=>total>(data?.loadedCounts[key as keyof typeof data.loadedCounts]??0));
 const pageCount=Math.max(1,Math.ceil(filtered.length/20)),pageNo=Math.min(page,pageCount);
 const choose=(f:Filter)=>{setFilter(f);setPage(1);};
 return <main className="mx-auto max-w-[1500px] space-y-4 p-4 sm:p-6">
  <WorkspaceHeader title="Completion reviews" description="Review signed engineering work, return corrections and hand approved jobs over for invoicing." actions={<><Link href="/jobs" className={btn}><Wrench size={16}/>Jobs</Link><Link href="/invoices" className={btn}>Invoices</Link>{canPrepare&&<Link href="/invoices/from-job" className={mainBtn}>Invoice preparation</Link>}<button className={btn} disabled={loading} onClick={()=>setRefresh(v=>v+1)}><RefreshCw size={16} className={loading?"animate-spin":""}/>Refresh</button></>}/>
  {error&&<p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</p>}
  {data&&!data.canDecide&&<p className="text-sm text-[var(--text-secondary)]">Read-only access — you can inspect reviews but cannot approve or reject submissions.</p>}
  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
   {(["review","invoice_ready","correction","approved_other"] as const).map(key=><button key={key} aria-pressed={filter===key} onClick={()=>choose(key)} className={panel+" p-4 text-left hover:bg-[var(--surface-muted)] "+(filter===key?"ring-2 ring-emerald-600":"")}>
    <div className="text-xs font-semibold text-[var(--text-secondary)]">{stages[key]}</div><div className="mt-1 text-2xl font-bold tabular-nums">{loading||!data?"—":counts[key]}</div>
    {(key==="invoice_ready"||key==="approved_other")&&<p className="mt-1 text-[11px] text-[var(--text-secondary)]">Loaded approved submissions</p>}
   </button>)}
  </div>
  <section className={panel+" overflow-hidden"}>
   <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] p-3">
    {(["review","invoice_ready","correction","approved_other","all"] as Filter[]).map(f=><button key={f} aria-pressed={filter===f} onClick={()=>choose(f)} className={filter===f?mainBtn:btn}>{stages[f]}</button>)}
   </div>
   <div className="flex flex-wrap gap-2 border-b border-[var(--border)] p-3">
    <label className="flex min-w-48 flex-1 items-center gap-2 rounded-lg border border-[var(--border)] px-3"><Search size={17}/><input aria-label="Search reviews" placeholder="Search job, customer, machine or engineer…" className="min-h-10 w-full bg-transparent text-sm outline-none" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/></label>
    <select aria-label="Sort reviews" className={btn} value={sort} onChange={e=>{setSort(e.target.value);setPage(1);}}><option value="oldest">Oldest submitted first</option><option value="newest">Newest submitted first</option></select>
   </div>
   {limit&&<p className="border-b border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Up to 200 submissions per status are loaded. Search and invoice-ready markers refer only to the loaded records. Awaiting and returned counts are scoped database counts.</p>}
   {loading?<p role="status" className="p-10 text-center text-sm text-[var(--text-secondary)]">Loading completion reviews…</p>:!data?<p className="p-10 text-center text-sm">Queue unavailable.</p>:!filtered.length?<p className="p-10 text-center text-sm text-[var(--text-secondary)]">No matching loaded submissions.</p>:filtered.slice((pageNo-1)*20,pageNo*20).map(row=><article key={row.completionId} className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] p-4 last:border-0">
    <Link className="min-w-0 flex-1 basis-52 hover:underline" href={`/office/completions/${row.completionId}`}>
      <div className="flex flex-wrap items-center gap-2"><span className="font-bold">{row.jobNumber||"Job"}</span><span className="rounded-md bg-[var(--surface-muted)] px-2 py-1 text-xs font-semibold">{stageLabel(row)}</span>{["high","urgent","critical","emergency"].includes(row.priority?.toLowerCase())&&<span className="rounded-md bg-red-100 px-2 py-1 text-xs font-semibold text-red-900">{row.priority}</span>}</div>
      <p className="mt-1 text-sm font-medium">{row.customer?.name||"Customer unavailable"}</p><p className="text-xs text-[var(--text-secondary)]">{[row.machine?.displayName,row.machine?.registration].filter(Boolean).join(" · ")||"Machine unavailable"}</p>
    </Link>
    <div className="min-w-0 flex-1 basis-44"><p className="text-sm font-medium">{row.technicianName||"Engineer not recorded"}</p><p className="text-xs text-[var(--text-secondary)]">{dateTime(row.submittedAt)}</p><p className="mt-1 line-clamp-2 text-xs text-[var(--text-secondary)]">{row.faultReported}</p></div>
    <Link href={`/jobs/${row.jobId}`} className={btn}>Job card</Link><Link href={`/office/completions/${row.completionId}`} className={row.completionStatus==="submitted"?mainBtn:btn}><ClipboardCheck size={16}/>{row.completionStatus==="submitted"?"Review":"View review"}<ArrowRight size={15}/></Link>
   </article>)}
   <div className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs"><span>{loading?"Loading…":`${filtered.length} matching loaded submissions`}</span><div className="flex items-center gap-2"><button className={btn} disabled={pageNo===1} onClick={()=>setPage(pageNo-1)}>Previous</button><span>{pageNo} / {pageCount}</span><button className={btn} disabled={pageNo===pageCount} onClick={()=>setPage(pageNo+1)}>Next</button></div></div>
  </section>
 </main>;
}
