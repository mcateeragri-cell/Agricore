"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { invoiceFocusId, focusedInvoiceEntry } from "@/lib/service/invoice-workflow";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, ClipboardCheck, FileText, RefreshCw, Search, SkipForward } from "lucide-react";
import WorkspaceHeader from "@/Components/ui/WorkspaceHeader";
import JobInvoicePreparation,{type InvoicePreparationState,type InvoicePreparationSaved} from "@/Components/invoices/JobInvoicePreparation";
import { useNavigationUser } from "@/Components/navigation/use-navigation-user";
import { workspaceKey, searchRecords } from "@/lib/customer-machine-workspace";
import { officeRights, invoiceQueueDepots, officeBranchIds, nextInvoiceCandidate, orderedInvoiceQueue, verifiedInvoiceQueueResponse, type InvoiceQueueScope, type InvoiceQueueResponse, type InvoiceQueueEntry } from "@/lib/service/office-review";

type Outcome={kind:"saved"|"existing"|"deferred"|"uncertain";invoiceId?:string;warning?:string};
type View="ready"|"exception"|"all";
const emptyState:InvoicePreparationState={saving:false,edited:false,uncertain:false};
const btn="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold hover:bg-[var(--surface-muted)] disabled:opacity-50";
const primary="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#103d2e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#18543f] disabled:opacity-50";
const panel="rounded-xl border border-[var(--border)] bg-[var(--surface-raised)]";
const labels:Record<Outcome["kind"],string>={saved:"Draft saved",existing:"Existing invoice · check",deferred:"Deferred this session",uncertain:"Verify save result"};

