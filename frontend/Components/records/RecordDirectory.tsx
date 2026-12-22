"use client";
import type {ReactNode} from "react";
import { ChevronLeft,ChevronRight,Search,RefreshCw } from "lucide-react";
import { pageWindow } from "@/lib/commercial/worklist";
export const recordPanel="rounded-2xl border border-[var(--border)] bg-[var(--surface-raised)] shadow-sm";
export const recordControl="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface-raised)] px-3 py-2 text-sm text-[var(--text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600";
export function SearchBox({value,onChange,placeholder}:{value:string;onChange:(s:string)=>void;placeholder:string}){
 return <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-raised)] px-3"><Search size={17} className="shrink-0 text-[var(--text-muted)]"/><input type="search" aria-label={placeholder} value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder} className="min-h-11 w-full min-w-0 bg-transparent text-base outline-none"/></label>;
}
export function MetricFilter({label,value,active,onClick}:{label:string;value:number|string;active:boolean;onClick:()=>void}){
 return <button type="button" aria-pressed={active} onClick={onClick} className={`min-h-20 rounded-xl border p-3 text-left transition ${active?"border-emerald-600 bg-emerald-50 text-emerald-950 dark:bg-emerald-950 dark:text-emerald-100":"border-[var(--border)] bg-[var(--surface-raised)]"}`}><span className="block text-xl font-bold tabular-nums">{value}</span><span className="mt-1 block text-xs font-semibold">{label}</span></button>;
}
export function DirectoryList<T>({records,page,size,setPage,setSize,render,loading,error,empty,refresh,total,loaded}:{records:T[];page:number;size:number;setPage:(n:number)=>void;setSize:(n:number)=>void;render:(row:T)=>ReactNode;loading:boolean;error:string;empty:string;refresh:()=>void;total:number|null;loaded:number}){
 const w=pageWindow(records,page,size);
 return <section className={recordPanel+" overflow-hidden"}>
  {loading?<p role="status" className="p-10 text-center text-[var(--text-secondary)]">Loading records…</p>:error?<div role="alert" className="p-5"><p className="font-semibold text-red-700 dark:text-red-300">{error}</p><button onClick={refresh} className={recordControl+" mt-3 inline-flex items-center gap-2"}><RefreshCw size={15}/> Retry</button></div>:<>
  {(total!==null&&total>loaded||total===null&&loaded>=2000)&&<p role="status" className="border-b border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Loaded {loaded.toLocaleString("en-GB")}{total!==null?` of ${total.toLocaleString("en-GB")}`:""} records. Search and counts apply to loaded records only.</p>}
  {w.rows.length===0?<p className="p-10 text-center text-[var(--text-secondary)]">{empty}</p>:<div className="divide-y divide-[var(--border)]">{w.rows.map(render)}</div>}
  <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] p-3 text-sm"><span role="status" className="text-[var(--text-secondary)]">{w.first}–{w.last} of {records.length} matching</span><div className="flex items-center gap-2"><label className="flex items-center gap-1.5 text-xs">Rows<select aria-label="Rows per page" className={recordControl} value={size} onChange={e=>{setSize(Number(e.target.value));setPage(1);}}><option value={25}>25</option><option value={50}>50</option></select></label><button aria-label="Previous page" disabled={w.currentPage<=1} onClick={()=>setPage(w.currentPage-1)} className={recordControl+" disabled:opacity-40"}><ChevronLeft size={17}/></button><span>{w.currentPage}/{w.pages}</span><button aria-label="Next page" disabled={w.currentPage>=w.pages} onClick={()=>setPage(w.currentPage+1)} className={recordControl+" disabled:opacity-40"}><ChevronRight size={17}/></button></div></footer>
  </>}
 </section>;
}
