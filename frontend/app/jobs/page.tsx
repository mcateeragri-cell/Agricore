"use client";

import FieldRolePageGate from "@/Components/auth/field-role-page-gate";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, Plus, RefreshCw, Search } from "lucide-react";
import {officeRights} from "@/lib/service/office-review";
import { useNavigationUser } from "@/Components/navigation/use-navigation-user";
import WorkspaceHeader from "@/Components/ui/WorkspaceHeader";
import { filterJobs, jobViews, matchesJobView, type WorklistJob as Job, type PriorityFilter, type JobSort, type JobView } from "@/lib/service/workflow";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { loadClientBranchContext, operationalBranchIds } from "@/lib/branches/client";
import { supabase } from "@/lib/supabase";

type SupabaseJob = {
  id: string;
  job_number: string | null;
  status: string | null;
  priority: string | null;
  fault_reported: string | null;
  opened_date: string | null;
  engineer_name: string | null;
  customers:
    | {
        contact_name: string | null;
        business_name: string | null;
      }
    | {
        contact_name: string | null;
        business_name: string | null;
      }[]
    | null;
  machines:
    | {
        make: string | null;
        model: string | null;
        registration: string | null;
      }
    | {
        make: string | null;
        model: string | null;
        registration: string | null;
      }[]
    | null;
};

function getRelatedRecord<T>(
  value: T | T[] | null,
): T | null {
  if (!value) {
    return null;
  }

  return Array.isArray(value)
    ? value[0] ?? null
    : value;
}

function formatLabel(value: string) {
  return value
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) =>
      letter.toUpperCase(),
    );
}

function getStatusClasses(status: string) {
  switch (status) {
    case "open":
      return "bg-sky-50 text-sky-700 ring-sky-200";

    case "in_progress":
      return "bg-amber-50 text-amber-800 ring-amber-200";

    case "waiting_parts":
      return "bg-orange-50 text-orange-700 ring-orange-200";

    case "waiting_customer":
      return "bg-violet-50 text-violet-700 ring-violet-200";

    case "completed":
      return "bg-emerald-50 text-emerald-700 ring-emerald-200";

    case "cancelled":
      return "bg-slate-100 text-slate-600 ring-slate-200";

    default:
      return "bg-slate-100 text-slate-700 dark:text-slate-300 ring-slate-200";
  }
}

function getPriorityClasses(priority: string) {
  switch (priority) {
    case "urgent":
      return "bg-red-50 text-red-700 ring-red-200";

    case "high":
      return "bg-orange-50 text-orange-700 ring-orange-200";

    case "low":
      return "bg-slate-100 text-slate-600 ring-slate-200";

    default:
      return "bg-emerald-50 text-emerald-700 ring-emerald-200";
  }
}

