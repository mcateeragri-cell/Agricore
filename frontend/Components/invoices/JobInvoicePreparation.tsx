"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { ArrowLeft, ArrowRight, FileText, RefreshCw, CheckCircle2 } from "lucide-react";
import WorkspaceHeader from "@/Components/ui/WorkspaceHeader";
import type { DraftOptions, PreparedLine } from "@/lib/service/invoice-preparation";

import type { InvoiceQueueScope as Scope } from "@/lib/service/office-review";
export type InvoicePreparationState={saving:boolean;edited:boolean;uncertain:boolean};
export type InvoicePreparationSaved={id:string;warning:string};
type Preview={
  jobId:string;jobNumber:string;customerId:string;customerName:string;customerEmail:string;billingAddress:string;
  machineName:string;notes:string;options:DraftOptions;totals:{subtotal:number;vatAmount:number;total:number};items:PreparedLine[];
  issueDate:string;dueDate:string;paymentTerms:string;currencyCode:string;taxName:string;defaultsFallback:boolean;travelSessions:number;
  completionStatus:string|null;scope:Scope;fingerprint:string;canCreate:boolean;
};
type Form={vatRate:string;dueInDays:string;travelCharge:string;calloutCharge:string;includeZeroValueWorkDescription:boolean};
const initial:Form={vatRate:"",dueInDays:"",travelCharge:"0",calloutCharge:"0",includeZeroValueWorkDescription:true};
const asForm=(o:DraftOptions):Form=>({vatRate:String(o.vatRate),dueInDays:String(o.dueInDays),travelCharge:String(o.travelCharge),calloutCharge:String(o.calloutCharge),includeZeroValueWorkDescription:o.includeZeroValueWorkDescription});
const panel="rounded-xl border border-[var(--border)] bg-[var(--surface-raised)] p-4 sm:p-5";
const btn="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold hover:bg-[var(--surface-muted)] disabled:opacity-50";
const primary="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#103d2e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#18543f] disabled:opacity-50";
const field="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm";
const lineLabels:Record<PreparedLine["item_type"],string>={labour:"Labour",part:"Part",travel:"Travel",callout:"Call-out",other:"Work description"};
function Field({title,value}:{title:string;value:string}){return <div><p className="text-xs font-semibold text-[var(--text-secondary)]">{title}</p><p className="mt-1 whitespace-pre-wrap break-words text-sm">{value||"Not recorded"}</p></div>;}
function amount(value:number,currency:string){try{return new Intl.NumberFormat("en-GB",{style:"currency",currency}).format(value);}catch{return value.toFixed(2)+" "+currency;}}
function date(value:string){return new Date(value+"T12:00:00Z").toLocaleDateString("en-GB",{timeZone:"UTC"});}

