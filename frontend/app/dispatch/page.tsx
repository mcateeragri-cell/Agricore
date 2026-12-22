"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, MapPin, RefreshCw, Search, Users, Wrench, X, AlertTriangle, Plus } from "lucide-react";
import WorkspaceHeader from "@/Components/ui/WorkspaceHeader";
import { useNavigationUser } from "@/Components/navigation/use-navigation-user";
import { workspaceKey } from "@/lib/customer-machine-workspace";
import { clippedHours, isUrgent, matchesPlanner, shiftDayKey } from "@/lib/service/planner";
import { dateTimeLocal, isActiveBooking, isPlannedBooking, validBookingWindow, validDateKey, type BookingState, type BookingVersion } from "@/lib/service/dispatch";

type Technician={user_id:string;full_name:string;job_title:string|null;calendar_colour:string|null;eligibleBranchIds:string[]};
type Customer={id:string;contact_name:string|null;business_name:string|null};
type Machine={id:string;make:string|null;model:string|null;registration:string|null};
type Job={id:string;branch_id?:string;job_number:string;status:string;priority:string;fault_reported:string|null;customers:Customer|Customer[]|null;machines:Machine|Machine[]|null};
type Assignment={id:string;job_id:string;branch_id:string;user_id:string;scheduled_start:string;scheduled_end:string;assignment_status:string;notes:string|null;updated_at:string|null;jobs:Job|Job[]|null;last_location:{jobId:string;latitude:number;longitude:number;capturedAt:string;phase:"travel_start"|"arrival"}|null};
type StaffEvent={id:string;user_id:string;starts_at:string;ends_at:string;title:string|null;event_type:string};
type Data={date:string;rangeStart:string;rangeEnd:string;companyId:string;branchId:string|null;technicians:Technician[];jobs:Job[];assignments:Assignment[];events:StaffEvent[];bookingStates:Record<string,BookingState>;jobCount:number|null;assignmentCount:number|null;eventCount:number|null;canManage:boolean};
type Scope={companyId:string;branchId:string|null};
type Editor={jobId:string;label:string;branchId:string;userId:string;startDate:string;endDate:string;startTime:string;endTime:string;notes:string;original:Assignment|null};
const surface="rounded-xl border border-[var(--border)] bg-[var(--surface)]";
const control="min-h-10 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text-primary)]";
const primary="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#103d2e] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#18543f] disabled:opacity-50";
const subtle=control+" inline-flex items-center justify-center gap-2 font-semibold hover:bg-[var(--surface-muted)] disabled:opacity-50";
const rel=<T,>(r:T|T[]|null|undefined):T|null=>Array.isArray(r)?r[0]??null:r??null;
function customer(job:Job|null){const c=rel(job?.customers);return c?.business_name||c?.contact_name||"Customer not recorded";}
function machine(job:Job|null){const m=rel(job?.machines);return [m?.make,m?.model,m?.registration].filter(Boolean).join(" · ")||"Machine not recorded";}
function localDay(date=new Date()){return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,10);}
function time(input:string){const d=new Date(input);return Number.isFinite(d.getTime())?d.toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"}):"—";}
function dayTime(input:string,selected:string){const d=new Date(input);return Number.isFinite(d.getTime())?(localDay(d)!==selected?d.toLocaleDateString("en-GB",{day:"numeric",month:"short"})+" ":"")+time(input):"—";}
function label(s:string){return s.replace(/_/g," ").replace(/^./,v=>v.toUpperCase());}
function overdue(a:Assignment,now:number){return isActiveBooking(a.assignment_status)&&Date.parse(a.scheduled_end)<now;}
function age(input:string|null){if(!input||!Number.isFinite(Date.parse(input)))return "Time unknown";const m=Math.max(0,Math.floor((Date.now()-Date.parse(input))/60000));return m<1?"Just now":m<60?`${m}m ago`:m<1440?`${Math.floor(m/60)}h ago`:`${Math.floor(m/1440)}d ago`;}
function version(a:Assignment):BookingVersion{return {userId:a.user_id,start:a.scheduled_start,end:a.scheduled_end,status:a.assignment_status,updatedAt:a.updated_at};}

export default function DispatchPage(){
  const {userState,loading,switchingCompany,switchingBranch}=useNavigationUser();
  if(loading||switchingCompany||switchingBranch)return <p className="p-6 text-sm">Loading dispatch…</p>;
  if(!userState.activeCompany)return <p className="p-6 text-sm">Select a company to open Dispatch.</p>;
  return <DispatchWorkspace key={workspaceKey(userState)} scope={{companyId:userState.activeCompany.id,branchId:userState.activeBranchId}}/>;
}
function DispatchWorkspace({scope}:{scope:Scope}){
  const [date,setDate]=useState(localDay);
  const [loaded,setLoaded]=useState<Data|null>(null);
  const [busy,setBusy]=useState(true);
  const [loadError,setLoadError]=useState("");
  const [notice,setNotice]=useState("");
  const [view,setView]=useState<"day"|"queue">("day");
  const [search,setSearch]=useState("");
  const [queueFilter,setQueueFilter]=useState<"unallocated"|"booked"|"unknown"|"all">("unallocated");
  const [status,setStatus]=useState("all");
  const [techFilter,setTechFilter]=useState("all");
  const [urgent,setUrgent]=useState(false);
  const [target,setTarget]=useState("");
  const [page,setPage]=useState(1);
  const [editor,setEditor]=useState<Editor|null>(null);
  const [saving,setSaving]=useState(false);
  const [editError,setEditError]=useState("");
  const [blocked,setBlocked]=useState(false);
  const [dragged,setDragged]=useState<string|null>(null);
  const [lastRefresh,setLastRefresh]=useState<number|null>(null);
  const saveLock=useRef(false);
  const sequence=useRef(0), active=useRef(date), inflight=useRef<AbortController|null>(null);
  active.current=date;
  const data=loaded?.date===date?loaded:null;
  const load=useCallback(async(background=false)=>{
    if(active.current!==date)return;
    if(background&&inflight.current)return;
    inflight.current?.abort();
    const controller=new AbortController();inflight.current=controller;
    const id=++sequence.current;
    if(!background)setBusy(true);
    const current=()=>sequence.current===id&&active.current===date&&!controller.signal.aborted;
    try{
      const start=dateTimeLocal(date,"00:00"),end=dateTimeLocal(shiftDayKey(date,1),"00:00");
      if(!start||!end)throw new Error("Unable to determine local day boundaries.");
      const params=new URLSearchParams({date,start,end});
      const result=await fetch(`/api/dispatch?${params.toString()}`,{cache:"no-store",signal:controller.signal});
      const body=await result.json();
      if(!result.ok)throw new Error(body.error||"Unable to load dispatch.");
      if(body.date!==date||body.companyId!==scope.companyId||body.branchId!==scope.branchId||!Array.isArray(body.assignments)||!Array.isArray(body.events)||!Array.isArray(body.jobs)||!Array.isArray(body.technicians))throw new Error("The workspace changed or the planner response was incomplete. Refresh.");
      if(current()){setLoaded(body);setLastRefresh(Date.now());setLoadError("");}
    }catch(e){if(current())setLoadError(e instanceof Error?e.message:"Unable to load dispatch.");}
    finally{if(current()){setBusy(false);inflight.current=null;}}
  },[date,scope.companyId,scope.branchId]);
  useEffect(()=>{void load();return()=>{sequence.current++;inflight.current?.abort();inflight.current=null;};},[load]);
  // Refresh only the current day, while visible, and never interrupt a booking editor.
  useEffect(()=>{
    if(editor||saving||date!==localDay())return;
    const tick=()=>{if(document.visibilityState==="visible")void load(true);};
    const interval=window.setInterval(tick,30_000);
    document.addEventListener("visibilitychange",tick);
    return()=>{window.clearInterval(interval);document.removeEventListener("visibilitychange",tick);};
  },[load,date,editor,saving]);
  function changeDate(next:string){if(!validDateKey(next)||saving||editor)return;setDate(next);setNotice("");setLoadError("");setTarget("");setDragged(null);}
  function switchView(next:"day"|"queue"){setView(next);setSearch("");setUrgent(false);setPage(1);if(next==="day")setTarget("");}
  const rows=data?.assignments??[];
  const jobs=data?.jobs??[];
  const activeRows=rows.filter(a=>isActiveBooking(a.assignment_status));
  const states=data?.bookingStates??{};
  const pending=jobs.filter(j=>states[j.id]==="unallocated");
  const byTech=useMemo(()=>{
    const grouped=new Map<string,Assignment[]>();
    for(const a of data?.assignments??[]){const list=grouped.get(a.user_id)??[];list.push(a);grouped.set(a.user_id,list);}
    return grouped;
  },[data]);
  const staffByTech=useMemo(()=>{
    const grouped=new Map<string,StaffEvent[]>();
    for(const event of data?.events??[]){const list=grouped.get(event.user_id)??[];list.push(event);grouped.set(event.user_id,list);}
    return grouped;
  },[data]);
  const now=lastRefresh??Date.now();
  const queue=jobs.filter(j=>(queueFilter==="all"||(states[j.id]??"unknown")===queueFilter)&&(!urgent||isUrgent(j.priority??""))&&matchesPlanner(search,j.job_number,j.fault_reported,customer(j),machine(j),j.priority,j.status)&&(!target||data?.technicians.find(t=>t.user_id===target)?.eligibleBranchIds.includes(j.branch_id??""))).sort((a,b)=>Number(isUrgent(b.priority??""))-Number(isUrgent(a.priority??"")));
  const list=queue.slice((page-1)*20,page*20);
  useEffect(()=>{setPage(old=>Math.min(old,Math.max(1,Math.ceil(queue.length/20))));},[queue.length]);
  const fresh=!!data&&!loadError&&!busy;
  const writable=fresh&&data.canManage&&!saving;
  function begin(job:Job,userId=target){
    if(!writable||states[job.id]!=="unallocated"||!job.branch_id)return;
    setEditError("");setBlocked(false);
    setEditor({jobId:job.id,label:`${job.job_number} · ${customer(job)}`,branchId:job.branch_id,userId,startDate:date,endDate:date,startTime:"08:00",endTime:"09:00",notes:"",original:null});
  }
  function edit(a:Assignment,receiver=a.user_id){
    if(!writable||!isPlannedBooking(a.assignment_status))return;
    const s=new Date(a.scheduled_start),e=new Date(a.scheduled_end);if(!Number.isFinite(s.getTime())||!Number.isFinite(e.getTime()))return;
    setEditError("");setBlocked(false);
    setEditor({jobId:a.job_id,label:`${rel(a.jobs)?.job_number??"Booking"} · ${customer(rel(a.jobs))}`,branchId:a.branch_id,userId:receiver,startDate:localDay(s),endDate:localDay(e),startTime:time(a.scheduled_start),endTime:time(a.scheduled_end),notes:a.notes??"",original:a});
  }
  function close(){if(!saving){setEditor(null);setBlocked(false);setEditError("");}}
  async function save(cancel=false){
    if(!editor||!writable||blocked||saveLock.current)return;
    let start=dateTimeLocal(editor.startDate,editor.startTime),end=dateTimeLocal(editor.endDate,editor.endTime);
    // An unchanged timestamp preserves original seconds/offset, including an ambiguous autumn DST hour.
    if(editor.original){
      const original=editor.original;
      if(editor.startDate===localDay(new Date(original.scheduled_start))&&editor.startTime===time(original.scheduled_start))start=original.scheduled_start;
      if(editor.endDate===localDay(new Date(original.scheduled_end))&&editor.endTime===time(original.scheduled_end))end=original.scheduled_end;
    }
    if(!cancel&&(!editor.userId||!start||!end||!validBookingWindow(start,end))){setEditError("Choose a compatible engineer and a valid start and finish (maximum seven days).");return;}
    saveLock.current=true;setSaving(true);setEditError("");setNotice("");
    try{
      const response=await fetch("/api/dispatch",{method:editor.original?"PATCH":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({scope,jobId:editor.jobId,userId:editor.userId,scheduledStart:start,scheduledEnd:end,notes:editor.notes,assignmentId:editor.original?.id,expected:editor.original?version(editor.original):undefined,action:cancel?"cancel":"edit"})});
      const result=await response.json();
      if(!response.ok){if(result.code==="schedule_clash"||response.status===400){setEditError(result.error||"Review the booking details.");return;}throw new Error(result.error||"Unable to save booking.");}
      setEditor(null);setNotice(result.message||"Booking saved.");setTarget("");setView("day");
      const next=cancel?date:editor.startDate;
      if(next!==date)setDate(next);else await load();
    }catch(e){setBlocked(true);setLoadError("A booking change could not be verified. Refresh to review the current schedule.");setEditError((e instanceof Error?e.message:"Save could not be verified.")+" Close and refresh the board before retrying.");}
    finally{saveLock.current=false;setSaving(false);}
  }
  const displayedTechs=(data?.technicians??[]).filter(t=>techFilter==="all"||t.user_id===techFilter);
  const hiddenRows=rows.filter(a=>!data?.technicians.some(t=>t.user_id===a.user_id));
  const matches=(a:Assignment)=>{
    const j=rel(a.jobs);
    return (status==="all"?a.assignment_status!=="cancelled":status===a.assignment_status)&&(!urgent||isUrgent(j?.priority??""))&&matchesPlanner(search,j?.job_number,customer(j),machine(j),j?.fault_reported,a.notes,a.assignment_status);
  };
  function pickForEngineer(t:Technician){setTarget(t.user_id);setView("queue");setQueueFilter("unallocated");setSearch("");setUrgent(false);setPage(1);}
  const countLimit=(total:number|null|undefined,shown:number)=>total===null||total===undefined?"total unknown":total>shown?`${shown} of ${total} loaded`:"";
  return <main className="mx-auto max-w-[1680px] space-y-4 p-3 sm:p-5 lg:p-7">
    <WorkspaceHeader title="Dispatch" description="Allocate jobs, manage bookings and follow engineer progress." actions={<>
      <Link href="/calendar" className={subtle}><CalendarDays size={16}/>Calendar</Link><Link href="/workshop" className={subtle}><Wrench size={16}/>Workshop</Link>
      <button disabled={!!editor||saving||busy} onClick={()=>void load()} className={subtle}><RefreshCw size={16} className={busy?"animate-spin":""}/>Refresh</button>
    </>}/>
    <div className={surface+" flex flex-wrap items-center justify-between gap-3 p-3"}>
      <div className="flex flex-wrap items-center gap-1.5">
        <button aria-label="Previous day" disabled={!!editor||saving} className={subtle} onClick={()=>changeDate(shiftDayKey(date,-1))}><ChevronLeft size={18}/></button>
        <input aria-label="Dispatch date" type="date" className={control} value={date} disabled={!!editor||saving} onChange={e=>changeDate(e.target.value)}/>
        <button aria-label="Next day" disabled={!!editor||saving} className={subtle} onClick={()=>changeDate(shiftDayKey(date,1))}><ChevronRight size={18}/></button>
        <button disabled={!!editor||saving} className={subtle} onClick={()=>changeDate(localDay())}>Today</button>
      </div>
      <div className="text-xs text-[var(--text-secondary)]">{busy?"Loading…":loadError?"Refresh required":lastRefresh?`Updated ${age(new Date(lastRefresh).toISOString())} · ${date===localDay()?"Refresh every 30s when visible":"Historical / future date"}`:""}</div>
    </div>
    {loadError&&<div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">{loadError} {data?"Showing the last loaded snapshot; booking actions are disabled.":""}</div>}
    {notice&&<p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
    {data&&<>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Metric title="Unallocated jobs" value={pending.length} icon={<Plus size={17}/>} active={view==="queue"} onClick={()=>{setTarget("");setQueueFilter("unallocated");switchView("queue");}}/>
        <Metric title="Bookings on date" value={activeRows.length} icon={<CalendarDays size={17}/>} active={view==="day"&&status==="all"} onClick={()=>{setStatus("all");switchView("day");}}/>
        <Metric title="Travelling / working" value={rows.filter(a=>["travelling","in_progress"].includes(a.assignment_status)).length} icon={<Users size={17}/>} onClick={()=>{setStatus("active");switchView("day");}}/>
        <Metric title="Past booking finish" value={rows.filter(a=>overdue(a,now)).length} icon={<AlertTriangle size={17}/>} onClick={()=>{setStatus("overdue");switchView("day");}}/>
      </div>
      {(data.jobCount!==jobs.length||data.assignmentCount!==rows.length||data.eventCount!==data.events.length||Object.values(states).includes("unknown"))&&<p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Counts refer to loaded records. Jobs: {countLimit(data.jobCount,jobs.length)||"loaded"}; bookings: {countLimit(data.assignmentCount,rows.length)||"loaded"}; staff events: {countLimit(data.eventCount,data.events.length)||"loaded"}. Unknown booking states cannot be allocated here.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button aria-pressed={view==="day"} className={view==="day"?primary:subtle} onClick={()=>{setStatus("all");switchView("day");}}>Schedule</button>
        <button aria-pressed={view==="queue"} className={view==="queue"?primary:subtle} onClick={()=>{setTarget("");setQueueFilter("unallocated");switchView("queue");}}>Allocation queue <span className="rounded-md bg-black/10 px-1.5 text-xs">{pending.length}</span></button>
        <div className="ml-auto flex min-w-44 flex-1 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3"><Search size={17} className="shrink-0 text-[var(--text-secondary)]"/><input aria-label="Search dispatch" placeholder="Search job, customer, machine…" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} className="min-h-10 w-full min-w-0 bg-transparent text-sm outline-none"/></div>
        <label className="inline-flex items-center gap-2 px-2 text-sm"><input type="checkbox" checked={urgent} onChange={e=>{setUrgent(e.target.checked);setPage(1);}}/>High / urgent</label>
      </div>
      {view==="queue"?<section className={surface+" overflow-hidden"}>
        <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] p-4">
          <div className="min-w-40 flex-1"><h2 className="font-bold">Allocation queue</h2><p className="text-xs text-[var(--text-secondary)]">Unallocated means no active booking on any date, for the loaded jobs.</p></div>
          {target&&<button className={subtle} onClick={()=>{setTarget("");setPage(1);}}>For {data.technicians.find(t=>t.user_id===target)?.full_name} <X size={14}/></button>}
          <select aria-label="Booking state" className={control} value={queueFilter} onChange={e=>{setQueueFilter(e.target.value as typeof queueFilter);setPage(1);}}><option value="unallocated">Unallocated</option><option value="booked">Already booked</option><option value="unknown">Needs verification</option><option value="all">All loaded jobs</option></select>
        </div>
        {list.length?list.map(j=><article key={j.id} className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] p-3.5 last:border-b-0">
          <Link href={`/jobs/${j.id}`} className="min-w-0 flex-1 basis-44"><div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{j.job_number}</span><Priority priority={j.priority}/></div><div className="mt-1 text-sm font-medium">{customer(j)}</div><p className="mt-0.5 text-xs text-[var(--text-secondary)]">{machine(j)} · {label(j.status??"")}</p></Link>
          <p className="line-clamp-2 min-w-0 flex-1 basis-44 text-sm text-[var(--text-secondary)]">{j.fault_reported||"No fault recorded"}</p>
          {states[j.id]==="unallocated"?<button className={primary} disabled={!writable} onClick={()=>begin(j)}><Plus size={15}/>Book</button>:<span className="rounded-md bg-[var(--surface-muted)] px-2.5 py-1.5 text-xs font-semibold">{states[j.id]==="booked"?"Active booking exists":"Booking unverified"}</span>}
          <Link aria-label={`Open ${j.job_number}`} className={subtle} href={`/jobs/${j.id}`}>Open<ChevronRight size={14}/></Link>
        </article>):<p className="p-8 text-center text-sm text-[var(--text-secondary)]">No jobs match this queue.</p>}
        <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] px-4 py-3 text-xs"><span>{queue.length} matching loaded jobs</span><div className="flex items-center gap-2"><button className={subtle} disabled={page===1} onClick={()=>setPage(v=>v-1)}>Previous</button><span>{page} / {Math.max(1,Math.ceil(queue.length/20))}</span><button className={subtle} disabled={page*20>=queue.length} onClick={()=>setPage(v=>v+1)}>Next</button></div></div>
      </section>:<>
        <div className="flex flex-wrap gap-2">
          <select className={control} aria-label="Engineer" value={techFilter} onChange={e=>setTechFilter(e.target.value)}><option value="all">All engineers</option>{data.technicians.map(t=><option key={t.user_id} value={t.user_id}>{t.full_name}</option>)}</select>
          <select className={control} aria-label="Booking status" value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All except cancelled</option><option value="active">Travelling / working</option><option value="overdue">Past booking finish</option>{["scheduled","confirmed","travelling","in_progress","completed","cancelled"].map(s=><option key={s} value={s}>{label(s)}</option>)}</select>
        </div>
        <div className="grid items-start gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {displayedTechs.map(t=>{
            const all=byTech.get(t.user_id)??[],events=staffByTech.get(t.user_id)??[];
            const bookedHours=all.filter(a=>a.assignment_status!=="cancelled").reduce((sum,a)=>sum+clippedHours(a.scheduled_start,a.scheduled_end,new Date(data.rangeStart),new Date(data.rangeEnd)),0);
            const scheduled=all.filter(a=>status==="active"?["travelling","in_progress"].includes(a.assignment_status)&&matchesWithoutStatus(a):status==="overdue"?overdue(a,now)&&matchesWithoutStatus(a):matches(a));
            const live=all.find(a=>["travelling","in_progress"].includes(a.assignment_status));
            const drop=dragged?rows.find(a=>a.id===dragged):null;
            const dropOK=!!drop&&writable&&t.user_id!==drop.user_id&&t.eligibleBranchIds.includes(drop.branch_id);
            function matchesWithoutStatus(a:Assignment){const j=rel(a.jobs);return (!urgent||isUrgent(j?.priority??""))&&matchesPlanner(search,j?.job_number,customer(j),machine(j),j?.fault_reported,a.notes,a.assignment_status);}
            return <section key={t.user_id} className={surface+(dropOK?" ring-2 ring-emerald-300":"")} onDragOver={e=>{if(dropOK)e.preventDefault();}} onDrop={e=>{e.preventDefault();if(dropOK&&drop)edit(drop,t.user_id);setDragged(null);}}>
              <div className="border-b border-[var(--border)] p-3.5"><div className="flex items-center justify-between gap-2"><div className="min-w-0"><p className="truncate font-bold">{t.full_name}</p><p className="text-xs text-[var(--text-secondary)]">{t.job_title||"Engineer"}</p></div><Status value={live?.assignment_status??(all.some(a=>isActiveBooking(a.assignment_status))?"Booked":"No active booking shown")}/></div>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]"><Clock3 size={14}/>{bookedHours.toFixed(1)} booked hrs · {all.filter(a=>isActiveBooking(a.assignment_status)).length} active · {events.length} staff events</div>
              {data.canManage&&<button disabled={!writable} className={subtle+" mt-3 w-full"} onClick={()=>pickForEngineer(t)}><Plus size={15}/>Allocate job</button>}</div>
              <div className="space-y-2 p-2.5">
                {events.map(event=><div key={event.id} className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950"><strong>{event.title||label(event.event_type)}</strong><p>{dayTime(event.starts_at,date)}–{dayTime(event.ends_at,date)} · Staff event</p></div>)}
                {scheduled.map(a=><BookingCard key={a.id} assignment={a} date={date} now={now} editable={writable&&isPlannedBooking(a.assignment_status)} onEdit={()=>edit(a)} onDrag={()=>setDragged(a.id)} onDragEnd={()=>setDragged(null)}/>)}
                {!scheduled.length&&<p className="rounded-lg border border-dashed border-[var(--border)] p-5 text-center text-xs text-[var(--text-secondary)]">{all.length?"No bookings match the filters.":"No bookings shown for this date."}</p>}
              </div>
            </section>;
          })}
        </div>
        {!displayedTechs.length&&<p className={surface+" p-5 text-sm"}>No engineers found for this depot and filter.</p>}
        {hiddenRows.length>0&&<section className={surface+" space-y-2 p-4"}><h2 className="font-bold">Bookings without a displayed active engineer</h2>{hiddenRows.filter(matches).map(a=><BookingCard key={a.id} assignment={a} date={date} now={now} editable={writable&&isPlannedBooking(a.assignment_status)} onEdit={()=>edit(a)} onDrag={()=>{}} onDragEnd={()=>{}}/>)}</section>}
      </>}
    </>}
    {editor&&data&&<BookingEditor editor={editor} setEditor={setEditor} technicians={data.technicians} saving={saving} blocked={blocked} error={editError} onClose={close} onSave={save}/>}
  </main>;
}
function Metric({title,value,icon,active,onClick}:{title:string;value:number;icon:React.ReactNode;active?:boolean;onClick:()=>void}){
  return <button onClick={onClick} className={surface+" p-3 text-left hover:bg-[var(--surface-muted)] "+(active?"ring-1 ring-emerald-500":"")}><div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">{icon}{title}</div><div className="mt-2 text-2xl font-bold tabular-nums">{value}</div></button>;
}
function Status({value}:{value:string}){const style=value==="in_progress"?"bg-emerald-100 text-emerald-900":value==="travelling"?"bg-blue-100 text-blue-900":value==="scheduled"||value==="confirmed"?"bg-amber-100 text-amber-900":"bg-slate-100 text-slate-700";return <span className={"shrink-0 rounded-md px-2 py-1 text-[11px] font-semibold "+style}>{label(value)}</span>;}
function Priority({priority}:{priority:string}){return isUrgent(priority??"")?<span className="rounded-md bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-900">{label(priority)}</span>:null;}
function BookingCard({assignment:a,date,now,editable,onEdit,onDrag,onDragEnd}:{assignment:Assignment;date:string;now:number;editable:boolean;onEdit:()=>void;onDrag:()=>void;onDragEnd:()=>void}){
  const job=rel(a.jobs),gps=a.last_location;
  return <article draggable={editable} onDragStart={e=>{e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",a.id);onDrag();}} onDragEnd={onDragEnd} className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-semibold">{dayTime(a.scheduled_start,date)} – {dayTime(a.scheduled_end,date)}</span><Status value={a.assignment_status}/></div>
    <Link href={`/jobs/${a.job_id}`} className="mt-2 block font-bold hover:underline">{job?.job_number||"Open job"}</Link>
    <p className="mt-1 text-sm font-medium">{customer(job)}</p><p className="text-xs text-[var(--text-secondary)]">{machine(job)}</p>
    {job?.fault_reported&&<p className="mt-2 line-clamp-2 text-xs text-[var(--text-secondary)]">{job.fault_reported}</p>}
    {a.notes&&<p className="mt-2 break-words text-xs text-[var(--text-secondary)]">Notes: {a.notes}</p>}
    {gps&&gps.jobId===a.job_id&&<a href={`https://maps.google.com/?q=${gps.latitude},${gps.longitude}`} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300"><MapPin size={14}/>Last recorded GPS · {age(gps.capturedAt)}</a>}
    <div className="mt-3 flex flex-wrap items-center gap-2"><Priority priority={job?.priority??"normal"}/>{overdue(a,now)&&<span className="rounded-md bg-red-100 px-2 py-1 text-xs font-semibold text-red-900">Past finish</span>}<span className="text-[11px] text-[var(--text-secondary)]">Updated {age(a.updated_at)}</span>{editable&&<button className={subtle+" ml-auto min-h-8 py-1 text-xs"} onClick={onEdit}>Edit / move</button>}</div>
  </article>;
}
function BookingEditor({editor:e,setEditor,technicians,saving,blocked,error,onClose,onSave}:{editor:Editor;setEditor:(editor:Editor)=>void;technicians:Technician[];saving:boolean;blocked:boolean;error:string;onClose:()=>void;onSave:(cancel?:boolean)=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [confirmCancel,setConfirmCancel]=useState(false);
  useEffect(()=>{const node=dialog.current;if(node&&!node.open)node.showModal();return()=>{if(node?.open)node.close();};},[]);
  const eligible=technicians.filter(t=>t.eligibleBranchIds.includes(e.branchId));
  const valid=eligible.some(t=>t.user_id===e.userId);
  const submit=(event:FormEvent)=>{event.preventDefault();onSave(false);};
  return <dialog ref={dialog} onCancel={event=>{event.preventDefault();onClose();}} className="m-auto w-[min(94vw,550px)] max-h-[90dvh] overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] backdrop-blur-xl p-0 text-[var(--text-primary)] shadow-xl backdrop:bg-slate-950/50">
    <form onSubmit={submit} className="space-y-4 p-5">
      <div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-bold">{e.original?"Edit booking":"Allocate job"}</h2><p className="mt-1 text-sm text-[var(--text-secondary)]">{e.label}</p></div><button type="button" className={subtle} aria-label="Close booking editor" disabled={saving} onClick={onClose}><X size={17}/></button></div>
      <label className="block text-sm font-semibold">Engineer<select required value={e.userId} disabled={saving} onChange={event=>setEditor({...e,userId:event.target.value})} className={control+" mt-1 w-full"}><option value="">Choose engineer</option>{!valid&&e.userId&&<option disabled value={e.userId}>Previous engineer – choose another</option>}{eligible.map(t=><option key={t.user_id} value={t.user_id}>{t.full_name}</option>)}</select></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm font-semibold">Start date<input className={control+" mt-1 w-full"} type="date" required value={e.startDate} onChange={event=>setEditor({...e,startDate:event.target.value,endDate:!e.original?event.target.value:e.endDate})} disabled={saving}/></label>
        <label className="text-sm font-semibold">Start time<input className={control+" mt-1 w-full"} type="time" required value={e.startTime} onChange={event=>setEditor({...e,startTime:event.target.value})} disabled={saving}/></label>
        <label className="text-sm font-semibold">Finish date<input className={control+" mt-1 w-full"} type="date" required value={e.endDate} onChange={event=>setEditor({...e,endDate:event.target.value})} disabled={saving}/></label>
        <label className="text-sm font-semibold">Finish time<input className={control+" mt-1 w-full"} type="time" required value={e.endTime} onChange={event=>setEditor({...e,endTime:event.target.value})} disabled={saving}/></label>
      </div>
      <label className="block text-sm font-semibold">Booking notes<textarea className={control+" mt-1 w-full"} rows={3} maxLength={5000} value={e.notes} onChange={event=>setEditor({...e,notes:event.target.value})} disabled={saving}/></label>
      <p className="text-xs text-[var(--text-secondary)]">Schedule conflicts and staff events are checked when saving. Changes apply only to this booking.</p>
      {error&&<p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</p>}
      {confirmCancel?<div className="rounded-lg border border-red-200 p-3 text-sm"><p>Cancel this booking? The record remains in schedule history.</p><div className="mt-2 flex gap-2"><button type="button" className={subtle} onClick={()=>setConfirmCancel(false)} disabled={saving}>Keep booking</button><button type="button" className="rounded-lg bg-red-700 px-3 py-2 text-white disabled:opacity-50" disabled={saving||blocked} onClick={()=>onSave(true)}>Confirm cancellation</button></div></div>:<div className="flex flex-wrap items-center justify-between gap-2">{e.original&&<button type="button" onClick={()=>setConfirmCancel(true)} disabled={saving||blocked} className="rounded-lg border border-red-300 px-3 py-2 text-sm font-semibold text-red-700 disabled:opacity-50">Cancel booking</button>}<div className="ml-auto flex gap-2"><button type="button" className={subtle} disabled={saving} onClick={onClose}>Close</button><button type="submit" disabled={saving||blocked||!valid} className={primary}>{saving?"Saving…":e.original?"Save booking":"Book job"}</button></div></div>}
    </form>
  </dialog>;
}