export default function Page(){ return <Suspense fallback={<p className="p-6">Loading invoice queue…</p>}><QueuePage/></Suspense>; }
function QueuePage(){
 const params=useSearchParams(); const focus=invoiceFocusId(params.get("job"));
 const {userState,loading,switchingCompany,switchingBranch}=useNavigationUser();
 if(loading||switchingCompany||switchingBranch)return <p className="p-6">Loading invoice queue…</p>;
 if(!userState.activeCompany)return <p className="p-6">Select a company first.</p>;
 const access=userState.branchAccess;
 if(!access||!officeRights(userState.role??"",userState.permissions,access.operationsScope).canInvoice||!userState.enabledFeatures.includes("jobs")||!userState.enabledFeatures.includes("invoices"))return <p className="p-6">Invoice preparation is not available for your current account.</p>;
 const depots=invoiceQueueDepots(officeBranchIds(userState.activeBranchId,access.accessibleOperationalBranchIds),officeBranchIds(userState.activeFinanceBranchId,access.accessibleFinanceBranchIds));
 if(!depots.length)return <main className="mx-auto max-w-3xl space-y-4 p-6"><WorkspaceHeader title="Invoice preparation"/><p className={panel+" p-4"}>Select matching authorised operational and finance depots before preparing invoices.</p><Link href="/invoices" className={btn}>Invoices</Link></main>;
 const scope={companyId:userState.activeCompany.id,branchId:userState.activeBranchId,financeBranchId:userState.activeFinanceBranchId};
 return <InvoiceQueue key={workspaceKey(userState)} scope={scope} focus={focus} depotNames={Object.fromEntries(userState.branches.map(b=>[b.id,b.name]))}/>;
}
function InvoiceQueue({scope,depotNames,focus}:{scope:InvoiceQueueScope;depotNames:Record<string,string>;focus:string|null}){
 const [data,setData]=useState<InvoiceQueueResponse|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[refresh,setRefresh]=useState(0);
 const [view,setView]=useState<View>("ready"),[search,setSearch]=useState(""),[sort,setSort]=useState<"priority"|"oldest"|"newest">("priority"),[limit,setLimit]=useState(25);
 const [activeId,setActiveId]=useState<string|null>(null),[editorState,setEditorState]=useState<InvoicePreparationState>(emptyState),[outcomes,setOutcomes]=useState<Record<string,Outcome>>({});
 const editorRef=useRef<HTMLElement|null>(null),scrollRequested=useRef(false);
 const scopeQuery=new URLSearchParams({companyId:scope.companyId,branchId:scope.branchId??"",financeBranchId:scope.financeBranchId??""}).toString();
 useEffect(()=>{
  const controller=new AbortController();setData(null);setLoading(true);setError("");
  void(async()=>{try{
   const r=await fetch("/api/office/invoices/queue?"+scopeQuery,{cache:"no-store",signal:controller.signal}),body=await r.json();
   if(!r.ok||!verifiedInvoiceQueueResponse(body,scope))throw new Error(body.error||"Unable to verify the invoice queue.");
   if(!controller.signal.aborted)setData(body);
  }catch(e){if(!controller.signal.aborted){setData(null);setError(e instanceof Error?e.message:"Invoice queue unavailable.");}}
  finally{if(!controller.signal.aborted)setLoading(false);}})();
  return()=>controller.abort();
 },[scopeQuery,refresh]);
 useEffect(()=>{if(activeId&&scrollRequested.current){scrollRequested.current=false;if(window.matchMedia("(max-width: 1279px)").matches)editorRef.current?.scrollIntoView({block:"start",behavior:"smooth"});}},[activeId]);
 const entries=useMemo(()=>orderedInvoiceQueue(data?.entries??[],sort),[data,sort]);
 const focused=focusedInvoiceEntry(entries,focus);
 const active=entries.find(e=>e.id===activeId);
 const excluded=useMemo(()=>new Set(Object.keys(outcomes)),[outcomes]);
 const remaining=entries.filter(e=>e.kind==="ready"&&!excluded.has(e.id)).length;
 const saved=Object.values(outcomes).filter(o=>o.kind==="saved").length;
 const followup=Object.values(outcomes).filter(o=>o.kind==="uncertain"||o.kind==="existing"||o.kind==="saved"&&o.warning).length;
 const nextId=nextInvoiceCandidate(entries,activeId,excluded);
 const filtered=entries.filter(e=>(view==="all"||e.kind===view)&&searchRecords(search,[e.jobNumber,e.customerName,e.machineName,e.fault,e.reason,e.priority,depotNames[e.branchId],outcomes[e.id]?labels[outcomes[e.id].kind]:""]));
 function mark(id:string,outcome:Outcome){setOutcomes(old=>({...old,[id]:outcome}));}
 function canLeave(){
  if(editorState.saving)return false;
  if(activeId&&editorState.uncertain){
   if(!window.confirm("The save outcome may be uncertain. Verify the existing invoice or job before retrying. Leave this job flagged for checking?"))return false;
   if(!outcomes[activeId]||outcomes[activeId].kind==="deferred")mark(activeId,{kind:"uncertain"});
  }else if(editorState.edited&&!window.confirm("Discard the unsaved invoice preparation changes for this job?"))return false;
  return true;
 }
 function open(id:string){
  if(id===activeId)return;
  if(!canLeave())return;
  const target=entries.find(e=>e.id===id);
  if(!target||target.kind!=="ready"||outcomes[id]?.kind==="saved"||outcomes[id]?.kind==="existing")return;
  setEditorState(emptyState);scrollRequested.current=true;setActiveId(id);
 }
 function skip(){
  if(!activeId||editorState.saving||outcomes[activeId]?.kind==="saved"||outcomes[activeId]?.kind==="existing")return;
  if(!canLeave())return;
  if(!editorState.uncertain)mark(activeId,{kind:"deferred"});
  setEditorState(emptyState);setActiveId(nextId);
 }
 function reload(){
  if(!canLeave())return;
  setEditorState(emptyState);setActiveId(null);setRefresh(n=>n+1);
 }
 function onSaved(id:string,result:InvoicePreparationSaved){mark(id,{kind:"saved",invoiceId:result.id,warning:result.warning});}
 function onExisting(id:string,invoiceId:string){setOutcomes(old=>old[id]?.kind==="saved"?old:{...old,[id]:{kind:"existing",invoiceId}});}
 function onVerified(id:string){setOutcomes(old=>{if(!old[id]||!["deferred","uncertain"].includes(old[id].kind))return old;const copy={...old};delete copy[id];return copy;});}
 const rowDate=(e:InvoiceQueueEntry)=>e.completedDate?new Date(e.completedDate+"T12:00:00Z").toLocaleDateString("en-GB",{timeZone:"UTC"}):"Completion date not recorded";
 return <main className="mx-auto max-w-[1800px] space-y-4 px-4 py-5 sm:px-6 lg:px-8">
  <WorkspaceHeader title="Invoice preparation" description="Review completed jobs, check charges and save one draft at a time." actions={<>
   <Link href="/invoices" className={btn} onClick={e=>{if(!canLeave())e.preventDefault();}}><FileText size={16}/>Invoices</Link>
   <Link href="/office/completions" className={btn} onClick={e=>{if(!canLeave())e.preventDefault();}}><ClipboardCheck size={16}/>Completion reviews</Link>
   <button type="button" className={btn} onClick={reload} disabled={loading||editorState.saving}><RefreshCw size={16} className={loading?"animate-spin":""}/>Refresh queue</button>
  </>}/>
  {focus&&data&&<section className={panel+" flex flex-wrap items-center justify-between gap-3 p-4"}><div><p className="font-semibold">Requested job {focused?.jobNumber??"not available"}</p><p className="text-sm text-[var(--text-secondary)]">{focused?focused.kind==="ready"?"Open this job in the preparation workspace.":focused.reason:"This job is not in the current authorised queue. It may already be invoiced or outside the selected depots."}</p></div>{focused&&focused.kind==="ready"&&!excluded.has(focused.id)&&<button type="button" className={primary} disabled={editorState.saving} onClick={()=>{open(focused.id);}}>Prepare requested job <ArrowRight size={16}/></button>}{focused&&focused.kind!=="ready"&&<Link href={`/jobs/${encodeURIComponent(focused.id)}`} className={btn} onClick={e=>{if(!canLeave())e.preventDefault();}}>Open job card</Link>}</section>}
  {error&&<p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900">{error}</p>}
  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
   {([{label:"Awaiting preparation",value:data?remaining:"—",target:"ready"},{label:"Needs office review",value:data?data.counts.exception:"—",target:"exception"},{label:"Drafts saved this session",value:saved},{label:"Results needing verification",value:followup}] as const).map((c,i)=><div key={c.label} className={panel+" p-4"}>{i<2&&"target" in c?<button type="button" className="w-full text-left" onClick={()=>{setView(c.target);setLimit(25);}}><p className="text-xs font-semibold text-[var(--text-secondary)]">{c.label}</p><p className="mt-1 text-2xl font-bold tabular-nums">{c.value}</p></button>:<><p className="text-xs font-semibold text-[var(--text-secondary)]">{c.label}</p><p className="mt-1 text-2xl font-bold tabular-nums">{c.value}</p></>}</div>)}
  </div>
  {data&&<p className="text-xs text-[var(--text-secondary)]">Checked {new Date(data.asOf).toLocaleString("en-GB")} · {data.checked} completed jobs in matching operational and finance depots · {data.counts.linked} already linked, excluded from preparation. Counts apply to this snapshot; each job is rechecked before saving.</p>}
  {followup>0&&<section className={panel+" space-y-2 p-3"}><h2 className="text-sm font-semibold">Check these records before retrying or sending</h2><ul className="space-y-1 text-sm">{Object.entries(outcomes).filter(([,o])=>o.kind==="uncertain"||o.kind==="existing"||o.kind==="saved"&&o.warning).map(([id,o])=><li key={id} className="flex flex-wrap items-center justify-between gap-2"><span>{entries.find(e=>e.id===id)?.jobNumber??id.slice(0,8)} · {o.warning||labels[o.kind]}</span><Link className="font-semibold underline" href={o.invoiceId?`/invoices/${encodeURIComponent(o.invoiceId)}`:`/jobs/${encodeURIComponent(id)}`} onClick={e=>{if(!canLeave())e.preventDefault();}}>Open record</Link></li>)}</ul></section>}
  <div className="grid items-start gap-4 xl:grid-cols-[minmax(280px,330px)_minmax(0,1fr)]">
   <section className={panel+" min-w-0 overflow-hidden"} aria-label="Completed job queue">
    <div className="space-y-3 border-b border-[var(--border)] p-3">
     <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Job queue</h2>{!active&&<button type="button" className={primary} disabled={!nextId||loading} onClick={()=>nextId&&open(nextId)}>Start next <ArrowRight size={15}/></button>}</div>
     <nav className="flex flex-wrap gap-1" aria-label="Queue status">{([["ready","Prepare"],["exception","Review"],["all","All"]] as const).map(([value,label])=><button type="button" key={value} aria-pressed={view===value} className={view===value?primary:btn} onClick={()=>{setView(value);setLimit(25);}}>{label}</button>)}</nav>
     <label className="flex items-center gap-2 rounded-lg border border-[var(--border)] px-2"><Search size={16}/><input aria-label="Search invoice queue" placeholder="Job, customer, machine…" value={search} onChange={e=>{setSearch(e.target.value);setLimit(25);}} className="min-h-10 w-full bg-transparent text-sm outline-none"/></label>
     <select className={btn+" w-full"} aria-label="Job queue sort" value={sort} onChange={e=>{setSort(e.target.value as typeof sort);setLimit(25);}}><option value="priority">Priority, then oldest</option><option value="oldest">Oldest first</option><option value="newest">Newest first</option></select>
    </div>
    <div className="max-h-[65vh] overflow-y-auto xl:max-h-[calc(100vh-320px)] min-h-40">
     {loading?<p role="status" className="p-4 text-sm text-[var(--text-secondary)]">Checking completed jobs…</p>:!data?<p className="p-4 text-sm">Queue unavailable.</p>:!filtered.length?<p className="p-4 text-sm text-[var(--text-secondary)]">No matching jobs in this queue.</p>:<ul className="divide-y divide-[var(--border)]">{filtered.slice(0,limit).map(e=>{const outcome=outcomes[e.id],selected=e.id===activeId;return <li key={e.id} className={selected?"bg-[var(--surface-muted)]":""}>
      {e.kind==="ready"&&!["saved","existing"].includes(outcome?.kind??"")?<button type="button" aria-pressed={selected} disabled={editorState.saving} className="w-full p-3 text-left hover:bg-[var(--surface-muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-emerald-600 disabled:opacity-60" onClick={()=>open(e.id)}><div className="flex items-center justify-between gap-2"><p className="font-bold">{e.jobNumber}</p><ArrowRight size={15}/></div><p className="mt-1 break-words text-sm font-semibold">{e.customerName}</p><p className="text-xs text-[var(--text-secondary)] break-words">{[e.machineName,depotNames[e.branchId],rowDate(e)].filter(Boolean).join(" · ")}</p><p className="mt-1 text-xs text-[var(--text-secondary)] line-clamp-2">{e.fault||e.reason}</p>{outcome&&<p className="mt-1 text-xs font-semibold text-amber-700">{labels[outcome.kind]}</p>}</button>:<div className="space-y-1 p-3"><div className="flex justify-between gap-2"><p className="font-bold">{e.jobNumber}</p><span className="text-xs font-semibold text-[var(--text-secondary)]">{outcome?labels[outcome.kind]:"Check required"}</span></div><p className="text-sm break-words">{e.customerName}</p><p className="text-xs text-[var(--text-secondary)] break-words">{outcome?.warning||(!outcome?e.reason:"")}</p><div className="flex flex-wrap gap-2 pt-1"><Link href={outcome?.invoiceId?`/invoices/${encodeURIComponent(outcome.invoiceId)}`:`/jobs/${encodeURIComponent(e.id)}`} className="text-xs font-semibold underline" onClick={ev=>{if(!canLeave())ev.preventDefault();}}>{outcome?.invoiceId?"Open invoice":"Open job"}</Link>{!outcome&&e.completionId&&<Link href={`/office/completions/${encodeURIComponent(e.completionId)}`} className="text-xs font-semibold underline" onClick={ev=>{if(!canLeave())ev.preventDefault();}}>Review completion</Link>}</div></div>}
     </li>})}</ul>}
     {filtered.length>limit&&<button type="button" className={btn+" m-2"} onClick={()=>setLimit(n=>n+25)}>Show more ({filtered.length-limit})</button>}
    </div>
   </section>
   <section ref={editorRef} className="min-w-0 scroll-mt-4 space-y-3" aria-label="Selected job invoice">
    {active?<><div className={panel+" flex flex-wrap items-center justify-between gap-2 p-3"}><p className="text-sm font-semibold">{active.jobNumber} · {outcomes[active.id]?labels[outcomes[active.id].kind]:"In review"}</p><div className="flex flex-wrap gap-2">{!["saved","existing"].includes(outcomes[active.id]?.kind??"")&&<button type="button" className={btn} disabled={editorState.saving} onClick={skip}><SkipForward size={15}/>Defer</button>}<button type="button" className={primary} disabled={!nextId||editorState.saving} onClick={()=>nextId&&open(nextId)}>Next job <ArrowRight size={16}/></button></div></div>
     <JobInvoicePreparation key={active.id} jobId={active.id} scope={scope} embedded onStateChange={setEditorState} onSaved={r=>onSaved(active.id,r)} onExisting={id=>onExisting(active.id,id)} onVerified={()=>onVerified(active.id)}/>
    </>:<div className={panel+" flex min-h-72 flex-col items-center justify-center gap-3 p-8 text-center"}><FileText size={32} className="text-[var(--text-secondary)]"/><h2 className="text-lg font-semibold">Select a job to prepare</h2><p className="max-w-md text-sm text-[var(--text-secondary)]">The invoice preview loads the job's current labour, parts, billing details and review status. Nothing is saved until you confirm.</p>{nextId&&<button type="button" className={primary} onClick={()=>open(nextId)}>Start next job <ArrowRight size={16}/></button>}</div>}
   </section>
  </div>
 </main>;
}
