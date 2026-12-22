"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, ChevronLeft, ChevronRight, Copy, Mail, RefreshCw, Search } from "lucide-react";
import { communicationBatchLimit, communicationCandidates, communicationFresh, communicationKey, extendCommunicationSelection, matchesCommunicationResults, parseCommunicationRequests, type CommunicationKind, type CommunicationRequest, type CommunicationResult, type WorkSection } from "@/lib/assistant/office-work";

const names:Record<CommunicationKind,string>={invoice:"Payment reminder",quote:"Quote follow-up",purchase:"Supplier delivery update"};
const href=(r:CommunicationRequest)=>`/${r.kind==="purchase"?"stock/purchase-orders":r.kind==="invoice"?"invoices":"quotes"}/${encodeURIComponent(r.id)}`;
const btn="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-soft)] px-3 py-2 text-sm font-semibold hover:bg-[var(--surface-muted)] disabled:opacity-40";
const primary="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-[#103d2e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#18543f] disabled:opacity-40";
const panel="rounded-xl border border-[var(--border-soft)] p-3";
type Batch={asOf:string;results:CommunicationResult[]};

export default function OfficePreparation({companyId,branchId,financeBranchId,groups,onNavigate}:{companyId:string;branchId:string|null;financeBranchId:string|null;groups:WorkSection[];onNavigate?:()=>void}){
 const candidates=useMemo(()=>communicationCandidates(groups),[groups]);
 const [scope,setScope]=useState<CommunicationKind|"all">("all"),[search,setSearch]=useState(""),[selected,setSelected]=useState<string[]>([]),[limit,setLimit]=useState(20);
 const [batch,setBatch]=useState<Batch|null>(null),[index,setIndex]=useState(0),[copied,setCopied]=useState<string[]>([]),[now,setNow]=useState(Date.now()),[error,setError]=useState(""),[copyNote,setCopyNote]=useState<{key:string;message:string}|null>(null),[busy,setBusy]=useState(false);
 const requestRef=useRef<AbortController|null>(null),reviewRef=useRef<HTMLElement|null>(null),generation=useRef(0);
 const validSelected=selected.filter(key=>candidates.some(c=>communicationKey(c)===key));
 const terms=search.toLowerCase().trim().split(/\s+/).filter(Boolean);
 const filtered=candidates.filter(c=>(scope==="all"||c.kind===scope)&&terms.every(term=>`${names[c.kind]} ${c.label} ${c.detail}`.toLowerCase().includes(term)));
 const visible=filtered.slice(0,limit);
 const ready=batch?.results.filter(r=>r.draft!==null).length??0;
 const current=batch?.results[index];
 const fresh=!!batch&&communicationFresh(batch.asOf,now);
 const unavailable=groups.filter(g=>["overdue","quote_followup","late_orders","order_followup"].includes(g.kind)&&g.count===null).length;
 const truncated=groups.some(g=>["overdue","quote_followup","late_orders","order_followup"].includes(g.kind)&&g.count!==null&&g.count>g.rows.length);
 useEffect(()=>()=>{generation.current++;requestRef.current?.abort();},[]);
 useEffect(()=>{if(!batch)return;const t=window.setInterval(()=>setNow(Date.now()),1000);return()=>window.clearInterval(t);},[batch]);
 useEffect(()=>{if(batch)reviewRef.current?.scrollIntoView({block:"nearest"});},[batch]);
 function resetReview(){generation.current++;requestRef.current?.abort();requestRef.current=null;setBatch(null);setCopied([]);setIndex(0);setCopyNote(null);setBusy(false);setError("");}
 function toggle(key:string){resetReview();setSelected(prev=>prev.includes(key)?prev.filter(k=>k!==key):extendCommunicationSelection(prev,[key]));}
 function selectVisible(){resetReview();setSelected(prev=>extendCommunicationSelection(prev,visible.map(communicationKey)));}
 function changeIndex(i:number){setIndex(i);setCopyNote(null);}
 async function prepareBatch(requests:CommunicationRequest[]){
  if(requestRef.current)return;
  const parsed=parseCommunicationRequests(requests);
  if(!parsed){setError("Select up to ten distinct records.");return;}
  resetReview();const controller=new AbortController();requestRef.current=controller;setBusy(true);
  try{
   const response=await fetch("/api/assistant",{method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",signal:controller.signal,body:JSON.stringify({companyId,branchId,financeBranchId,prepareCommunications:parsed})});
   const result=await response.json();
   if(!response.ok||result.companyId!==companyId||result.branchId!==branchId||result.financeBranchId!==financeBranchId||!matchesCommunicationResults(parsed,result.results)||typeof result.asOf!=="string"||!Number.isFinite(Date.parse(result.asOf)))throw new Error(result.error??"Unable to verify the prepared drafts. Refresh the Office Manager.");
   if(!controller.signal.aborted){setBatch({asOf:result.asOf,results:result.results});setIndex(Math.max(0,result.results.findIndex((r:CommunicationResult)=>r.draft!==null)));setNow(Date.now());}
  }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Preparation unavailable.");}
  finally{if(requestRef.current===controller){requestRef.current=null;setBusy(false);}}
 }
 const selectionRequests=()=>validSelected.flatMap(key=>{const c=candidates.find(c=>communicationKey(c)===key);return c?[{kind:c.kind,id:c.id}]:[];});
 async function copyCurrent(){
  if(!current?.draft||!batch||!communicationFresh(batch.asOf))return;
  const key=communicationKey(current),version=generation.current;
  try{
   await navigator.clipboard.writeText(`Subject: ${current.draft.subject}\n\n${current.draft.body}`);
   if(generation.current===version){setCopied(prev=>prev.includes(key)?prev:[...prev,key]);setCopyNote({key,message:"Copied to clipboard. Nothing has been sent."});}
  }catch{if(generation.current===version)setCopyNote({key,message:"Clipboard unavailable. Review and copy the text manually while it is current."});}
 }
 return <section className="space-y-4">
  <header><h4 className="flex items-center gap-2 font-semibold"><Mail size={18}/>Prepare communications</h4><p className="mt-1 text-sm text-[var(--text-muted)]">Select up to ten records. AgriCore rechecks their current status and prepares separate messages for you to review. Nothing is sent or saved.</p></header>
  {(unavailable>0||truncated)&&<p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">{unavailable>0?"Some source categories are unavailable. ":""}{truncated?"Only loaded worklist records are shown (up to 50 per category).":""}</p>}
  {!batch&&<>
   <div className="flex flex-wrap gap-2">
    <label className="min-w-40 flex-1 text-xs font-semibold">Message type<select value={scope} onChange={e=>{setScope(e.target.value as typeof scope);setLimit(20);}} className="mt-1 w-full rounded-lg border border-[var(--border-soft)] bg-[var(--surface-muted)] p-2 text-sm"><option value="all">All ({candidates.length})</option>{(["invoice","quote","purchase"] as const).map(k=><option key={k} value={k}>{names[k]} ({candidates.filter(c=>c.kind===k).length})</option>)}</select></label>
    <label className="min-w-40 flex-1 text-xs font-semibold">Search records<div className="mt-1 flex items-center gap-2 rounded-lg border border-[var(--border-soft)] bg-[var(--surface-muted)] px-2"><Search size={15}/><input type="search" value={search} onChange={e=>{setSearch(e.target.value);setLimit(20);}} placeholder="Reference or supplier" className="min-h-9 min-w-0 flex-1 bg-transparent text-sm outline-none"/></div></label>
   </div>
   <div className={panel+" flex flex-wrap items-center justify-between gap-2"}>
    <p aria-live="polite" className="text-sm font-semibold">{validSelected.length} / {communicationBatchLimit} selected</p><div className="flex flex-wrap gap-1.5"><button type="button" className={btn} disabled={busy||validSelected.length>=communicationBatchLimit||!visible.some(c=>!validSelected.includes(communicationKey(c)))} onClick={selectVisible}>Select visible (up to 10)</button><button type="button" className={btn} disabled={busy||!selected.length} onClick={()=>{resetReview();setSelected([]);}}>Clear</button></div>
   </div>
   <ul className="divide-y divide-[var(--border-soft)] overflow-hidden rounded-xl border border-[var(--border-soft)]">{visible.map(c=>{const key=communicationKey(c),checked=validSelected.includes(key);return <li key={key}><label className="flex cursor-pointer items-start gap-3 p-3 hover:bg-[var(--surface-muted)]"><input aria-label={`Select ${names[c.kind]} for ${c.label}`} className="mt-1 h-4 w-4 shrink-0 accent-emerald-700" type="checkbox" checked={checked} disabled={busy||!checked&&validSelected.length>=communicationBatchLimit} onChange={()=>toggle(key)}/><div className="min-w-0 flex-1"><p className="text-xs font-semibold text-[var(--text-muted)]">{names[c.kind]}</p><p className="break-words font-semibold">{c.label}</p><p className="break-words text-xs text-[var(--text-muted)]">{c.detail}</p></div></label></li>;})}{!visible.length&&<li className="p-4 text-sm text-[var(--text-muted)]">{candidates.length?"No matching loaded records.":"No eligible loaded records to prepare. Refresh or review the worklist."}</li>}</ul>
   {filtered.length>limit&&<button type="button" className={btn+" w-full"} onClick={()=>setLimit(n=>n+20)}>Show more ({filtered.length-limit})</button>}
   <button type="button" className={primary+" w-full"} disabled={busy||!validSelected.length} onClick={()=>void prepareBatch(selectionRequests())}>{busy?<RefreshCw size={16} className="animate-spin"/>:<Mail size={16}/>} {busy?"Checking selected records…":`Prepare ${validSelected.length||""} draft${validSelected.length===1?"":"s"}`.replace("  "," ")}</button>
  </>}
  {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
  {batch&&<section ref={reviewRef} className="space-y-3" aria-label="Prepared draft review">
   <div className={panel+" space-y-2"}><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">{ready} prepared · {batch.results.length-ready} blocked</p><button className={btn} type="button" onClick={resetReview}>Back to selection</button></div><p className="text-xs text-[var(--text-muted)]">Checked {new Date(batch.asOf).toLocaleTimeString("en-GB")} · {copied.length} copied this session. Copying is not evidence of sending or payment.</p>{!fresh&&<p role="status" className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">These drafts have expired. Recheck the batch before copying.</p>}<button type="button" className={btn} disabled={busy} onClick={()=>void prepareBatch(batch.results.map(({kind,id})=>({kind,id})))}><RefreshCw size={15}/>Recheck all</button></div>
   <div className="flex flex-wrap gap-1.5" aria-label="Choose draft">{batch.results.map((r,i)=>{const key=communicationKey(r),label=candidates.find(c=>communicationKey(c)===key)?.label??r.draft?.reference??"Record";return <button type="button" key={key} aria-pressed={index===i} className={`inline-flex max-w-full items-center gap-1 rounded-md border px-2.5 py-2 text-xs font-semibold ${index===i?"border-emerald-600 bg-[var(--surface-muted)]":"border-[var(--border-soft)]"}`} onClick={()=>changeIndex(i)}>{copied.includes(key)&&<Check size={13}/>}<span className="truncate">{label}</span>{!r.draft&&<span className="text-amber-700">Blocked</span>}</button>})}</div>
   {current&&<article className={panel+" space-y-3"}>
    <div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold text-[var(--text-muted)]">{names[current.kind]} · {index+1} of {batch.results.length}</p><div className="flex gap-1"><button className={btn} type="button" aria-label="Previous draft" disabled={index===0} onClick={()=>changeIndex(index-1)}><ChevronLeft size={16}/></button><button className={btn} type="button" aria-label="Next draft" disabled={index===batch.results.length-1} onClick={()=>changeIndex(index+1)}><ChevronRight size={16}/></button></div></div>
    {current.draft?<><p className="font-semibold break-words">{current.draft.reference}</p><p className="text-xs text-[var(--text-muted)]">Intended contact: {current.draft.recipientLabel}. Verify the correct recipient and current record before manually sending.</p>
     {fresh?<><label className="block text-xs font-semibold">Subject<input readOnly value={current.draft.subject} className="mt-1 w-full rounded-lg border border-[var(--border-soft)] bg-[var(--surface-muted)] p-2 text-sm"/></label><label className="block text-xs font-semibold">Message<textarea readOnly rows={10} value={current.draft.body} className="mt-1 w-full rounded-lg border border-[var(--border-soft)] bg-[var(--surface-muted)] p-2 text-sm"/></label><button type="button" className={primary} disabled={!fresh} onClick={()=>void copyCurrent()}><Copy size={15}/>Copy this draft</button></>:<p className="text-sm text-[var(--text-muted)]">Draft contents hidden until rechecked.</p>}
    </>:<p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{current.reason}</p>}
    <Link href={href(current)} onClick={onNavigate} className={btn}>Open record <ArrowRight size={15}/></Link>
    {copyNote?.key===communicationKey(current)&&<p role="status" className="text-xs">{copyNote.message}</p>}
   </article>}
  </section>}
 </section>;
}
