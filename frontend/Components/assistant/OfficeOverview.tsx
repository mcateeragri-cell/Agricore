"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { invoiceQueueHref } from "@/lib/service/invoice-workflow";
import { ArrowRight, ClipboardList, Clock3, Copy, Landmark, Mail, RefreshCw, CalendarDays, Search, AlertCircle } from "lucide-react";
import OfficePreparation from "./OfficePreparation";
import { dailyBriefing } from "@/lib/assistant/daily-briefing";
import { communicationFresh, focusWork, workOrder, type WorkKind, type WorkSection, type WorkRow, type FocusWork } from "@/lib/assistant/office-work";

type Ledger={outstanding:number;overdue:number;draftBalance:number;basis:string};
type Activity={id:string;chatId:string;kind:string;status:string;createdAt:string};
type Approval={id:string;chatId:string;preview:Record<string,unknown>;expiresAt:string};
type Weekly={from:string;to:string;issued:number;issuedCount:number;paid:number;paidCount:number;note:string};
type Briefing={companyId:string;companyName:string;branchId:string|null;financeBranchId:string|null;asOf:string;scope:string;ledger:Ledger|null;work:{groups:WorkSection[];weekly:Weekly|null}|null;activity:Activity[]|null;banking?:{enabled:boolean;needsReview:number|null};approvals:{count:number|null;rows:Approval[]}|null;writesEnabled:boolean;currency:string|null};
type Reminder={subject:string;body:string;reference:string;recipientLabel?:string;dueDate?:string;amount?:number};
type Draft={id:string;draft:Reminder;asOf:string;type:"invoice"|"quote"|"purchase"};
const actionNames:Record<string,string>={invoice:"Draft invoice",quote:"Draft quote",customer:"New customer",machine:"New machine",job:"New job",rate:"Labour rate",timesheet:"Timesheet"};
const labels:Record<WorkKind,{label:string;href?:string;rowHref?:(id:string)=>string;action?:string}>={
 completion_review:{label:"Completion approvals",href:"/office/completions",rowHref:id=>`/office/completions/${encodeURIComponent(id)}`,action:"Review completion"},
 completion_correction:{label:"Engineer corrections",href:"/office/completions",rowHref:id=>`/office/completions/${encodeURIComponent(id)}`,action:"Open correction"},
 billing_check:{label:"Billing exceptions",href:"/jobs?view=completed",rowHref:id=>`/jobs/${encodeURIComponent(id)}`,action:"Check job"},
 overdue:{label:"Overdue payments",href:"/invoices?view=due",rowHref:id=>`/invoices/${encodeURIComponent(id)}`,action:"Open invoice"},
 invoice_review:{label:"Invoices to review",href:"/invoices?view=draft",rowHref:id=>`/invoices/${encodeURIComponent(id)}`,action:"Review invoice"},
 unbilled_jobs:{label:"Invoice preparation",href:"/invoices/from-job",rowHref:id=>invoiceQueueHref(id),action:"Prepare invoice"},
 quote_accepted:{label:"Accepted quotes",href:"/quotes?view=accepted",rowHref:id=>`/quotes/${encodeURIComponent(id)}`,action:"Review quote"},
 quote_followup:{label:"Quote follow-ups",href:"/quotes?view=awaiting",rowHref:id=>`/quotes/${encodeURIComponent(id)}`,action:"Open quote"},
 quote_draft:{label:"Draft quotes",href:"/quotes?view=draft",rowHref:id=>`/quotes/${encodeURIComponent(id)}`,action:"Review quote"},
 charge_review:{label:"Labour and parts checks",href:"/jobs?view=completed",rowHref:id=>`/jobs/${encodeURIComponent(id)}`,action:"Review charges"},
 stale_jobs:{label:"Jobs needing an update",href:"/jobs",rowHref:id=>`/jobs/${encodeURIComponent(id)}`,action:"Open job"},
 waiting_parts:{label:"Waiting for parts",href:"/jobs?view=waiting_parts",rowHref:id=>`/jobs/${encodeURIComponent(id)}`,action:"Check job"},
 waiting_customer:{label:"Waiting for customer",href:"/jobs?view=waiting_customer",rowHref:id=>`/jobs/${encodeURIComponent(id)}`,action:"Check job"},
 late_orders:{label:"Late purchase orders",href:"/stock/purchase-orders",rowHref:id=>`/stock/purchase-orders/${encodeURIComponent(id)}`,action:"Review delivery"},
 order_followup:{label:"Orders without delivery dates",href:"/stock/purchase-orders",rowHref:id=>`/stock/purchase-orders/${encodeURIComponent(id)}`,action:"Check order"},
 draft_orders:{label:"Draft purchase orders",href:"/stock/purchase-orders",rowHref:id=>`/stock/purchase-orders/${encodeURIComponent(id)}`,action:"Review order"},
 replenishment:{label:"Stock replenishment checks",href:"/stock",rowHref:id=>`/stock/${encodeURIComponent(id)}`,action:"Review stock"},
 timesheets:{label:"Unlinked subcontract timesheets"}
};
const activityLabels:Record<string,string>={done:"Completed",pending:"Awaiting approval",running:"In progress / check outcome",failed:"Cancelled, failed or uncertain",expired:"Expired"};
const btn="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-soft)] px-3 py-2 text-sm font-semibold hover:bg-[var(--surface-muted)] disabled:opacity-40";
const primary="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-[#103d2e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#18543f] disabled:opacity-40";
const panel="rounded-xl border border-[var(--border-soft)] p-3";
function money(value:number|undefined,currency:string|null){if(value===undefined||!Number.isFinite(value)||!currency)return "Unavailable";try{return new Intl.NumberFormat("en-GB",{style:"currency",currency}).format(value);}catch{return "Unavailable";}}
function fmtDate(v:string|null){if(!v)return "Date not recorded";const d=new Date(v.length===10?v+"T00:00:00Z":v);return Number.isFinite(d.getTime())?d.toLocaleDateString("en-GB",{timeZone:"UTC"}):"Date not recorded";}
function isCurrent(expiresAt:string,now:number){const expiry=Date.parse(expiresAt);return Number.isFinite(expiry)&&expiry>now;}
function dateLabel(kind:WorkKind,row:WorkRow){return (kind==="overdue"||kind==="late_orders"?"Due ":kind==="stale_jobs"||kind==="waiting_parts"||kind==="waiting_customer"?"Job updated ":kind==="order_followup"||kind==="draft_orders"?"Order date ":kind==="completion_review"||kind==="completion_correction"?"Submitted ":"")+fmtDate(row.date);}

