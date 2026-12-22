"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, ChevronRight, Clock, Phone, RefreshCw, Search, Wrench } from "lucide-react";
import OfflineStatus from "@/Components/offline/offline-status";
import SyncCentre from "@/Components/offline/sync-centre";
import TechnicianAlerts from "@/Components/technician/TechnicianAlerts";
import { offlineFetch } from "@/lib/offline/technician-offline";
import { localDay, matchWorkday, normaliseStatus, shiftWorkday, sortWorkday, workdayGroup } from "@/lib/technician-workday";
import type { TechnicianDashboardJob, TechnicianDashboardResponse } from "@/types/technician";

type Filter = "open" | "active" | "done" | "all";
const panel="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900";
const button="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800";
export default function TechnicianDashboardPage(){
  const [date,setDate]=useState(()=>localDay(new Date()));
  const [data,setData]=useState<TechnicianDashboardResponse|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [cachedAt,setCachedAt]=useState<string|null>(null);
  const [filter,setFilter]=useState<Filter>("open");
  const [query,setQuery]=useState("");
  const seq=useRef(0);
  const load=useCallback(async()=>{
    const request=++seq.current;setLoading(true);setError("");setData(null);setCachedAt(null);
    try{
      const response=await offlineFetch(`/api/technician/jobs?date=${encodeURIComponent(date)}`,{cache:"no-store"});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error??"Unable to load jobs.");
      if(result.date!==date||!Array.isArray(result.jobs))throw new Error("The workday response did not match the selected date.");
      if(request===seq.current){setData(result);setCachedAt(response.headers.get("X-AgriCore-Cached-At"));}
    }catch(e){if(request===seq.current)setError(e instanceof Error?e.message:"Unable to load jobs.");}
    finally{if(request===seq.current)setLoading(false);}
  },[date]);
  useEffect(()=>{void load(); return()=>{seq.current++;};},[load]);
  const ready=data?.date===date&&!loading&&!error;
  const jobs=useMemo(()=>sortWorkday(data?.date===date?data.jobs:[]),[data,date]);
  const active=jobs.filter(j=>workdayGroup(j)==="active");
  const upcoming=jobs.filter(j=>workdayGroup(j)==="upcoming");
  const done=jobs.filter(j=>workdayGroup(j)==="done");
  const counts={open:active.length+upcoming.length,active:active.length,done:done.length,all:jobs.length};
  const visible=jobs.filter(j=>matchWorkday(j,query)&&(filter==="all"||(filter==="open"?["active","upcoming"].includes(workdayGroup(j)):workdayGroup(j)===filter)));
  const highlighted=filter==="open"&&!query?(active[0]??upcoming[0]):undefined;
  const today=localDay(new Date());
  const showCount=(n:number)=>ready?n:"—";
  return <main className="min-h-screen bg-transparent text-slate-900 dark:text-slate-100">
    <OfflineStatus/>
    <div className="mx-auto max-w-5xl space-y-4 px-3 py-4 sm:px-6 sm:py-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold tracking-tight">{data?.teamView?"Team workday":"My workday"}</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{data?.technician.fullName || "Technician"} · {new Date(date+"T12:00:00").toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long"})}</p></div>
        <button className={button} onClick={()=>void load()} disabled={loading}><RefreshCw size={16} className={loading?"animate-spin":""}/> Refresh</button>
      </header>
      <section className={panel+" p-3"}>
        <div className="flex flex-wrap items-center gap-2">
          <button aria-label="Previous day" className={button} onClick={()=>setDate(d=>shiftWorkday(d,-1))}><ArrowLeft size={18}/></button>
          <label className="flex min-w-0 flex-1 items-center gap-2"><CalendarDays size={17} className="hidden shrink-0 text-slate-500 sm:block"/><input aria-label="Work date" type="date" value={date} onChange={e=>{if(e.target.value)setDate(e.target.value);}} className="min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-transparent px-2 text-base dark:border-slate-700"/></label>
          <button aria-label="Next day" className={button} onClick={()=>setDate(d=>shiftWorkday(d,1))}><ArrowRight size={18}/></button>
          <button className={button} disabled={date===today} onClick={()=>setDate(today)}>Today</button>
        </div>
        <div className="mt-3 grid grid-cols-4 gap-1.5">
          {(["open","active","done","all"] as Filter[]).map(key=><button key={key} aria-pressed={filter===key} onClick={()=>setFilter(key)} className={`min-h-16 rounded-xl border p-2 text-left ${filter===key?"border-emerald-600 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100":"border-slate-200 dark:border-slate-700"}`}><span className="block text-xl font-bold tabular-nums">{showCount(counts[key])}</span><span className="text-xs font-medium">{key==="open"?"To do":key==="active"?"Active":key==="done"?"Done":"All"}</span></button>)}
        </div>
      </section>
      <section className={panel+" p-3"}><SyncCentre compact/></section>
      {cachedAt&&<p role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Saved schedule from {new Date(cachedAt).toLocaleString("en-GB")}. Changes may not be current.</p>}
      {error&&<p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{error} <button className="ml-2 font-bold underline" onClick={()=>void load()}>Retry</button></p>}
      {loading&&<div role="status" className={panel+" p-8 text-center text-sm"}>Loading assignments…</div>}
      {ready&&<>
        {(data.totalAssignments!=null&&data.totalAssignments>(data.loadedAssignments??jobs.length))&&<p className="text-sm text-amber-700 dark:text-amber-300">Showing {jobs.length} loaded assignments of {data.totalAssignments}. The register is limited to the first 500.</p>}
        <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-900"><Search size={17} className="text-slate-500"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search jobs, customers or machines" className="min-h-12 min-w-0 flex-1 bg-transparent text-base outline-none" aria-label="Search assignments"/></label>
        {highlighted&&<section><h2 className="mb-2 text-sm font-semibold text-slate-600 dark:text-slate-300">{workdayGroup(highlighted)==="active"?"In progress / travelling":"Next scheduled job"}</h2><JobCard job={highlighted} highlight team={!!data.teamView}/></section>}
        {visible.filter(j=>j.assignmentId!==highlighted?.assignmentId).length>0&&<section className="space-y-2"><h2 className="text-sm font-semibold text-slate-600 dark:text-slate-300">{highlighted?"Other assignments":"Assignments"}</h2>{visible.filter(j=>j.assignmentId!==highlighted?.assignmentId).map(job=><JobCard key={job.assignmentId} job={job} team={!!data.teamView}/>)}</section>}
        {visible.length===0&&<div className={panel+" p-8 text-center"}><Wrench className="mx-auto mb-3 text-slate-400"/><p className="font-semibold">{query?"No matching assignments":filter==="open"?"No outstanding assignments":filter==="done"?"No completed assignments":"No assignments in this view"}</p>{filter!=="all"&&<button className="mt-3 text-sm font-bold text-emerald-700 dark:text-emerald-300" onClick={()=>setFilter("all")}>Show all assignments</button>}</div>}
        {date===today&&!cachedAt&&<TechnicianAlerts jobs={jobs} scope={data.companyId?data.companyId+":"+data.technician.id:undefined}/>}
      </>}
    </div>
  </main>;
}
function JobCard({job,highlight=false,team=false}:{job:TechnicianDashboardJob;highlight?:boolean;team?:boolean}){
  const group=workdayGroup(job);
  const status=group==="done"||group==="cancelled"?group:normaliseStatus(job.assignmentStatus)||"scheduled";
  const priority=["urgent","emergency","high"].includes(normaliseStatus(job.priority));
  const time=(str:string)=>Number.isFinite(Date.parse(str))?new Date(str).toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"}):"—";
  return <article className={panel+(highlight?" border-emerald-500 ring-1 ring-emerald-400":"")+" overflow-hidden"}>
    <Link href={`/technician/jobs/${encodeURIComponent(job.jobId)}`} className="block p-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600">
      <div className="flex flex-wrap items-center gap-2"><span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{job.jobNumber}</span><span className="flex items-center gap-1 text-xs text-slate-500"><Clock size={13}/>{time(job.scheduledStart)} – {time(job.scheduledEnd)}</span>
      <span className={`ml-auto rounded-lg px-2 py-1 text-xs font-semibold ${group==="active"?"bg-blue-100 text-blue-800":group==="done"?"bg-emerald-100 text-emerald-800":"bg-slate-100 text-slate-700"}`}>{status.replaceAll("_"," ")}</span>{priority&&<span className="rounded-lg bg-amber-100 px-2 py-1 text-xs font-bold text-amber-900">{job.priority}</span>}</div>
      <div className="mt-3 flex items-center justify-between gap-2"><div className="min-w-0"><h3 className={`break-words font-bold ${highlight?"text-xl":"text-base"}`}>{job.customer?.name??"Customer not recorded"}</h3><p className="text-sm text-slate-500 dark:text-slate-400">{job.machine?.displayName??"Machine not recorded"}{team&&job.engineerName?` · ${job.engineerName}`:""}</p></div><ChevronRight className="shrink-0 text-slate-400" size={20}/></div>
      {job.faultReported&&<p className="mt-2 line-clamp-2 text-sm leading-5 text-slate-600 dark:text-slate-300">{job.faultReported}</p>}
      {highlight&&<div className="mt-4 rounded-xl bg-emerald-700 px-4 py-3 text-center text-sm font-semibold text-white">Open job card</div>}
    </Link>
    {highlight&&job.customer?.phone&&<div className="border-t border-slate-200 p-2 dark:border-slate-700"><a href={`tel:${job.customer.phone}`} className={button+" w-full"}><Phone size={16}/> Call customer</a></div>}
  </article>;
}
