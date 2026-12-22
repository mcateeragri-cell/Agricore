"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { useNavigationUser } from "@/Components/navigation/use-navigation-user";
import { workspaceKey } from "@/lib/customer-machine-workspace";
import { matchesPlanner, shiftDayKey, canReassign } from "@/lib/service/planner";
import { supabase } from "@/lib/supabase";
import WorkshopJobControls from "@/Components/workshop/WorkshopJobControls";

import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  ClipboardCheck,
  Clock3,
  MonitorPlay,
  PackageSearch,
  RefreshCw,
  Users,
  Wrench,
} from "lucide-react";

type Assignment = {
  id: string;
  jobId: string;
  notes: string;
  scheduledStart: string;
  scheduledEnd: string;
  status: string;
  jobNumber: string;
  priority: string;
  customerName: string;
  machine: string;
};

type Technician = {
  userId: string;
  fullName: string;
  jobTitle: string;
  scheduledHours: number;
  capacityHours: number;
  loadPercent: number;
  assignments: Assignment[];
};

type Job = {
  id: string;
  jobNumber: string;
  status: string;
  priority: string;
  engineerName: string;
  faultReported: string;
  customerName: string;
  machine: string;
  registration: string;
  scheduled: boolean;
  workflowStage?: { id: string; name: string; slug: string; position: number; statusMapping: string; colour: string; isTerminal: boolean; gateType?: string; gateRequired?: boolean; enteredAt?: string | null } | null;
};

type Payload = {
  date: string;
  settings: {
    workdayHours: number;
    overloadPercent: number;
    tvRefreshSeconds: number;
  };
  workflow?: { id: string; name: string; slug: string; stages: Array<{ id: string; name: string; slug: string; position: number; statusMapping: string; colour: string; isTerminal: boolean; gateType?: string; gateRequired?: boolean }> } | null;
  technicians: Technician[];
  jobs: Job[];
  stats: {
    openJobs: number;
    urgentJobs: number;
    waitingParts: number;
    inProgress: number;
    readyForReview: number;
    completedToday: number;
    workshopLoadPercent: number;
  };
  error?: string;
};

const closed = new Set(["completed", "closed", "cancelled", "invoiced"]);