export default function OfficeOverview({companyId,branchId,financeBranchId,onReviewChat,onNavigate,onAsk}:{companyId:string;branchId:string|null;financeBranchId:string|null;onReviewChat:(chatId:string,actionId?:string)=>void;onNavigate?:()=>void;onAsk?:(prompt:string)=>void}){
 const [data,setData]=useState<Briefing|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(""),[refresh,setRefresh]=useState(0);
 const [tab,setTab]=useState<"work"|"prepare"|"approvals"|"weekly">("work"),[kind,setKind]=useState<WorkKind|"focus">("focus"),[search,setSearch]=useState(""),[limit,setLimit]=useState(10);
 const [reminder,setReminder]=useState<Draft|null>(null),[draftBusy,setDraftBusy]=useState(false),[copyState,setCopyState]=useState(""),[now,setNow]=useState(Date.now());
 const draftRequest=useRef<AbortController|null>(null),reminderRef=useRef<HTMLElement|null>(null),draftGeneration=useRef(0);
 const scopeQuery=new URLSearchParams({companyId,branchId:branchId??"",financeBranchId:financeBranchId??""}).toString();
 const scopeOk=(value:Record<string,unknown>)=>value.companyId===companyId&&value.branchId===branchId&&value.financeBranchId===financeBranchId;
 function clearDraft(){draftGeneration.current++;draftRequest.current?.abort();draftRequest.current=null;setReminder(null);setDraftBusy(false);setCopyState("");}
 function retry(){clearDraft();setRefresh(n=>n+1);}
 useEffect(()=>{const controller=new AbortController();clearDraft();setData(null);setBusy(true);setError("");
  void(async()=>{try{
   const r=await fetch(`/api/assistant?office=1&${scopeQuery}`,{cache:"no-store",signal:controller.signal});
   const b=await r.json();
   if(!r.ok||!scopeOk(b))throw new Error(b.error??"Office workspace changed. Reopen the manager.");
   if(!controller.signal.aborted){setData(b);setNow(Date.now());setKind(k=>k==="focus"||b.work?.groups.some((g:WorkSection)=>g.kind===k)?k:"focus");}
  }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Office work unavailable");}
  finally{if(!controller.signal.aborted)setBusy(false);}})();
  return()=>{controller.abort();draftRequest.current?.abort();};
 },[scopeQuery,refresh]);
 useEffect(()=>{if(!data?.approvals?.rows.length&&!reminder)return;const timer=window.setInterval(()=>setNow(Date.now()),5000);return()=>window.clearInterval(timer);},[data,reminder]);
 useEffect(()=>{if(reminder)reminderRef.current?.scrollIntoView({block:"nearest"});},[reminder]);
 const groups=useMemo(()=>workOrder.flatMap(k=>data?.work?.groups.filter(g=>g.kind===k)??[]),[data]);
 const briefing=useMemo(()=>dailyBriefing(groups),[groups]);
 const group=groups.find(g=>g.kind===kind);
 const suggested=useMemo(()=>focusWork(groups),[groups]);
 const source:FocusWork[]=kind==="focus"?suggested:(group?.rows??[]).map(row=>({kind:group!.kind,row}));
 const terms=search.toLowerCase().trim().split(/\s+/).filter(Boolean);
 const matches=source.filter(({kind,row})=>terms.every(t=>`${labels[kind].label} ${row.label} ${row.detail} ${row.date??""}`.toLowerCase().includes(t)));
 const unavailableCount=groups.filter(g=>g.count===null).length;
 const activeApprovals=data?.approvals?.rows.filter(a=>isCurrent(a.expiresAt,now))??[];
 const draftFresh=!!reminder&&communicationFresh(reminder.asOf,now);
 const currency=data?.currency??null;
 function changeTab(value:typeof tab){clearDraft();setTab(value);setError("");}
 function changeKind(value:typeof kind){clearDraft();setKind(value);setSearch("");setLimit(10);setError("");}
 async function prepareReminder(id:string,type:"invoice"|"quote"|"purchase"="invoice"){
  if(draftRequest.current)return;
  draftGeneration.current++;const controller=new AbortController();draftRequest.current=controller;setDraftBusy(true);setError("");setReminder(null);setCopyState("");
  try{
   const r=await fetch(`/api/assistant?${scopeQuery}&${type==="invoice"?"reminderId":type==="quote"?"quoteFollowupId":"purchaseFollowupId"}=${encodeURIComponent(id)}`,{cache:"no-store",signal:controller.signal});
   const b=await r.json();
   if(!r.ok||!scopeOk(b)||!b.draft)throw new Error(b.error??"Draft unavailable");
   if(!controller.signal.aborted){setReminder({id,draft:b.draft,asOf:b.asOf,type});setNow(Date.now());}
  }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Draft unavailable");}
  finally{if(draftRequest.current===controller){draftRequest.current=null;setDraftBusy(false);}}
 }
 async function copyReminder(){if(!reminder||!communicationFresh(reminder.asOf))return;const version=draftGeneration.current;try{await navigator.clipboard.writeText(`Subject: ${reminder.draft.subject}\n\n${reminder.draft.body}`);if(draftGeneration.current===version)setCopyState("Copied. Nothing has been sent.");}catch{if(draftGeneration.current===version)setCopyState("Copy manually from the current draft below.");}}
 return <div className="space-y-4 p-3 sm:p-4">
  <div className="flex items-center justify-between gap-3"><div><h3 className="font-semibold">Office work</h3><p className="text-xs text-[var(--text-muted)]">Live-record review · no AI credits used</p></div><button type="button" onClick={retry} disabled={busy||draftBusy} aria-label="Refresh office work" className={btn}><RefreshCw size={16} className={busy?"animate-spin":""}/>Refresh</button></div>
  <nav className="flex flex-wrap gap-1 rounded-lg border border-[var(--border-soft)] p-1" aria-label="Office manager sections">{([["work","Today"],["prepare","Prepare"],["approvals",`Approvals${data?.approvals?` (${activeApprovals.length})`:""}`],["weekly","Last 7 days"]] as const).map(([v,label])=><button key={v} type="button" aria-pressed={tab===v} onClick={()=>changeTab(v)} className={`flex-1 rounded-md px-3 py-2 text-sm font-semibold ${tab===v?"bg-[#103d2e] text-white":"hover:bg-[var(--surface-muted)]"}`}>{label}</button>)}</nav>
  {busy&&<p role="status" className="p-4 text-sm text-[var(--text-muted)]">Reviewing your records…</p>}
  {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
  {data&&<><p className="text-xs text-[var(--text-muted)]">{data.scope} · Checked {new Date(data.asOf).toLocaleString("en-GB")}</p>
  {tab==="work"&&<>
   <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{([["Outstanding invoices",data.ledger?.outstanding,"/invoices?view=outstanding"],["Overdue payments",data.ledger?.overdue,"/invoices?view=due"],["Draft invoices",data.ledger?.draftBalance,"/invoices?view=draft"]] as const).map(([label,value,href])=><Link href={href} onClick={onNavigate} key={label} className={panel+" bg-[var(--surface-muted)] hover:border-emerald-500"}><p className="text-xs text-[var(--text-muted)]">{label}</p><p className="mt-1 break-words text-lg font-semibold tabular-nums">{money(value,currency)}</p></Link>)}</div>
   <p className="text-xs text-[var(--text-muted)]">{data.ledger?.basis??"Invoice totals unavailable."} Linked registers may use a different permitted depot or department scope.</p>
   {activeApprovals.length>0&&<button onClick={()=>changeTab("approvals")} className={panel+" flex w-full items-center gap-3 text-left hover:border-emerald-600"}><Clock3 size={20} className="shrink-0 text-emerald-700"/><div className="min-w-0 flex-1"><p className="font-semibold">{activeApprovals.length} loaded approval{activeApprovals.length===1?"":"s"} awaiting your decision</p><p className="text-xs text-[var(--text-muted)]">Review before expiry · no automatic execution</p></div><ArrowRight size={16}/></button>}
   {data.work?<section className="space-y-3">
    <h4 className="flex items-center gap-2 text-sm font-semibold"><ClipboardList size={18}/> Today's worklist</h4>
    <section className="space-y-2 rounded-xl border border-[var(--border-soft)] p-3" aria-label="Daily business briefing">
      <h5 className="font-semibold">Daily business briefing</h5>
      <p className="text-xs text-[var(--text-muted)]">Snapshot {new Date(data.asOf).toLocaleString("en-GB")} · Select a category to review. Categories may overlap; counts are not a total of unique tasks.</p>
      <div className="grid grid-cols-2 gap-2">{briefing.map(item=><button type="button" key={item.kind} onClick={()=>changeKind(item.kind)} aria-pressed={kind===item.kind} className={panel+" text-left hover:border-emerald-600"}><p className="text-xs text-[var(--text-muted)]">{labels[item.kind].label}</p><p className="text-xl font-bold tabular-nums">{item.count??"—"}</p><p className="text-xs text-[var(--text-muted)]">{item.count===null?"Unavailable":item.count===0?"Nothing to review":item.loaded<item.count?`${item.loaded} loaded · more in register`:"Review work"}</p></button>)}</div>
    </section>
    {unavailableCount>0&&<p role="status" className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900"><AlertCircle size={16} className="shrink-0"/>{unavailableCount} work categor{unavailableCount===1?"y is":"ies are"} unavailable. No zero counts assumed.</p>}
    {groups.some(g=>["charge_review","waiting_parts","late_orders","replenishment"].includes(g.kind))&&<div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Business checks">
     {(["charge_review","waiting_parts","late_orders","replenishment"] as const).flatMap(k=>{const g=groups.find(x=>x.kind===k);return g?[<button type="button" key={k} aria-pressed={kind===k} onClick={()=>changeKind(k)} className={panel+" text-left hover:border-emerald-600 "+(kind===k?"border-emerald-600 ring-1 ring-emerald-600":"")}><p className="text-xs text-[var(--text-muted)]">{labels[k].label}</p><p className="mt-1 text-xl font-bold tabular-nums">{g.count??"—"}</p>{g.count===null&&<p className="text-[10px] text-[var(--text-muted)]">Unavailable</p>}</button>]:[];})}
    </div>}
    <div className="flex flex-wrap gap-2">
     <label className="min-w-52 flex-1 text-xs font-semibold">Work category<select className="mt-1 w-full rounded-lg border border-[var(--border-soft)] bg-[var(--surface-muted)] p-2 text-sm" value={kind} onChange={e=>changeKind(e.target.value as WorkKind|"focus")}><option value="focus">Suggested next tasks ({suggested.length})</option>{groups.map(g=><option key={g.kind} value={g.kind}>{labels[g.kind].label} ({g.count??"unavailable"})</option>)}</select></label>
     <label className="min-w-40 flex-1 text-xs font-semibold">Search this list<div className="mt-1 flex items-center gap-2 rounded-lg border border-[var(--border-soft)] bg-[var(--surface-muted)] px-2"><Search size={15}/><input type="search" value={search} onChange={e=>{setSearch(e.target.value);setLimit(10);}} placeholder="Job, invoice, order, part…" className="min-h-9 min-w-0 flex-1 bg-transparent text-sm outline-none"/></div></label>
    </div>
    <div className="overflow-hidden rounded-xl border border-[var(--border-soft)]">
     <header className="space-y-2 border-b border-[var(--border-soft)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h5 className="font-semibold">{kind==="focus"?"Suggested next tasks":group?labels[group.kind].label:"Worklist"}</h5>{group&&labels[group.kind].href&&<Link href={labels[group.kind].href!} onClick={onNavigate} className="flex items-center gap-1 text-xs font-semibold underline">Open register <ArrowRight size={14}/></Link>}{kind==="timesheets"&&onAsk&&<button className={btn} onClick={()=>onAsk("List my company-wide unlinked subcontract timesheets. Do not create or invoice anything.")}>Ask assistant</button>}</div>
      <p className="text-xs text-[var(--text-muted)]">{kind==="focus"?"Prioritises completion approvals, overdue balances, charge checks and invoice preparation, then other work. Shows up to ten distinct loaded records across categories; select a category for more.":group?.note}</p>
      {group?.count!=null&&group.count>group.rows.length&&<p className="text-xs text-amber-700">Loaded {group.rows.length} of {group.count} items. Open the register for more where available.</p>}
     </header>
     <ul className="divide-y divide-[var(--border-soft)]">{matches.slice(0,limit).map(({kind:k,row:r})=><li key={k+":"+r.id} className="space-y-2 p-3">
      <div className="flex justify-between gap-3"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="text-xs font-semibold text-[var(--text-muted)]">{labels[k].label}</p>{r.attention&&<span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">Check required</span>}</div><p className="mt-1 font-semibold break-words">{r.label}</p><p className="text-xs text-[var(--text-muted)] break-words">{r.detail}</p>{k!=="replenishment"&&<p className="mt-1 text-xs text-[var(--text-muted)]">{dateLabel(k,r)}</p>}{k==="charge_review"&&<p className="mt-1 text-xs text-[var(--text-muted)]">No-charge or warranty work may be intentional.</p>}{k==="replenishment"&&<p className="mt-1 text-xs text-[var(--text-muted)]">Check incoming orders before buying.</p>}</div>{r.amount!==undefined&&<div className="shrink-0 text-right"><p className="text-sm font-semibold tabular-nums">{money(r.amount,currency)}</p>{k==="overdue"&&<p className="text-[10px] text-[var(--text-muted)]">Before credits</p>}</div>}</div>
      <div className="flex flex-wrap gap-2">
       {labels[k].rowHref&&<Link href={labels[k].rowHref!(r.id)} onClick={onNavigate} className={r.reminder||r.quoteFollowup||r.purchaseFollowup?btn:primary}>{labels[k].action??"Open record"} <ArrowRight size={14}/></Link>}
       {r.reminder&&<button type="button" disabled={draftBusy} className={primary} onClick={()=>void prepareReminder(r.id)}><Mail size={15}/>Draft reminder</button>}
       {r.quoteFollowup&&<button type="button" disabled={draftBusy} className={primary} onClick={()=>void prepareReminder(r.id,"quote")}><Mail size={15}/>Draft follow-up</button>}
       {r.purchaseFollowup&&<button type="button" disabled={draftBusy} className={primary} onClick={()=>void prepareReminder(r.id,"purchase")}><Mail size={15}/>Draft supplier update</button>}
       {k==="timesheets"&&onAsk&&<button className={btn} onClick={()=>onAsk("Review my company-wide unlinked subcontract timesheets. Do not create or invoice anything.")}>Review timesheets</button>}
      </div></li>)}</ul>
     {!matches.length&&<p className="p-4 text-sm text-[var(--text-muted)]">{group?.count===null?"Review unavailable.":search?"No matching loaded items.":unavailableCount&&kind==="focus"?"No suggested tasks from the available records. Some categories could not be checked.":"Nothing in this review list."}</p>}
     {matches.length>limit&&<button className="w-full border-t border-[var(--border-soft)] p-3 text-sm font-semibold" onClick={()=>setLimit(n=>n+10)}>Show more ({matches.length-limit})</button>}
    </div>
   </section>:<p className="text-sm text-[var(--text-muted)]">Worklist unavailable.</p>}
   {data.banking?.enabled&&<Link href="/administration/finance/bank" onClick={onNavigate} className={panel+" flex items-center gap-3 hover:border-emerald-600"}><Landmark size={20}/><div className="min-w-0 flex-1"><p className="font-semibold">Bank reconciliation</p><p className="text-xs text-[var(--text-muted)]">Company-wide transactions needing review</p></div><p className="font-bold">{data.banking.needsReview??"—"}</p><ArrowRight size={16}/></Link>}
   {reminder&&<section ref={reminderRef} className="space-y-3 rounded-xl border border-emerald-500/40 p-3"><div className="flex justify-between gap-2"><h4 className="font-semibold">{reminder.type==="invoice"?"Draft payment reminder":reminder.type==="quote"?"Draft quote follow-up":"Draft supplier update"}</h4><button className="text-sm underline" onClick={clearDraft}>Close</button></div><p className="text-xs text-[var(--text-muted)]">Checked {new Date(reminder.asOf).toLocaleTimeString("en-GB")}. Verify current records and recipient before manually sending. Nothing is sent or saved.</p>{reminder.draft.recipientLabel&&<p className="text-xs text-[var(--text-muted)]">Intended contact: {reminder.draft.recipientLabel}</p>}{!draftFresh&&<p className="text-xs text-amber-700">Draft expired. Recheck before copying.</p>}{draftFresh&&<><label className="block text-xs font-semibold">Subject<input readOnly value={reminder.draft.subject} className="mt-1 w-full rounded-lg border border-[var(--border-soft)] bg-[var(--surface-muted)] p-2 text-sm"/></label><label className="block text-xs font-semibold">Message<textarea readOnly rows={9} value={reminder.draft.body} className="mt-1 w-full rounded-lg border border-[var(--border-soft)] bg-[var(--surface-muted)] p-2 text-sm"/></label></>}<div className="flex flex-wrap gap-2"><button className={primary} disabled={!draftFresh} onClick={()=>void copyReminder()}><Copy size={15}/>Copy draft</button><button className={btn} disabled={draftBusy} onClick={()=>void prepareReminder(reminder.id,reminder.type)}><RefreshCw size={15}/>Recheck draft</button><Link href={`/${reminder.type==="invoice"?"invoices":reminder.type==="quote"?"quotes":"stock/purchase-orders"}/${encodeURIComponent(reminder.id)}`} onClick={onNavigate} className={btn}>Open record</Link></div>{copyState&&<p role="status" className="text-xs">{copyState}</p>}</section>}
  </>}
  {tab==="prepare"&&<OfficePreparation key={scopeQuery+":"+refresh} companyId={companyId} branchId={branchId} financeBranchId={financeBranchId} groups={groups} onNavigate={onNavigate}/>}
  {tab==="approvals"&&<section className="space-y-3"><h4 className="text-sm font-semibold">Awaiting your approval</h4><p className="text-xs text-[var(--text-muted)]">{data.writesEnabled?"Only explicitly confirmed actions can change business records.":"Business-record writes are disabled. Proposals may be reviewed or cancelled."} Proposals expire after 15 minutes.</p>{data.approvals===null?<p>Approval queue unavailable.</p>:data.approvals.rows.length?<ul className="space-y-2">{data.approvals.rows.map(a=>{const active=isCurrent(a.expiresAt,now);return <li key={a.id} className={panel+" flex items-start justify-between gap-2"}><div className="min-w-0"><p className="font-semibold">{actionNames[String(a.preview.kind)]??"Review action"}</p><p className="text-xs text-[var(--text-muted)] break-words">{String(a.preview.customerName||a.preview.name||a.preview.description||"Review saved details")}</p><p className="mt-1 text-xs text-[var(--text-muted)]">{active?"Expires "+new Date(a.expiresAt).toLocaleTimeString("en-GB"):"Expired – prepare again if still needed"}</p></div><button disabled={!active} onClick={()=>onReviewChat(a.chatId,a.id)} className={primary}>{active?"Review":"Expired"}</button></li>;})}</ul>:<p className={panel+" text-sm text-[var(--text-muted)]"}>No reviewable approvals in this company and depot scope.</p>}{data.approvals?.count!=null&&data.approvals.count>data.approvals.rows.length&&<p className="text-xs text-[var(--text-muted)]">Some pending records were not loaded or reviewable. Refresh or inspect their conversations.</p>}
   <h4 className="flex items-center gap-2 pt-2 text-sm font-semibold"><Clock3 size={16}/>Recent activity</h4>{data.activity===null?<p className="text-sm">Activity unavailable.</p>:data.activity.length?<ul className="space-y-2">{data.activity.slice(0,15).map(a=><li key={a.id} className={panel+" flex justify-between gap-2"}><div><p className="font-semibold text-sm">{actionNames[a.kind]??"Action"}</p><p className="text-xs text-[var(--text-muted)]">{activityLabels[a.status]??a.status} · {new Date(a.createdAt).toLocaleString("en-GB")}</p></div><button className="text-xs font-semibold underline" onClick={()=>onReviewChat(a.chatId,activeApprovals.some(p=>p.id===a.id)?a.id:undefined)}>{activeApprovals.some(p=>p.id===a.id)?"Review action":"Open conversation"}</button></li>)}</ul>:<p className="text-sm text-[var(--text-muted)]">No recent activity in this depot scope.</p>}<p className="text-xs text-[var(--text-muted)]">Drawn from the latest 50 requests. Check uncertain results before retrying.</p>
  </section>}
  {tab==="weekly"&&<section className="space-y-3"><h4 className="flex items-center gap-2 font-semibold"><CalendarDays size={18}/>Seven-day invoice briefing</h4>{data.work?.weekly?<><p className="text-sm text-[var(--text-muted)]">{fmtDate(data.work.weekly.from)} – {fmtDate(data.work.weekly.to)}</p><div className="grid grid-cols-2 gap-2">{([["Issued invoices",data.work.weekly.issued,data.work.weekly.issuedCount],["Fully paid invoices",data.work.weekly.paid,data.work.weekly.paidCount]] as const).map(([label,value,count])=><div key={label} className={panel}><p className="text-xs text-[var(--text-muted)]">{label}</p><p className="mt-1 text-lg font-bold">{money(value,currency)}</p><p className="text-xs">{count} invoices</p></div>)}</div><p className="text-xs text-[var(--text-muted)]">{data.work.weekly.note}</p><Link href="/invoices" onClick={onNavigate} className={btn}>Open invoices</Link></>:<p className="text-sm text-[var(--text-muted)]">Weekly invoice briefing unavailable.</p>}</section>}
  </>}
 </div>;
}