function JobsPageContent({initialView}:{initialView:JobView}) {
  const { userState } = useNavigationUser();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] =
    useState("");

  const [searchTerm, setSearchTerm] =
    useState("");

  const [statusFilter, setStatusFilter] =
    useState<JobView>(initialView);

  const [priorityFilter, setPriorityFilter] =
    useState<PriorityFilter>("all");

  const [sortOrder, setSortOrder] = useState<JobSort>("newest");

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [totalCount, setTotalCount] = useState<number | null>(null);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");

    try {
      const branchContext = await loadClientBranchContext();
      const branchIds = operationalBranchIds(branchContext);

      if (!branchContext.activeBranchId && branchContext.operationsScope !== "company" && branchIds.length === 0) throw new Error("No accessible depot is available.");

      let query = supabase
        .from("jobs")
        .select(`
          id,
          job_number,
          status,
          priority,
          fault_reported,
          opened_date,
          engineer_name,
          customers (
            contact_name,
            business_name
          ),
          machines (
            make,
            model,
            registration
          )
        `, { count: "exact" })
        .eq("company_id", branchContext.companyId);

      if (branchContext.activeBranchId) query = query.eq("branch_id", branchContext.activeBranchId);
      else if (branchContext.operationsScope !== "company" && branchIds.length > 0) query = query.in("branch_id", branchIds);

      const { data, error, count } = await query.order("created_at", { ascending: false }).order("id", { ascending: false });

      if (error) {
        throw error;
      }

      const formattedJobs = (
        (data ?? []) as SupabaseJob[]
      ).map((job) => {
        const customer = getRelatedRecord(
          job.customers,
        );

        const machine = getRelatedRecord(
          job.machines,
        );

        const customerName =
          customer?.business_name ||
          customer?.contact_name ||
          "Unknown customer";

        const machineName =
          [machine?.make, machine?.model]
            .filter(Boolean)
            .join(" ") || "No machine";

        return {
          id: job.id,
          jobNumber:
            job.job_number ?? "No job number",
          status: job.status ?? "open",
          priority:
            job.priority ?? "normal",
          faultReported:
            job.fault_reported ??
            "No fault description entered.",
          openedDate:
            job.opened_date ?? "",
          engineerName:
            job.engineer_name ??
            "Engineer not assigned",
          customerName,
          machineName,
          registration:
            machine?.registration ?? "",
        };
      });

      setJobs(formattedJobs);
      setTotalCount(count);
      setPage(1);
    } catch (error) {
      console.error(
        "Failed to load jobs:",
        error,
      );

      setJobs([]);
      setTotalCount(null);
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to load jobs.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  const filteredJobs = useMemo(() => filterJobs(jobs, statusFilter, priorityFilter, searchTerm, sortOrder), [jobs, statusFilter, priorityFilter, searchTerm, sortOrder]);
  const pages = Math.max(1, Math.ceil(filteredJobs.length / pageSize));
  const currentPage = Math.min(page, pages);
  const visibleJobs = filteredJobs.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const counts = useMemo(() => Object.fromEntries(jobViews.map(({ value }) => [value, jobs.filter((job) => matchesJobView(job.status, value)).length])), [jobs]);
  const filtersActive = searchTerm !== "" || priorityFilter !== "all" || statusFilter !== "all" || sortOrder !== "newest";
  function clearFilters() {
    setSearchTerm("");
    setStatusFilter("all");
    setPriorityFilter("all");
    setSortOrder("newest");
    setPage(1);
  }
  const control = "min-h-10 rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:ring-2 focus:ring-emerald-500";
  return (
    <main className="mx-auto max-w-[1600px] space-y-4 px-4 py-5 sm:px-6 lg:px-8">
      <WorkspaceHeader title="Jobs" description="Manage active work, track progress and open a job card." actions={
        <>
          {userState.branchAccess?.operationsScope === "company" && userState.permissions.includes("jobs.edit") && <Link href="/jobs/requests" className={control}>Customer requests</Link>}
          {userState.enabledFeatures.includes("dispatch") && (["company_admin", "administrator", "service_manager", "office"].includes(userState.role ?? "") || userState.platformRole === "super_admin" || userState.platformRole === "platform_admin") && <Link href="/dispatch" className={control}>Dispatch board</Link>}
          {(["company_admin","administrator","service_manager","office"].includes(userState.role??"")||userState.permissions.some(p=>["jobs.review","jobs.edit","invoices.view","invoices.manage"].includes(p)))&&<Link href="/office/completions" className={control}>Completion reviews</Link>}
          {userState.branchAccess&&officeRights(userState.role??"",userState.permissions,userState.branchAccess.operationsScope).canInvoice&&userState.enabledFeatures.includes("invoices")&&<Link href="/invoices/from-job" className={control}>Invoice preparation</Link>}
          <Link href="/jobs/new" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#103d2e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0c3024]"><Plus size={18} /> New job</Link>
        </>
      } />
      <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-raised)] shadow-sm" aria-label="Job worklist">
        <nav aria-label="Job status" className="flex flex-wrap gap-1 border-b border-[var(--border)] p-3">
          {jobViews.map(({ value, label }) => (
            <button key={value} type="button" onClick={() => { setStatusFilter(value); setPage(1); }} aria-pressed={statusFilter === value}
              className={`min-h-10 rounded-lg px-3 py-2 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 ${statusFilter === value ? "bg-[#103d2e] text-white" : "text-[var(--text-secondary)] hover:bg-[var(--surface-muted)]"}`}>
              {label} <span className="ml-1 tabular-nums opacity-75">{loading ? "–" : counts[value]}</span>
            </button>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] p-3">
          <div className="relative min-w-[200px] flex-1">
            <Search size={17} className="pointer-events-none absolute left-3 top-3 text-[var(--text-muted)]" />
            <input type="search" aria-label="Search jobs" placeholder="Job, customer, machine or engineer" value={searchTerm} onChange={(event) => { setSearchTerm(event.target.value); setPage(1); }} className={`${control} w-full pl-9`} />
          </div>
          <select aria-label="Priority" value={priorityFilter} onChange={(event) => { setPriorityFilter(event.target.value as PriorityFilter); setPage(1); }} className={control}>
            <option value="all">All priorities</option><option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option>
          </select>
          <select aria-label="Sort jobs" value={sortOrder} onChange={(event) => { setSortOrder(event.target.value as JobSort); setPage(1); }} className={control}>
            <option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="customer">Customer A–Z</option>
          </select>
          {filtersActive && <button type="button" className={control} onClick={clearFilters}>Clear</button>}
          <button type="button" aria-label="Refresh jobs" title="Refresh jobs" className={control} onClick={() => void loadJobs()} disabled={loading}><RefreshCw size={17} className={loading ? "animate-spin" : ""} /></button>
        </div>
        {!loading && totalCount !== null && totalCount > jobs.length && <p className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">Showing the newest {jobs.length.toLocaleString("en-GB")} of {totalCount.toLocaleString("en-GB")} jobs. Filters and counts apply to loaded jobs only.</p>}
        {loading ? <p className="p-12 text-center text-[var(--text-secondary)]" role="status">Loading jobs…</p> :
          errorMessage ? <div className="p-6 text-sm" role="alert"><p className="font-semibold text-red-700 dark:text-red-300">Unable to load jobs</p><p className="mt-2">{errorMessage}</p><button type="button" onClick={() => void loadJobs()} className={`${control} mt-3`}>Try again</button></div> :
          jobs.length === 0 ? <div className="p-14 text-center"><h2 className="text-lg font-semibold">No jobs yet</h2><Link href="/jobs/new" className="mt-3 inline-block font-semibold text-[var(--brand)] underline">Create your first job</Link></div> :
          visibleJobs.length === 0 ? <div className="p-14 text-center"><h2 className="text-lg font-semibold">No matching jobs</h2><button type="button" className={`${control} mt-3`} onClick={clearFilters}>Show all jobs</button></div> :
          <>
            <div className="hidden grid-cols-[minmax(0,1.35fr)_minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1fr)_24px] gap-3 bg-[var(--surface-muted)] px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] xl:grid" aria-hidden="true">
              <span>Job / reported fault</span><span>Customer / machine</span><span>Status / priority</span><span>Engineer / opened</span><span />
            </div>
            <ul className="divide-y divide-[var(--border)]">
              {visibleJobs.map((job) => (
                <li key={job.id}>
                  <Link href={`/jobs/${job.id}`} prefetch={false} className="group grid gap-2 px-4 py-3.5 text-sm transition hover:bg-[var(--surface-muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-emerald-600 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1fr)_24px] xl:items-center xl:gap-3">
                    <div className="min-w-0"><p className="font-bold text-[var(--text-primary)]">{job.jobNumber}</p><p className="mt-1 line-clamp-2 text-[var(--text-secondary)]">{job.faultReported}</p></div>
                    <div className="min-w-0"><p className="font-semibold">{job.customerName}</p><p className="mt-1 break-words text-[var(--text-secondary)]">{job.machineName}{job.registration ? ` · ${job.registration}` : ""}</p></div>
                    <div className="flex flex-wrap items-center gap-2"><span className={`rounded-md px-2 py-1 text-xs font-semibold ring-1 ${getStatusClasses(job.status)}`}>{formatLabel(job.status)}</span><span className={`rounded-md px-2 py-1 text-xs font-semibold ring-1 ${getPriorityClasses(job.priority)}`}>{formatLabel(job.priority)}</span></div>
                    <div className="min-w-0"><p>{job.engineerName}</p><p className="mt-1 text-xs text-[var(--text-secondary)]">{job.openedDate ? new Date(job.openedDate).toLocaleDateString("en-GB") : "Date unknown"}</p></div>
                    <ArrowRight size={17} aria-hidden="true" className="hidden text-[var(--text-secondary)] group-hover:text-[var(--brand)] xl:block" />
                  </Link>
                </li>
              ))}
            </ul>
            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] px-4 py-3 text-sm">
              <span role="status" className="text-[var(--text-secondary)]">{(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filteredJobs.length)} of {filteredJobs.length} matching jobs</span>
              <div className="flex items-center gap-2">
                <select aria-label="Jobs per page" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }} className={control}><option value={25}>25 / page</option><option value={50}>50 / page</option></select>
                <button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} className={`${control} disabled:opacity-40`}>Previous</button>
                <button type="button" disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)} className={`${control} disabled:opacity-40`}>Next</button>
              </div>
            </footer>
          </>}
      </section>
    </main>
  );
}

export default function JobsPage() {
  return <FieldRolePageGate><Suspense fallback={<p className="p-6 text-sm">Loading jobs…</p>}><JobsPageRoute/></Suspense></FieldRolePageGate>;
}

function JobsPageRoute(){const requested=useSearchParams().get("view");const view=jobViews.find(v=>v.value===requested)?.value??"active";return <JobsPageContent key={view} initialView={view}/>;}
