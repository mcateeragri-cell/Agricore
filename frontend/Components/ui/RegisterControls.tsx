"use client";
import { RefreshCw, Search } from "lucide-react";
import type { ReactNode } from "react";
export const registerControl = "min-h-10 rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] px-3 py-2 text-sm font-medium text-[var(--text-primary)] outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-50";
export function RegisterControls<T extends string>({ views, selected, onView, search, onSearch, onRefresh, loading, placeholder, children }: {
  views: readonly { value: T; label: string; count: number }[];
  selected: T; onView: (view: T) => void; search: string; onSearch: (value: string) => void;
  onRefresh: () => void; loading: boolean; placeholder: string; children?: ReactNode;
}) {
  return <>
    <nav aria-label="Register status filters" className="flex flex-wrap gap-1 border-b border-[var(--border)] p-3">
      {views.map(({ value, label, count }) => <button type="button" key={value} aria-pressed={selected === value} onClick={() => onView(value)} className={`min-h-10 rounded-lg px-3 py-2 text-sm font-semibold transition ${selected === value ? "bg-[#103d2e] text-white" : "text-[var(--text-secondary)] hover:bg-[var(--surface-muted)]"}`}>{label} <span className="ml-1 opacity-75 tabular-nums">{loading ? "–" : count}</span></button>)}
    </nav>
    <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] p-3">
      <div className="relative min-w-48 flex-1">
        <Search className="pointer-events-none absolute left-3 top-3 text-[var(--text-muted)]" size={17} />
        <input className={`${registerControl} w-full pl-9`} type="search" aria-label={placeholder} placeholder={placeholder} value={search} onChange={event => onSearch(event.target.value)} />
      </div>
      {children}
      <button type="button" title="Refresh register" aria-label="Refresh register" disabled={loading} onClick={onRefresh} className={registerControl}><RefreshCw size={17} className={loading ? "animate-spin" : ""} /></button>
    </div>
  </>;
}
export function RegisterPager({ page, pages, first, last, count, size, onPage, onSize }: {page:number;pages:number;first:number;last:number;count:number;size:number;onPage:(value:number)=>void;onSize:(value:number)=>void}) {
  return <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] px-4 py-3 text-sm">
    <span role="status" className="text-[var(--text-secondary)]">{first}–{last} of {count} matching records</span>
    <div className="flex items-center gap-2">
      <select aria-label="Records per page" className={registerControl} value={size} onChange={event => onSize(Number(event.target.value))}><option value={25}>25 / page</option><option value={50}>50 / page</option></select>
      <button type="button" className={registerControl} disabled={page <= 1} onClick={() => onPage(page-1)}>Previous</button>
      <button type="button" className={registerControl} disabled={page >= pages} onClick={() => onPage(page+1)}>Next</button>
    </div>
  </footer>;
}
