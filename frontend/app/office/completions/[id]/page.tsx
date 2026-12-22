"use client";
import Link from "next/link";
import { invoiceQueueHref } from "@/lib/service/invoice-workflow";
import {useParams} from "next/navigation";
import {useEffect,useRef,useState} from "react";
import {ArrowLeft,ClipboardCheck,RefreshCw,ArrowRight} from "lucide-react";
import WorkspaceHeader from "@/Components/ui/WorkspaceHeader";
import {useNavigationUser} from "@/Components/navigation/use-navigation-user";
import {workspaceKey} from "@/lib/customer-machine-workspace";
import {useRegionalFormatters} from "@/lib/client/use-regional-formatters";
import type {OfficeReviewDetailResponse,OfficeReviewDecision} from "@/types/office-review";
const panel="rounded-xl border border-[var(--border)] bg-[var(--surface-raised)] p-4";
const btn="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold hover:bg-[var(--surface-muted)] disabled:opacity-50";
const primary="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#103d2e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#18543f] disabled:opacity-50";
function label(value:string){return value.replace(/_/g," ").replace(/^./,v=>v.toUpperCase());}
function Field({title,value}:{title:string;value:string|null|undefined}){return <div><p className="text-xs font-semibold text-[var(--text-secondary)]">{title}</p><p className="mt-1 whitespace-pre-wrap break-words text-sm">{value||"Not recorded"}</p></div>;}
function Check({name,value}:{name:string;value:boolean}){return <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] p-2.5 text-sm"><span>{name}</span><span className={"shrink-0 rounded px-2 py-1 text-xs font-semibold "+(value?"bg-emerald-100 text-emerald-900":"bg-amber-100 text-amber-900")}>{value?"Confirmed":"Not confirmed"}</span></div>;}
export default function Page(){
 const params=useParams<{id:string}>();const id=String(params.id??"");
 const {userState,loading,switchingCompany,switchingBranch}=useNavigationUser();
 if(loading||switchingCompany||switchingBranch)return <p className="p-6">Loading review…</p>;
 if(!userState.activeCompany)return <p className="p-6">Select a company first.</p>;
 return <Review key={workspaceKey(userState)+":"+id} id={id} companyId={userState.activeCompany.id} branchId={userState.activeBranchId}/>;
}
function Review({id,companyId,branchId}:{id:string;companyId:string;branchId:string|null}){
 const {money,dateTime}=useRegionalFormatters();
 const [data,setData]=useState<OfficeReviewDetailResponse|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState(""),[refresh,setRefresh]=useState(0);
 const [notes,setNotes]=useState(""),[reason,setReason]=useState(""),[checked,setChecked]=useState(false),[action,setAction]=useState<OfficeReviewDecision|null>(null),[saving,setSaving]=useState(false),[blocked,setBlocked]=useState(false);
 const lock=useRef(false),sequence=useRef(0);
 useEffect(()=>{
  const controller=new AbortController(),request=++sequence.current;setLoading(true);setError("");setBlocked(false);setAction(null);setChecked(false);
  void(async()=>{try{const response=await fetch(`/api/office/completions/${encodeURIComponent(id)}`,{cache:"no-store",signal:controller.signal});const body=await response.json();if(!response.ok)throw new Error(body.error||"Unable to load review.");
    if(body.companyId!==companyId||body.branchId!==branchId||body.completion?.id!==id||!body.job||!Array.isArray(body.labourEntries)||!Array.isArray(body.parts)||!Array.isArray(body.photos))throw new Error("The current review could not be verified.");
    if(request===sequence.current&&!controller.signal.aborted){setData(body);setNotes(body.completion.officeNotes??"");setReason(body.completion.rejectionReason??"");}
  }catch(e){if(request===sequence.current&&!controller.signal.aborted){setError(e instanceof Error?e.message:"Unable to load review.");setData(null);}}finally{if(request===sequence.current&&!controller.signal.aborted)setLoading(false);}})();
  return()=>{controller.abort();sequence.current++;};
 },[id,companyId,branchId,refresh]);
 async function save(decision:OfficeReviewDecision){
  if(!data||!data.canDecide||data.decisionBlock||data.completion.status!=="submitted"||loading||blocked||lock.current||action!==decision)return;
  if(decision==="approve"&&(!checked||!data.evidenceComplete)||decision==="reject"&&reason.trim().length<3)return;
  lock.current=true;setSaving(true);setError("");setNotice("");
  try{
   const response=await fetch(`/api/office/completions/${encodeURIComponent(id)}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:decision,officeNotes:notes,rejectionReason:reason,expectedCompletionVersion:data.completion.updatedAt,expectedJobVersion:data.jobVersion,scope:{companyId,branchId}})});
   const result=await response.json();if(!response.ok||!result.success||result.completion?.id!==id)throw new Error(result.error||"The review decision was not verified.");
   setNotice(result.message||"Review decision saved.");setAction(null);setRefresh(v=>v+1);
  }catch(e){setBlocked(true);setAction(null);setError((e instanceof Error?e.message:"Decision could not be verified.")+" Refresh and review both records before retrying.");}
  finally{lock.current=false;setSaving(false);}
 }
 const c=data?.completion,j=data?.job;
 const canDecide=!!(data&&c?.status==="submitted"&&data.canDecide&&!data.decisionBlock&&!loading&&!blocked&&!saving);
 const invoiceReady=!!(data&&c?.status==="approved"&&j?.status==="completed"&&j?.invoiceStatus==="ready"&&!data.linkedInvoiceExists);
 return <main className="mx-auto max-w-[1500px] space-y-4 p-4 sm:p-6">
  <WorkspaceHeader title={j?`Review ${j.jobNumber}`:"Completion review"} description={c?`${label(c.status)} · ${c.technicianName||"Engineer not recorded"}`:undefined} actions={<><Link href="/office/completions" className={btn}><ArrowLeft size={16}/>Review queue</Link>{j&&<Link href={`/jobs/${j.id}`} className={btn}>Open job card</Link>}<button disabled={saving||loading} onClick={()=>setRefresh(v=>v+1)} className={btn}><RefreshCw size={16}/>Refresh</button></>}/>
  {error&&<p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</p>}
  {notice&&<p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
  {loading?<p role="status" className={panel}>Loading work, records and customer confirmation…</p>:!data||!c||!j?<p className={panel}>Review unavailable.</p>:<>
   <div className="grid gap-3 lg:grid-cols-3">
    <section className={panel+" space-y-2"}><Field title="Customer" value={data.customer?.name}/><Field title="Machine" value={[data.machine?.displayName,data.machine?.registration,data.machine?.serialNumber].filter(Boolean).join(" · ")}/><Field title="Reported fault" value={j.faultReported}/></section>
    <section className={panel+" space-y-2"}><Field title="Submission status" value={label(c.status)}/><Field title="Job / invoice markers" value={`${label(j.status)} / ${label(j.invoiceStatus||"not recorded")}`}/><Field title="Submitted" value={dateTime(c.submittedAt)}/><Field title="Reviewed" value={c.reviewedAt?dateTime(c.reviewedAt):"Not yet reviewed"}/></section>
    <section className={panel}><h2 className="font-bold">Recorded job value</h2><div className="mt-2 grid grid-cols-2 gap-2 text-sm"><Field title="Completed labour" value={`${data.totals.labourHours} hrs`}/><Field title="Labour value" value={money(data.totals.labourValue)}/><Field title="Parts cost" value={money(data.totals.partsCost)}/><Field title="Parts value" value={money(data.totals.partsValue)}/></div><p className="mt-2 text-xs text-[var(--text-secondary)]">Recorded labour and parts only, excluding running labour. Not an invoice total; confirm travel, rates, tax and billing on the job card.</p></section>
   </div>
   {c.status==="submitted"&&data.decisionBlock&&<p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{data.decisionBlock}</p>}
   <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_350px]">
    <div className="min-w-0 space-y-3">
     <section className={panel+" space-y-4"}><h2 className="font-bold">Engineer report</h2><Field title="Diagnosis" value={c.diagnosis}/><Field title="Work carried out" value={c.workCarriedOut}/><Field title="Technician notes" value={c.technicianNotes}/></section>
     <section className={panel+" space-y-3"}><h2 className="font-bold">Recorded safety and completion checks</h2><div className="grid gap-2 sm:grid-cols-2">{[["Machine tested",c.machineTested],["Guards fitted",c.guardsFitted],["Area left tidy",c.areaLeftTidy],["Customer instructed",c.customerInstructed],["Photos checked",c.photosChecked],["Parts checked",c.partsChecked],["Labour checked",c.labourChecked]].map(([name,value])=><Check key={String(name)} name={String(name)} value={Boolean(value)}/>)}</div>
      <div className="border-t border-[var(--border)] pt-3"><Field title="Customer signatory" value={[c.customerName,c.customerPosition].filter(Boolean).join(" · ")}/><div className="mt-2"><Check name="Customer confirmed work completion" value={c.customerConfirmation}/></div>{c.signatureDataUrl?<img alt="Recorded customer signature" src={c.signatureDataUrl} className="mt-3 max-h-40 max-w-full rounded-lg border bg-white p-2 object-contain"/>:<p className="mt-2 text-xs text-[var(--text-secondary)]">{c.signatureStoragePath?"A storage signature was recorded; this preview cannot display it. Verify it separately before approval.":"No displayable signature recorded."}</p>}</div>
     </section>
     <section className={panel+" overflow-hidden"}><h2 className="font-bold">Labour ({data.labourEntries.length})</h2><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[580px] text-left text-sm"><thead className="text-xs text-[var(--text-secondary)]"><tr>{["Engineer / description","Date","Hours","Rate","Status"].map(x=><th key={x} scope="col" className="p-2">{x}</th>)}</tr></thead><tbody>{data.labourEntries.map(e=><tr key={e.id} className="border-t border-[var(--border)]"><td className="p-2"><div className="font-medium">{e.engineerName||"Engineer"}</div><span className="text-xs">{e.description}</span></td><td className="p-2">{e.labourDate||"—"}</td><td className="p-2">{e.hours??"—"}</td><td className="p-2">{money(e.hourlyRate)}</td><td className="p-2">{label(e.entryStatus||"unknown")}</td></tr>)}</tbody></table>{!data.labourEntries.length&&<p className="p-3 text-sm text-[var(--text-secondary)]">No labour records loaded.</p>}</div></section>
     <section className={panel+" overflow-hidden"}><h2 className="font-bold">Parts used ({data.parts.length})</h2><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm"><thead className="text-xs text-[var(--text-secondary)]"><tr>{["Part","Quantity","Unit cost","Unit price","Line value"].map(x=><th key={x} scope="col" className="p-2">{x}</th>)}</tr></thead><tbody>{data.parts.map(p=><tr key={p.id} className="border-t border-[var(--border)]"><td className="p-2"><div className="font-medium">{p.partNumber||"Part"}</div><div>{p.description}</div><span className="text-xs">{[p.supplier,p.notes].filter(Boolean).join(" · ")}</span></td><td className="p-2">{p.quantity}</td><td className="p-2">{money(p.unitCost)}</td><td className="p-2">{money(p.unitPrice)}</td><td className="p-2">{money(p.lineTotal)}</td></tr>)}</tbody></table>{!data.parts.length&&<p className="p-3 text-sm text-[var(--text-secondary)]">No parts records loaded.</p>}</div></section>
     <section className={panel}><h2 className="font-bold">Job photos ({data.photos.length})</h2><div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3">{data.photos.map(p=><figure key={p.id} className="min-w-0 overflow-hidden rounded-lg border border-[var(--border)]">{p.url?<a href={p.url} target="_blank" rel="noreferrer"><img loading="lazy" src={p.url} alt={p.caption||"Job photo"} className="aspect-video w-full object-cover"/></a>:<div className="flex aspect-video items-center justify-center p-2 text-xs">Photo unavailable</div>}<figcaption className="p-2 text-xs">{p.caption||dateTime(p.createdAt)}</figcaption></figure>)}</div>{!data.photos.length&&<p className="mt-2 text-sm">No photos recorded.</p>}<p className="mt-2 text-xs text-[var(--text-secondary)]">Private photo links expire after five minutes. Refresh to renew them.</p></section>
    </div>
    <aside className={panel+" space-y-4 xl:sticky xl:top-5"}>
     <h2 className="flex items-center gap-2 font-bold"><ClipboardCheck size={19}/>Office decision</h2>
     {c.status==="submitted"?<>
      {!data.canDecide&&<p className="text-sm">You have view-only access to this review.</p>}
      {!data.evidenceComplete&&<p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Required evidence or checks are missing. Approval is blocked; return for correction if permitted.</p>}
      <label className="block text-sm font-semibold">Office notes<textarea value={notes} maxLength={5000} disabled={!canDecide} onChange={e=>setNotes(e.target.value)} rows={4} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-sm"/></label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={checked} disabled={!canDecide||!data.evidenceComplete} onChange={e=>setChecked(e.target.checked)} className="mt-1"/><span>I have reviewed the engineer report, customer confirmation, labour, parts and completion evidence.</span></label>
      {action==="approve"?<div className="space-y-2 rounded-lg border border-emerald-300 p-3 text-sm"><p>Approve this submission and mark the job invoice-ready? No invoice is created or sent.</p><button className={primary+" w-full"} disabled={!canDecide||!checked||!data.evidenceComplete} onClick={()=>void save("approve")}>Confirm approval</button><button className={btn+" w-full"} disabled={saving} onClick={()=>setAction(null)}>Cancel</button></div>:action==="reject"?<div className="space-y-2 rounded-lg border border-amber-300 p-3"><label className="block text-sm font-semibold">Correction required<textarea rows={4} value={reason} maxLength={5000} onChange={e=>setReason(e.target.value)} disabled={saving} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-sm"/></label><p className="text-xs">Returns the job to in progress; does not create or change engineer appointments.</p><button className="w-full rounded-lg bg-amber-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={!canDecide||reason.trim().length<3} onClick={()=>void save("reject")}>Confirm return</button><button className={btn+" w-full"} disabled={saving} onClick={()=>setAction(null)}>Cancel</button></div>:<div className="space-y-2"><button className={primary+" w-full"} disabled={!canDecide||!checked||!data.evidenceComplete} onClick={()=>setAction("approve")}>Approve completion</button><button className={btn+" w-full"} disabled={!canDecide} onClick={()=>setAction("reject")}>Return for correction</button></div>}
      {saving&&<p role="status" className="text-sm">Saving review…</p>}
     </>:<><Field title="Decision" value={label(c.status)}/><Field title="Office notes" value={c.officeNotes}/>{c.status==="rejected"&&<Field title="Correction requested" value={c.rejectionReason}/>}</>}
     {invoiceReady&&<div className="space-y-2 rounded-lg border border-emerald-200 p-3 text-sm"><p className="font-semibold">Approved · marked invoice-ready</p><p className="text-xs">Review the prefilled billing details, line items and charges. No automatic invoice or customer message.</p>{data.canInvoice?<Link className={primary+" w-full"} href={invoiceQueueHref(j.id)}>Prepare invoice<ArrowRight size={16}/></Link>:<p className="text-xs">Invoice management permission or finance depot access is required.</p>}</div>}
     {data.linkedInvoiceExists&&<p className="rounded-lg bg-[var(--surface-muted)] p-3 text-sm">A linked invoice already exists. Open the job card to review it; do not create a duplicate.</p>}
     <Link href="/office/completions" className={btn+" w-full"}>Back to review queue</Link>
    </aside>
   </div>
  </>}
 </main>;
}