function norm(value: string) {
  return value.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function today() {
  const now = new Date();
  const adjusted = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return adjusted.toISOString().slice(0, 10);
}

function time(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export default function WorkshopOperationsClient() {
  const {userState,loading,switchingCompany,switchingBranch}=useNavigationUser();
  if(loading||switchingCompany||switchingBranch) return <div className="p-6 text-sm">Loading workshop…</div>;
  return <WorkshopWorkspace key={workspaceKey(userState)} />;
}

function WorkshopWorkspace() {
  const [date, setDate] = useState(today());
  const [loaded, setData] = useState<Payload | null>(null);
  const data = loaded?.date===date ? loaded : null;
  const dateRef=useRef(date); dateRef.current=date;
  const requestId=useRef(0);
  const [tab,setTab]=useState<"capacity"|"workflow"|"attention">("capacity");
  const [query,setQuery]=useState("");
  const [expandedStages,setExpandedStages]=useState<string[]>([]);
  const [moveTarget,setMoveTarget]=useState<{assignment:Assignment; from:Technician; to:string} | null>(null);
  const [loading, setLoading] = useState(true);
  const [moving, setMoving] = useState<string | null>(null);
  const [dragged, setDragged] = useState<Assignment | null>(null);
  const [draggedJob, setDraggedJob] = useState<Job | null>(null);
  const [stageMoving, setStageMoving] = useState<string | null>(null);
  const [controlsJob, setControlsJob] = useState<Job | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async (showLoader = true) => {
    if(dateRef.current!==date) return;
    const id=++requestId.current;
    const current=()=>id===requestId.current&&dateRef.current===date;
    if (showLoader) setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/workshop/overview?date=${date}`, {
        cache: "no-store",
      });
      const body = (await response.json()) as Payload;
      if (!response.ok) throw new Error(body.error || "Unable to load workshop.");
      if(current()) setData(body);
    } catch (caught) {
      if(current()){setData(null);setError(caught instanceof Error ? caught.message : "Unable to load workshop.");}
    } finally {
      if(current()) setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    void load();
    return ()=>{requestId.current++;};
  }, [load]);

  async function moveAssignment(assignment: Assignment, technician: Technician) {
    if (moving || !canReassign(assignment.status) || technician.assignments.some(row=>row.id===assignment.id)) return;
    const from=data?.technicians.find(t=>t.assignments.some(row=>row.id===assignment.id));
    if(!from) return;
    setMoving(assignment.id);
    setError("");
    try {
      const {data:{session}}=await supabase.auth.getSession();
      if(!session?.access_token) throw new Error("Sign in again before moving work.");
      const response = await fetch("/api/calendar", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({
          assignmentId: assignment.id,
          expectedUserId: from.userId,
          userId: technician.userId,
          scheduledStart: assignment.scheduledStart,
          scheduledEnd: assignment.scheduledEnd,
          notes: assignment.notes,
          assignmentStatus: assignment.status,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Unable to move job.");
      setMoveTarget(null);
      await load(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to move job.");
    } finally {
      setMoving(null);
      setDragged(null);
    }
  }

  async function moveJobStage(job: Job, stageId: string) {
    if (stageMoving) return;
    setStageMoving(job.id); setError("");
    try {
      const response = await fetch("/api/workshop/workflow", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId: job.id, stageId }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Unable to move workflow stage.");
      await load(false);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Unable to move workflow stage."); }
    finally { setStageMoving(null); setDraggedJob(null); }
  }

  const workflow = useMemo(() => {
    const jobs = (data?.jobs ?? []).filter(j=>matchesPlanner(query,j.jobNumber,j.customerName,j.machine,j.registration,j.faultReported,j.priority,j.status));
    return {
      urgent: jobs.filter(
        (job) =>
          !closed.has(norm(job.status)) &&
          ["urgent", "critical", "emergency", "high"].includes(norm(job.priority)),
      ),
      waiting: jobs.filter((job) =>
        ["waiting_parts", "awaiting_parts", "parts_required"].includes(norm(job.status)),
      ),
      working: jobs.filter((job) =>
        ["in_progress", "working", "on_site", "travelling"].includes(norm(job.status)),
      ),
      unscheduled: jobs.filter(
        (job) => !job.scheduled && !closed.has(norm(job.status)),
      ),
    };
  }, [data,query]);

  function changeDate(next:string) {
    if(!next||moving||stageMoving||controlsJob)return;
    setMoveTarget(null);setDragged(null);setDraggedJob(null);setDate(next);setError("");
  }

  return (
    <div className="mx-auto w-full max-w-[1700px] space-y-6 px-4 py-5 sm:px-6 lg:px-8">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.16em] text-emerald-700 dark:text-emerald-400">
              Workshop Operations
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950 dark:text-white sm:text-4xl">
              Workshop planner
            </h1>

          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button disabled={!!moving||!!stageMoving||!!controlsJob} onClick={()=>changeDate(shiftDayKey(date,-1))} className="rounded-lg border px-3 py-2 text-sm">Previous day</button>
            <button disabled={!!moving||!!stageMoving||!!controlsJob} onClick={()=>changeDate(today())} className="rounded-lg border px-3 py-2 text-sm">Today</button>
            <button disabled={!!moving||!!stageMoving||!!controlsJob} onClick={()=>changeDate(shiftDayKey(date,1))} className="rounded-lg border px-3 py-2 text-sm">Next day</button>
            <input
              aria-label="Workshop date"
              disabled={!!moving||!!stageMoving||!!controlsJob}
              type="date"
              value={date}
              onChange={(event) => changeDate(event.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold dark:border-slate-700 dark:bg-slate-900"
            />
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading || !!moving || !!stageMoving}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-black dark:border-slate-700 dark:bg-slate-900"
            >
              <RefreshCw className="h-4 w-4" />
              {loading ? "Refreshing…" : "Refresh"}
            </button>
            <Link href="/calendar" className="rounded-xl border px-4 py-2.5 text-sm font-bold">Calendar</Link>
            <Link href="/dispatch" className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-black dark:border-slate-700">
              Open Dispatch
            </Link>
            <Link
              href={`/workshop/tv?date=${date}`}
              className="inline-flex items-center gap-2 rounded-xl bg-[#103D2E] px-4 py-2.5 text-sm font-black text-white"
            >
              <MonitorPlay className="h-4 w-4" />
              Live screen
            </Link>
          </div>
        </div>
      </header>

      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
          {error}
        </div>
      ) : null}

      {!data && !error && <p role="status" className="p-6 text-sm text-slate-500">Loading workshop…</p>}
      {data ? (
        <>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
            <Metric icon={Wrench} label="Open jobs" value={data.stats.openJobs} />
            <Metric icon={AlertTriangle} label="Urgent" value={data.stats.urgentJobs} />
            <Metric icon={PackageSearch} label="Waiting parts" value={data.stats.waitingParts} />
            <Metric icon={Clock3} label="In progress" value={data.stats.inProgress} />
            <Metric icon={ClipboardCheck} label="Awaiting review" value={data.stats.readyForReview} />
            <Metric
              icon={Users}
              label="Workshop load"
              value={`${data.stats.workshopLoadPercent}%`}
              accent={data.stats.workshopLoadPercent > data.settings.overloadPercent}
            />
          </section>

          <div className="flex flex-wrap items-center gap-2">
            {(["capacity","workflow","attention"] as const).map(v=><button key={v} aria-pressed={tab===v} onClick={()=>setTab(v)} className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab===v?"bg-[#103d2e] text-white":"border bg-white text-slate-700 dark:bg-slate-900 dark:text-slate-200"}`}>{v==="capacity"?"Engineer capacity":v==="workflow"?"Workflow board":"Needs attention"}</button>)}
            {tab!=="capacity" && <input className="min-w-48 flex-1 rounded-lg border bg-white px-3 py-2 text-sm dark:bg-slate-900" aria-label="Search workshop jobs" placeholder="Search job, customer, machine or fault…" value={query} onChange={e=>setQuery(e.target.value)}/>}
          </div>
          {tab==="capacity" && <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-950">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-black uppercase tracking-[0.14em] text-emerald-700">Technician loading</p>
                <h2 className="mt-1 text-2xl font-black text-slate-950 dark:text-white">Engineer capacity · {date}</h2>
              </div>
              <p className="text-xs font-bold text-slate-500">Move scheduled or confirmed work by dragging a card, or use Move.</p>
            </div>

            <div className="mt-5 grid gap-4 xl:grid-cols-2 2xl:grid-cols-3">
              {data.technicians.map((tech) => (
                <div
                  key={tech.userId}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={() => {
                    if (dragged && !moving && canReassign(dragged.status)){const from=data.technicians.find(t=>t.assignments.some(a=>a.id===dragged.id)); if(from && from.userId!==tech.userId)setMoveTarget({assignment:dragged,from,to:tech.userId});}
                  }}
                  className={`rounded-2xl border p-4 transition ${
                    dragged
                      ? "border-emerald-300 bg-emerald-50/40 dark:border-emerald-900 dark:bg-emerald-950/20"
                      : "border-slate-200 dark:border-slate-800"
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-black text-slate-950 dark:text-white">{tech.fullName}</p>
                      <p className="text-xs font-semibold text-slate-500">{tech.jobTitle || "Engineer"}</p>
                    </div>
                    <div className="text-right">
                      <p className={`text-lg font-black ${tech.loadPercent > data.settings.overloadPercent ? "text-red-600" : "text-emerald-700"}`}>
                        {tech.loadPercent}%
                      </p>
                      <p className="text-[11px] font-bold text-slate-500">
                        {tech.scheduledHours} / {tech.capacityHours} hrs
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className={`h-full rounded-full ${tech.loadPercent > data.settings.overloadPercent ? "bg-red-500" : "bg-emerald-600"}`}
                      style={{ width: `${Math.min(100, tech.loadPercent)}%` }}
                    />
                  </div>

                  <div className="mt-4 space-y-2">
                    {tech.assignments.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-slate-200 px-3 py-5 text-center text-xs font-bold text-slate-400 dark:border-slate-800">
                        Available capacity
                      </p>
                    ) : (
                      tech.assignments.map((assignment) => (
                        <div
                          key={assignment.id}
                          draggable={!moving && canReassign(assignment.status)}
                          onDragStart={() => {if(canReassign(assignment.status))setDragged(assignment);}}
                          onDragEnd={() => setDragged(null)}
                          className="cursor-grab rounded-xl border border-slate-200 bg-slate-50 p-3 active:cursor-grabbing dark:border-slate-800 dark:bg-slate-900"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <Link href={`/jobs/${assignment.jobId}`} className="text-sm font-bold underline decoration-slate-300">{assignment.jobNumber || "Job"}</Link>
                              <p className="mt-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                                {assignment.customerName}
                              </p>
                              <p className="text-xs text-slate-500">{assignment.machine || "Machine not recorded"}</p>
                            </div>
                            <span className="rounded-full bg-white px-2 py-1 text-[10px] font-black text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {time(assignment.scheduledStart)}–{time(assignment.scheduledEnd)}
                            </span>
                          </div>
                          <div className="mt-2 flex items-center justify-between gap-2 text-xs"><span>{assignment.status.replace(/_/g," ")}</span>
                          {canReassign(assignment.status)&&data.technicians.length>1&&<button type="button" disabled={!!moving} onClick={()=>setMoveTarget({assignment,from:tech,to:""})} className="rounded-lg border bg-white px-2 py-1 font-semibold dark:bg-slate-800">Move</button>}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>}

          {tab==="workflow" && <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-950">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><p className="text-xs font-black uppercase tracking-[0.14em] text-emerald-700">Workflow board</p><h2 className="mt-1 text-2xl font-black text-slate-950 dark:text-white">{data.workflow?.name || "Workshop workflow"}</h2></div>
              <Link href="/settings/workshop" className="rounded-xl border px-3 py-2 text-xs font-black">Configure stages</Link>
            </div>
            <div className="mt-5 flex gap-4 overflow-x-auto pb-2">
              {(data.workflow?.stages ?? []).map((stage) => {
                const stageJobs = data.jobs.filter((job) => job.workflowStage?.id === stage.id && matchesPlanner(query,job.jobNumber,job.customerName,job.machine,job.registration,job.faultReported,job.priority,job.status));
                return <div key={stage.id} onDragOver={(e)=>e.preventDefault()} onDrop={()=>{ if(draggedJob && draggedJob.workflowStage?.id!==stage.id && window.confirm(`Move ${draggedJob.jobNumber||"job"} to ${stage.name}?`)) void moveJobStage(draggedJob, stage.id); }} className={`min-w-[285px] flex-1 rounded-2xl border p-4 transition ${draggedJob ? "border-emerald-300 bg-emerald-50/40 dark:border-emerald-900 dark:bg-emerald-950/20" : "border-slate-200 dark:border-slate-800"}`}>
                  <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{backgroundColor:stage.colour}}/><div><h3 className="font-black">{stage.name}</h3>{stage.gateRequired && stage.gateType && stage.gateType!=="none"?<p className="text-[10px] font-bold text-amber-700 dark:text-amber-300">Controlled stage</p>:null}</div><span className="ml-auto rounded-full bg-slate-100 px-2 py-1 text-[10px] font-black dark:bg-slate-800">{stageJobs.length}</span></div>
                  <div className="mt-4 space-y-2">{stageJobs.length===0?<p className="rounded-xl border border-dashed p-5 text-center text-xs font-bold text-slate-400">Drop a job here</p>:stageJobs.slice(0,expandedStages.includes(stage.id)?stageJobs.length:20).map((job)=><div key={job.id} draggable={!stageMoving} onDragStart={()=>setDraggedJob(job)} onDragEnd={()=>setDraggedJob(null)} className="cursor-grab rounded-xl border border-slate-200 bg-slate-50 p-3 active:cursor-grabbing dark:border-slate-800 dark:bg-slate-900"><Link href={`/jobs/${job.id}`} className="block"><p className="text-sm font-black">{job.jobNumber || "Job"}</p><p className="mt-1 text-xs font-semibold text-slate-600 dark:text-slate-300">{job.customerName}</p><p className="text-xs text-slate-500">{job.machine || "Machine not recorded"}</p>{job.faultReported?<p className="mt-2 line-clamp-2 text-xs text-slate-500">{job.faultReported}</p>:null}</Link><button type="button" onClick={()=>setControlsJob(job)} className="mt-3 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-black text-slate-600 hover:border-emerald-300 hover:text-emerald-700 dark:border-slate-700 dark:text-slate-300">Parts · QC · Approval · Warranty</button><select aria-label={`Move ${job.jobNumber} to stage`} className="mt-2 w-full rounded-lg border bg-white p-1.5 text-xs dark:bg-slate-800" value="" disabled={!!stageMoving} onChange={e=>{const target=data.workflow?.stages.find(s=>s.id===e.target.value);if(target&&window.confirm(`Move ${job.jobNumber||"job"} to ${target.name}?`))void moveJobStage(job,target.id);}}><option value="">Move to stage…</option>{data.workflow?.stages.filter(s=>s.id!==stage.id).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></div>)}{stageJobs.length>20&&!expandedStages.includes(stage.id)&&<button onClick={()=>setExpandedStages(v=>[...v,stage.id])} className="rounded-lg border px-3 py-2 text-xs">Show all {stageJobs.length}</button>}</div>
                </div>;
              })}
            </div>
          </section>}

          {tab==="attention" && <section className="grid gap-4 xl:grid-cols-4">
            <Lane title="Urgent / emergency" icon={AlertTriangle} jobs={workflow.urgent} empty="No urgent work." />
            <Lane title="Waiting parts" icon={PackageSearch} jobs={workflow.waiting} empty="No jobs waiting parts." />
            <Lane title="In progress" icon={Wrench} jobs={workflow.working} empty="No live repairs." />
            <Lane title="Not booked on this date" icon={CalendarDays} jobs={workflow.unscheduled} empty="No matching jobs without a booking today." />
          </section>}
        </>
      ) : null}
      {moveTarget && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4" role="presentation">
        <div role="dialog" aria-modal="true" aria-label="Move assignment" className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-xl dark:bg-slate-900">
          <h2 className="text-lg font-bold">Move {moveTarget.assignment.jobNumber || "assignment"}</h2>
          <p className="text-sm text-slate-500">From {moveTarget.from.fullName} · same times and assignment status.</p>
          <select autoFocus aria-label="Receiving technician" value={moveTarget.to} onChange={e=>setMoveTarget({...moveTarget,to:e.target.value})} disabled={!!moving} className="w-full rounded-lg border bg-white p-3 text-sm dark:bg-slate-800"><option value="">Choose technician</option>{data?.technicians.filter(t=>t.userId!==moveTarget.from.userId).map(t=><option key={t.userId} value={t.userId}>{t.fullName}</option>)}</select>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2"><button disabled={!!moving} onClick={()=>setMoveTarget(null)} className="rounded-lg border px-4 py-2">Cancel</button><button disabled={!!moving||!moveTarget.to} onClick={()=>{const tech=data?.technicians.find(t=>t.userId===moveTarget.to);if(tech)void moveAssignment(moveTarget.assignment,tech)}} className="rounded-lg bg-[#103d2e] px-4 py-2 text-white disabled:opacity-50">{moving?"Moving…":"Confirm move"}</button></div>
        </div>
      </div>}
      {controlsJob ? <WorkshopJobControls jobId={controlsJob.id} jobLabel={controlsJob.jobNumber || controlsJob.customerName || "Job"} onClose={()=>setControlsJob(null)} onChanged={()=>void load(false)} /> : null}
    </div>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
  accent = false,
}: {
  icon: typeof Wrench;
  label: string;
  value: string | number;
  accent?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-950">
      <Icon className={`h-4 w-4 ${accent ? "text-red-600" : "text-emerald-700"}`} />
      <p className={`mt-3 text-2xl font-black ${accent ? "text-red-600" : "text-slate-950 dark:text-white"}`}>{value}</p>
      <p className="mt-1 text-xs font-bold text-slate-500">{label}</p>
    </div>
  );
}

function Lane({
  title,
  icon: Icon,
  jobs,
  empty,
}: {
  title: string;
  icon: typeof Wrench;
  jobs: Job[];
  empty: string;
}) {
  const [expanded,setExpanded]=useState(false);
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-950">
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 text-emerald-700" />
        <h3 className="font-black text-slate-950 dark:text-white">{title}</h3>
        <span className="ml-auto rounded-full bg-slate-100 px-2 py-1 text-[10px] font-black text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          {jobs.length}
        </span>
      </div>
      <div className="mt-4 space-y-2">
        {jobs.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 px-3 py-6 text-center text-xs font-bold text-slate-400 dark:border-slate-800">
            {empty}
          </p>
        ) : (
          jobs.slice(0, expanded?jobs.length:12).map((job) => (
            <Link
              key={job.id}
              href={`/jobs/${job.id}`}
              className="group block rounded-xl border border-slate-200 bg-slate-50 p-3 transition hover:border-emerald-300 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-black text-slate-950 dark:text-white">
                    {job.jobNumber || "Job"}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-slate-600 dark:text-slate-300">{job.customerName}</p>
                  <p className="text-xs text-slate-500">{job.machine || "Machine not recorded"}</p>
                </div>
                <ArrowRight className="h-4 w-4 text-slate-300 transition group-hover:text-emerald-600" />
              </div>
            </Link>
          ))
        )}
        {jobs.length>12&&!expanded&&<button onClick={()=>setExpanded(true)} className="rounded-lg border px-3 py-2 text-xs">Show all {jobs.length}</button>}
      </div>
    </section>
  );
}