export default function JobInvoicePreparation({jobId,scope,embedded=false,onStateChange,onSaved,onExisting,onVerified}:{jobId:string;scope:Scope;embedded?:boolean;onStateChange?:(state:InvoicePreparationState)=>void;onSaved?:(result:InvoicePreparationSaved)=>void;onExisting?:(id:string)=>void;onVerified?:()=>void}){
  const [draft,setDraft]=useState<Preview|null>(null);
  const [form,setForm]=useState<Form>(initial);
  const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[dirty,setDirty]=useState(false),[checked,setChecked]=useState(false),[error,setError]=useState("");
  const [customerFix,setCustomerFix]=useState(""),[existing,setExisting]=useState(""),[created,setCreated]=useState<{id:string;warning:string}|null>(null),[uncertain,setUncertain]=useState(false),[edited,setEdited]=useState(false);
  const request=useRef<AbortController|null>(null),lock=useRef(false),mounted=useRef(true);
  useEffect(()=>{onStateChange?.({saving,edited:edited||checked,uncertain});},[saving,edited,checked,uncertain,onStateChange]);
  useEffect(()=>{if(!saving&&!edited&&!uncertain)return;const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue="";};window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);},[saving,edited,uncertain]);
  const endpoint="/api/office/invoices/from-job/"+encodeURIComponent(jobId);
  async function prepare(options?:Form){
    if(lock.current)return;
    request.current?.abort();const controller=new AbortController();request.current=controller;
    setLoading(true);setError("");setCustomerFix("");setExisting("");setChecked(false);setDirty(true);setCreated(null);if(!options)setEdited(false);
    try{
      const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",signal:controller.signal,body:JSON.stringify({scope,mode:"preview",...options})});
      const data=await response.json();
      if(controller.signal.aborted||!mounted.current)return;
      if(!response.ok){setExisting(data.invoice?.id??"");if(typeof data.invoice?.id==="string"&&data.invoice.id){setUncertain(false);onExisting?.(data.invoice.id);}setCustomerFix(data.customerId??"");throw new Error(data.error||"Unable to prepare the invoice.");}
      const p=data.preview as Preview;
      if(!p||p.jobId!==jobId||p.scope?.companyId!==scope.companyId||p.scope.branchId!==scope.branchId||p.scope.financeBranchId!==scope.financeBranchId||!p.fingerprint||!Array.isArray(p.items))throw new Error("The current workspace or prepared invoice could not be verified.");
      setDraft(p);setForm(asForm(p.options));setDirty(false);setUncertain(false);onVerified?.();
    }catch(e){if(!controller.signal.aborted&&mounted.current){setError(e instanceof Error?e.message:"Unable to prepare invoice.");setDraft(null);}}
    finally{if(!controller.signal.aborted&&mounted.current)setLoading(false);}
  }
  useEffect(()=>{mounted.current=true;void prepare();return()=>{mounted.current=false;request.current?.abort();};},[]); // keyed by the complete workspace and job
  function change<K extends keyof Form>(key:K,value:Form[K]){setForm(old=>({...old,[key]:value}));setEdited(true);setDirty(true);setChecked(false);setError("");}
  async function create(){
    if(lock.current||saving||loading||!draft||dirty||!checked||uncertain||existing||created||!draft.canCreate)return;
    lock.current=true;onStateChange?.({saving:true,edited:true,uncertain:false});setSaving(true);setError("");
    try{
      const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode:"create",scope,...draft.options,expectedFingerprint:draft.fingerprint,confirmed:true})});
      const data=await response.json();
      if(!mounted.current)return;
      if(!response.ok||data.success!==true||typeof data.invoice?.id!=="string"||!data.invoice.id||data.invoice.job_id!==jobId||data.invoice.company_id!==scope.companyId||data.invoice.status!=="draft"){setExisting(data.invoice?.id??"");if(typeof data.invoice?.id==="string"&&data.invoice.id)onExisting?.(data.invoice.id);setCustomerFix(data.customerId??"");throw new Error(data.error||"The draft result could not be verified.");}
      const result={id:data.invoice.id,warning:data.reconciliationRequired?(data.message||"The job invoice status needs reconciliation."):""};setCreated(result);setChecked(false);setEdited(false);onSaved?.(result);
    }catch(e){if(mounted.current){setUncertain(true);setChecked(false);setError((e instanceof Error?e.message:"Unable to verify the draft.")+" Check existing invoices or refresh before retrying.");}}
    finally{lock.current=false;if(mounted.current)setSaving(false);}
  }
  const money=(n:number)=>amount(n,draft?.currencyCode??"GBP");
  const disabled=loading||saving||!!created||!!existing||uncertain;
  const current=!!draft&&!loading&&!dirty&&!uncertain;
  function guardLink(event:MouseEvent<HTMLAnchorElement>){
    if(lock.current||saving){event.preventDefault();return;}
    if(edited&&!created&&!window.confirm("Leave this job and discard unsaved preparation changes?"))event.preventDefault();
  }
  const Container=embedded?"section":"main";
  return <Container className={embedded?"min-w-0 space-y-4":"mx-auto max-w-[1450px] space-y-4 p-4 sm:p-6"}>
    {embedded?<header className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-bold">{draft?`Prepare invoice · ${draft.jobNumber}`:"Prepare job invoice"}</h2><Link onClick={guardLink} href={`/jobs/${encodeURIComponent(jobId)}`} className={btn}>Job card <ArrowRight size={16}/></Link></header>:<WorkspaceHeader title={draft?`Prepare invoice · ${draft.jobNumber}`:"Prepare job invoice"} description="Review billing details and charges before saving a draft." actions={<>
      <Link onClick={guardLink} href={`/jobs/${jobId}`} className={btn}><ArrowLeft size={16}/>Job card</Link>
      <Link onClick={guardLink} href="/office/completions" className={btn}>Completion reviews</Link>
      <Link onClick={guardLink} href="/invoices/from-job" className={btn}>Invoice queue</Link>
      <Link onClick={guardLink} href="/invoices" className={btn}>Invoices</Link>
    </>}/>}
    {error&&<div role="alert" className="space-y-2 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900"><p>{error}</p>{customerFix&&<Link onClick={guardLink} href={`/customers/${customerFix}`} className="font-semibold underline">Complete customer billing details</Link>}{existing&&<Link onClick={guardLink} href={`/invoices/${existing}`} className="block font-semibold underline">Open existing invoice</Link>}{!existing&&<button className="font-semibold underline" disabled={saving||loading} onClick={()=>void prepare()}>Reload and verify job</button>}</div>}
    {created?<section className={panel+" space-y-4"}><h2 className="flex items-center gap-2 text-lg font-bold"><CheckCircle2 className="text-emerald-700" size={23}/>Draft invoice saved</h2>{created.warning&&<p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{created.warning} Reconcile the records before sending.</p>}<p className="text-sm">No invoice or customer communication has been sent. Open the draft to make any final edits.</p><Link onClick={guardLink} className={primary} href={`/invoices/${created.id}`}>Open draft invoice <ArrowRight size={16}/></Link></section>:<>
    {loading&&<p role="status" className={panel}>Checking job, billing details and recorded charges…</p>}
    {draft&&<div className={embedded?"grid gap-3 md:grid-cols-2 2xl:grid-cols-3":"grid gap-3 md:grid-cols-3"}>
      <section className={panel+" space-y-2"}><h2 className="font-bold">Bill to</h2><Field title="Customer" value={draft.customerName}/><Field title="Billing address" value={draft.billingAddress}/><Field title="Email" value={draft.customerEmail}/><Link onClick={guardLink} href={`/customers/${draft.customerId}`} className="text-sm font-semibold underline">Edit customer</Link></section>
      <section className={panel+" space-y-2"}><h2 className="font-bold">Job details</h2><Field title="Machine" value={draft.machineName}/><Field title="Review status" value={draft.completionStatus==="approved"?"Technician completion approved":"Manually completed office job"}/><Field title="Issue date" value={date(draft.issueDate)}/></section>
      <section className={panel+" flex flex-col justify-between gap-2"}><p className="text-sm font-semibold text-[var(--text-secondary)]">{current?"Prepared invoice total":"Previous calculation · refresh required"}</p><p className="text-3xl font-bold tabular-nums">{money(draft.totals.total)}</p><p className="text-sm">Due {date(draft.dueDate)} · {draft.options.dueInDays} day terms</p><span className="text-xs text-[var(--text-secondary)]">Not yet saved or assigned an invoice number.</span></section>
    </div>}
    <div className={embedded?"grid items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_300px]":"grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_350px]"}>
      <div className="min-w-0 space-y-4">
        {draft&&<><section className={panel}><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-bold"><FileText size={18}/>Invoice lines ({draft.items.length})</h2><Link onClick={guardLink} href={`/jobs/${jobId}`} className={btn}>Edit labour and parts</Link></div>
          <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[580px] text-left text-sm"><thead className="text-xs text-[var(--text-secondary)]"><tr><th scope="col" className="p-2">Description</th><th scope="col" className="p-2 text-right">Quantity</th><th scope="col" className="p-2 text-right">Unit price</th><th scope="col" className="p-2 text-right">Amount</th></tr></thead><tbody>
          {draft.items.map((item,i)=><tr key={i} className="border-t border-[var(--border)]"><td className="p-2"><p className="font-medium whitespace-pre-wrap break-words">{item.description}</p><p className="text-xs text-[var(--text-secondary)]">{lineLabels[item.item_type]}</p></td><td className="p-2 text-right tabular-nums">{item.quantity}</td><td className="p-2 text-right tabular-nums">{money(item.unit_price)}</td><td className="p-2 text-right font-semibold tabular-nums">{money(item.line_total)}</td></tr>)}
          </tbody></table>{!draft.items.length&&<p className="p-3 text-sm">No invoiceable lines recorded.</p>}</div>
          <p className="mt-3 text-xs text-[var(--text-secondary)]">Labour and parts are sourced from the job. Travel and call-out are included only if explicitly entered here.</p>
        </section><section className={panel}><h2 className="font-bold">Invoice notes</h2><p className="mt-2 whitespace-pre-wrap break-words text-sm">{draft.notes||"No notes recorded."}</p></section></>}
        <section className={panel+" space-y-4"}><h2 className="font-bold">Billing terms and additional charges</h2>{draft?.defaultsFallback&&<p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">One or more company billing defaults are missing. The previous 20% tax / 7-day defaults are used only where missing; verify before saving.</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-semibold">{draft?.taxName??"Tax"} rate (%)<input type="number" min="0" max="100" step="0.001" className={field} value={form.vatRate} onChange={e=>change("vatRate",e.target.value)} disabled={disabled}/></label>
            <label className="text-sm font-semibold">Payment terms (days)<input type="number" min="0" max="365" step="1" className={field} value={form.dueInDays} onChange={e=>change("dueInDays",e.target.value)} disabled={disabled}/></label>
            <label className="text-sm font-semibold">Agreed travel charge (excl. tax)<input type="number" min="0" step="0.01" className={field} value={form.travelCharge} onChange={e=>change("travelCharge",e.target.value)} disabled={disabled}/></label>
            <label className="text-sm font-semibold">Agreed call-out charge (excl. tax)<input type="number" min="0" step="0.01" className={field} value={form.calloutCharge} onChange={e=>change("calloutCharge",e.target.value)} disabled={disabled}/></label>
          </div>
          <p className="text-sm text-[var(--text-secondary)]">{draft?`${draft.travelSessions} recorded travel session(s). `:""}Travel charges are not automatically calculated or imported. Enter the agreed amount only, and check that labour does not already include it.</p>
          <label className="flex gap-2 text-sm"><input type="checkbox" checked={form.includeZeroValueWorkDescription} disabled={disabled} onChange={e=>change("includeZeroValueWorkDescription",e.target.checked)}/>Include work description as a zero-value line</label>
          <button className={btn} disabled={disabled} onClick={()=>void prepare(form)}><RefreshCw size={16}/>Recalculate invoice</button>
        </section>
      </div>
      <aside className={panel+" space-y-4 "+(embedded?"2xl:sticky 2xl:top-5":"xl:sticky xl:top-5")}><h2 className="font-bold">Review and save</h2>{draft?<><dl className="space-y-3 text-sm">
        <div className="flex justify-between gap-3"><dt>Subtotal</dt><dd className="font-semibold tabular-nums">{money(draft.totals.subtotal)}</dd></div>
        <div className="flex justify-between gap-3"><dt>{draft.taxName} ({draft.options.vatRate}%)</dt><dd className="font-semibold tabular-nums">{money(draft.totals.vatAmount)}</dd></div>
        <div className="flex justify-between gap-3 border-t border-[var(--border)] pt-3 text-lg font-bold"><dt>Total</dt><dd className="tabular-nums">{money(draft.totals.total)}</dd></div>
      </dl>
      {!current&&<p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Recalculate using the latest details before saving.</p>}
      {!draft.canCreate&&<p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Add billable lines or agreed charges before saving.</p>}
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={checked} onChange={e=>setChecked(e.target.checked)} disabled={!current||disabled||!draft.canCreate}/><span>I have checked billing details, labour, parts, travel/call-out charges, tax and payment terms. No charges have been duplicated.</span></label>
      <button className={primary+" w-full"} disabled={!current||disabled||!checked||!draft.canCreate} onClick={()=>void create()}>{saving?"Saving draft…":"Confirm and save draft"}</button><p className="text-xs text-[var(--text-secondary)]">The server rebuilds and compares this preview before saving. Nothing is sent to the customer.</p></>:<p className="text-sm text-[var(--text-secondary)]">A verified invoice preparation is required before saving.</p>}</aside>
    </div></>}
  </Container>;
}
